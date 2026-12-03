package com.haruhay.backend.Service;

import com.haruhay.backend.Entity.MaintenanceRole;
import com.haruhay.backend.Repository.MaintenanceRepository;
import com.haruhay.backend.error.FlowException;
import com.haruhay.backend.Service.PropertySettingsAudit.Action;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class MaintenanceService {

    private final MaintenanceRepository repository;
    private final Clock clock;
    private final PasswordEncoder passwords;

    private final PropertySettingsAudit settingsAudit;

    public MaintenanceService(MaintenanceRepository repository, Clock clock, PasswordEncoder passwords, PropertySettingsAudit settingsAudit) {
        this.repository = repository;
        this.clock=clock;
        this.passwords=passwords;
        this.settingsAudit=settingsAudit;
    }

    public record Report(UUID requestKey, UUID tenancyId, String category, String description, boolean sharedArea, String location) {}
    public record Change(Integer version, String action, UUID technicianId, String priority, String note, String materials) {}
    public record Note(String message) {}
    public record Staff(String name, String email, String password) {
        @Override public String toString() { return "Staff[REDACTED]"; }
    }
    public record StaffStatus(boolean enabled) {}
    public record Photo(String type, byte[] data) {
        @Override public String toString() { return "Photo[type=" + type + "]"; }
    }

    private record Actor(UUID id, MaintenanceRole role) {}

    private OffsetDateTime now() { return clock.instant().atOffset(ZoneOffset.UTC); }
    private FlowException error(int status, String code, String message) { return new FlowException(status,code,message); }
    private FlowException forbidden() { return error(403,"MAINTENANCE_ACCESS","You do not have access to this maintenance record."); }
    private FlowException missing() { return error(404,"MAINTENANCE_MISSING","Maintenance record not found."); }
    private FlowException stateError() { return error(409,"MAINTENANCE_STATE","This action is unavailable for the current ticket status. Refresh the ticket and try again."); }

    private UUID id(Map<String,Object> row, String field) { return (UUID)row.get(field); }
    private String required(String value, int max, String label) {
        if (value==null || value.isBlank() || value.trim().length()>max)
            throw error(400,"MAINTENANCE_INPUT","Enter "+label+" using 1–"+max+" characters.");
        return value.trim();
    }
    private String optional(String value, int max, String label) {
        return value==null || value.isBlank() ? null : required(value,max,label);
    }

    private Actor actor(String email) {
        var account=repository.findAccount(email);
        UUID user=id(account,"id");
        if ("OWNER".equals(account.get("role"))) return new Actor(user,MaintenanceRole.OWNER);
        if (repository.isEnabledTechnician(user))
            return new Actor(user,MaintenanceRole.TECHNICIAN);
        if (repository.hasStaffAssignment(user, user)) throw forbidden();
        if (repository.hasActiveStay(user))
            return new Actor(user,MaintenanceRole.RESIDENT);
        throw forbidden();
    }
    private void requireOwner(Actor actor, UUID property) {
        if (actor.role()!=MaintenanceRole.OWNER || !repository.ownsProperty(property, actor.id()))
            throw forbidden();
    }
    private Map<String,Object> view(Map<String,Object> ticket) {
        ticket.put("ticket_number","TCK-"+ticket.remove("number"));
        ticket.put("needs_assignment",!Set.of("READY","CLOSED","CANCELLED").contains(ticket.get("status"))
            && !Boolean.TRUE.equals(ticket.get("technician_enabled")));
        ticket.remove("owner_id");
        ticket.remove("technician_enabled");
        return ticket;
    }
    public List<Map<String,Object>> categories(String email) {
        actor(email);
        return repository.listCategories();
    }
    public List<Map<String,Object>> locations(String email) {
        Actor actor=actor(email);
        if (actor.role()!=MaintenanceRole.RESIDENT) throw forbidden();
        return repository.listResidentLocations(actor.id());
    }
    public List<Map<String,Object>> list(String email) {
        Actor actor=actor(email);
        return repository.listVisibleTickets(actor.id(), actor.role()).stream().map(this::view).toList();
    }
    private Map<String,Object> ticket(Actor actor, UUID id) {
        return repository.findVisibleTicket(id, actor.id(), actor.role());
    }
    @Transactional(readOnly=true)
    public Map<String,Object> detail(String email, UUID id) {
        var result=view(ticket(actor(email),id));
        result.put("activity",repository.listActivity(id));
        result.put("photos",repository.listPhotos(id));
        return result;
    }

    private long event(UUID ticket, UUID actor, String kind, String note, OffsetDateTime at) {
        return repository.insertActivity(ticket, actor, kind, note, at);
    }
    private void notify(UUID ticket, UUID recipient, String message, OffsetDateTime at) {
        repository.insertNotification(UUID.randomUUID(), ticket, recipient, message, at);
    }
    @Transactional
    public UUID report(String email, Report request) {
        Actor actor=actor(email);
        if (actor.role()!=MaintenanceRole.RESIDENT) throw forbidden();
        if (request.requestKey()==null || request.tenancyId()==null)
            throw error(400,"MAINTENANCE_INPUT","Choose where the issue occurred and retry submission.");
        String text=required(request.description(),2000,"a description");
        String category=required(request.category(),32,"a category");
        String area=request.sharedArea()?required(request.location(),200,"a shared-area location"):null;
        // Lock the stay first so moving to another room and reporting against this stay serialize.
        repository.lockResidentStay(request.tenancyId(), actor.id());
        // The account lock serializes retries across stays and sessions.
        repository.lockAccount(actor.id());
        var previous=repository.findReplayTicket(actor.id(), request.requestKey());
        if (!previous.isEmpty()) {
            var original=previous.getFirst();
            if (!request.tenancyId().equals(original.get("tenancy_id")) || !category.equals(original.get("category"))
                || !text.equals(original.get("description")) || !Boolean.valueOf(request.sharedArea()).equals(original.get("shared_area"))
                || (request.sharedArea() && !area.equals(original.get("location"))))
                throw error(409,"MAINTENANCE_REQUEST_KEY","This submission was already used. Open your ticket list before reporting another issue.");
            return id(original,"id");
        }
        if (!repository.hasCategory(category))
            throw error(400,"MAINTENANCE_CATEGORY","Choose an available category.");
        var stay=repository.findActiveRoom(request.tenancyId(), actor.id());
        UUID ticket=UUID.randomUUID();
        var at=now();
        repository.insertTicket(ticket, request.requestKey(), actor.id(), request.tenancyId(), id(stay,"property_id"), id(stay,"room_id"), category, text, request.sharedArea(), request.sharedArea()?area:stay.get("label"), at, at);
        event(ticket,actor.id(),"SUBMITTED",null,at);
        notify(ticket,id(stay,"owner_id"),"New maintenance request",at);
        return ticket;
    }

    private boolean available(UUID property, UUID technician) {
        return technician!=null && repository.isAssignedTechnician(technician, property);
    }
    private void endAssignment(UUID ticket, OffsetDateTime at) {
        repository.endAssignment(at, ticket);
    }
    private void transition(UUID ticket, String status, OffsetDateTime at) {
        repository.updateStatus(status, at, Set.of("CLOSED","CANCELLED").contains(status)?at:null, ticket);
    }
    private boolean terminal(String status) { return Set.of("CLOSED","CANCELLED").contains(status); }

    private Map<String,Object> lock(Actor actor, UUID id) {
        // Check visibility before acquiring the lock, then check it again after a concurrent reassignment.
        ticket(actor,id);
        repository.lockTicket(id);
        var ticket=ticket(actor,id);
        requireOpenStay(actor,ticket);
        return ticket;
    }
    private void requireOpenStay(Actor actor,Map<String,Object> ticket) {
        if (actor.role()==MaintenanceRole.RESIDENT && !Boolean.TRUE.equals(ticket.get("resident_can_update")))
            throw error(403,"MAINTENANCE_STAY_ENDED","The property team can continue working on this request after the stay ends.");
    }
    @Transactional
    public void change(String email, UUID id, Change change) {
        Actor actor=actor(email);
        var ticket=lock(actor,id);
        if (change.version()==null || !change.version().equals(ticket.get("version")))
            throw error(409,"MAINTENANCE_STALE","This ticket changed since you opened it. Refresh before saving.");
        String status=(String)ticket.get("status");
        String action=required(change.action(),24,"a ticket action");
        var at=now();
        UUID property=id(ticket,"property_id"),technician=id(ticket,"technician_id");
        switch (action) {
            case "ASSIGN" -> assign(actor,ticket,change,at);
            case "ESCALATE" -> {
                requireOwner(actor,property);
                if (terminal(status) || !"CRITICAL".equals(ticket.get("priority")) || !available(property,technician))
                    throw error(409,"MAINTENANCE_ESCALATION","Assign an available technician to this critical ticket before recording an escalation.");
                String note=required(change.note(),1000,"the external escalation details");
                transition(id,status,at);
                event(id,actor.id(),"ESCALATED",note,at);
            }
            case "START" -> {
                requireTechnician(actor,ticket);
                if (!"ASSIGNED".equals(status)) throw stateError();
                repository.startAssignment(at, id);
                transition(id,"IN_PROGRESS",at);
                event(id,actor.id(),"STARTED",null,at);
            }
            case "PROGRESS" -> {
                requireTechnician(actor,ticket);
                if (!"IN_PROGRESS".equals(status)) throw stateError();
                String note=required(change.note(),2000,"a progress update");
                transition(id,status,at);
                event(id,actor.id(),"PROGRESS",note,at);
            }
            case "READY" -> {
                requireTechnician(actor,ticket);
                if (!"IN_PROGRESS".equals(status)) throw stateError();
                String note=required(change.note(),2000,"a completion note");
                String materials=optional(change.materials(),500,"materials used");
                long activity=event(id,actor.id(),"READY",note,at);
                repository.insertCompletion(activity, id(ticket,"assignment_id"), materials);
                transition(id,"READY",at);
                notify(id,id(ticket,"resident_id"),"Your repair is ready to confirm",at);
            }
            case "REOPEN" -> {
                if (actor.role()!=MaintenanceRole.RESIDENT) throw forbidden();
                if (!"READY".equals(status)) throw stateError();
                String note=required(change.note(),1000,"what still needs attention");
                boolean assigned=available(property,technician);
                if (!assigned) endAssignment(id,at);
                transition(id,assigned?"IN_PROGRESS":"SUBMITTED",at);
                event(id,actor.id(),"REOPENED",note,at);
                notify(id,assigned?technician:id(ticket,"owner_id"),"A maintenance ticket was reopened",at);
            }
            case "CLOSE" -> {
                if (actor.role()==MaintenanceRole.TECHNICIAN) throw forbidden();
                if (!"READY".equals(status)) throw stateError();
                String note=actor.role()==MaintenanceRole.OWNER?required(change.note(),1000,"how the repair was verified"):null;
                endAssignment(id,at);
                transition(id,"CLOSED",at);
                event(id,actor.id(),"CLOSED",note,at);
            }
            case "CANCEL" -> {
                if (actor.role()==MaintenanceRole.TECHNICIAN) throw forbidden();
                if (terminal(status) || (actor.role()==MaintenanceRole.RESIDENT && !Set.of("SUBMITTED","ASSIGNED").contains(status)))
                    throw stateError();
                String note=required(change.note(),1000,"why this request is being cancelled");
                endAssignment(id,at);
                transition(id,"CANCELLED",at);
                event(id,actor.id(),"CANCELLED",note,at);
            }
            default -> throw error(400,"MAINTENANCE_ACTION","Choose an available ticket action.");
        }
    }
    private void requireTechnician(Actor actor, Map<String,Object> ticket) {
        if (actor.role()!=MaintenanceRole.TECHNICIAN || !actor.id().equals(ticket.get("technician_id"))) throw forbidden();
    }
    private void assign(Actor actor, Map<String,Object> ticket, Change change, OffsetDateTime at) {
        UUID property=id(ticket,"property_id"),id=id(ticket,"id");
        requireOwner(actor,property);
        String status=(String)ticket.get("status");
        if (!Set.of("SUBMITTED","ASSIGNED","IN_PROGRESS").contains(status)) throw stateError();
        UUID previous=id(ticket,"technician_id"),next=change.technicianId();
        String priority=required(change.priority(),12,"a priority");
        if (!Set.of("ROUTINE","HIGH","CRITICAL").contains(priority))
            throw error(400,"MAINTENANCE_PRIORITY","Choose Routine, High or Critical.");
        if (!available(property,next)) throw error(400,"MAINTENANCE_STAFF","Choose an enabled technician for this property.");
        boolean changed=!next.equals(previous);
        String priorityLabel=switch (priority) { case "HIGH" -> "High"; case "CRITICAL" -> "Critical"; default -> "Routine"; };
        if (!changed) {
            if (priority.equals(ticket.get("priority"))) return;
            repository.updatePriority(priority, id);
            transition(id,status,at);
            event(id,actor.id(),"PRIORITY_CHANGED","Priority set to "+priorityLabel+".",at);
            return;
        }
        String reason=previous==null?null:required(change.note(),1000,"a reassignment reason");
        endAssignment(id,at);
        repository.insertAssignment(UUID.randomUUID(), id, next, actor.id(), reason, at, id);
        repository.updatePriority(priority, id);
        transition(id,"ASSIGNED",at);
        String name=(String)repository.findAccountName(next).get("full_name");
        event(id,actor.id(),previous==null?"ASSIGNED":"REASSIGNED",name+" · "+priorityLabel+" priority."+(reason==null?"":" "+reason),at);
        notify(id,next,"A maintenance job was assigned to you",at);
        notify(id,id(ticket,"resident_id"),previous==null?"A technician was assigned to your request":"Your request has a new technician",at);
    }

    @Transactional
    public void comment(String email, UUID id, Note request) {
        Actor actor=actor(email);
        var ticket=lock(actor,id);
        if (terminal((String)ticket.get("status"))) throw stateError();
        var at=now();
        event(id,actor.id(),"COMMENT",required(request.message(),2000,"a comment"),at);
        repository.touchTicket(at, id);
    }

    public List<Map<String,Object>> staff(String email, UUID property) {
        requireOwner(actor(email),property);
        return repository.listTechnicians(property);
    }
    @Transactional
    public void createStaff(String email, UUID property, Staff request) {
        Actor actor=actor(email);
        requireOwner(actor,property);
        String address=required(request.email(),254,"an email").toLowerCase(Locale.ROOT);
        if (!address.matches("[^\\s@]+@[^\\s@]+\\.[^\\s@]+")) throw error(400,"MAINTENANCE_INPUT","Enter a valid email address.");
        String password=request.password();
        if (password==null || password.length()<12 || password.getBytes(StandardCharsets.UTF_8).length>72)
            throw error(400,"MAINTENANCE_INPUT","Use at least 12 characters and at most 72 UTF-8 bytes.");
        String name=required(request.name(),100,"a technician name");
        UUID id=UUID.randomUUID();
        var at=now();
        try {
            repository.insertTechnicianAccount(id, address, passwords.encode(password), name, at);
        } catch (DuplicateKeyException ex) {
            throw error(409,"MAINTENANCE_STAFF","This email already has a Haruhay account. Use a dedicated technician email.");
        }
        repository.insertStaffAssignment(id, property, actor.id(), at);
        settingsAudit.record(property,actor.id(),Action.TECHNICIAN_CREATED,name+" · Enabled");
    }
    @Transactional
    public void staffStatus(String email, UUID property, UUID staff, StaffStatus status) {
        Actor owner=actor(email);
        requireOwner(owner,property);
        var current=repository.lockStaffAssignment(staff, property);
        if (Boolean.valueOf(status.enabled()).equals(current.get("enabled"))) return;
        repository.updateStaffAssignment(status.enabled(), staff, property);
        String name=repository.findTechnicianName(staff);
        settingsAudit.record(property,owner.id(),Action.TECHNICIAN_UPDATED,name+" · "+(status.enabled()?"Enabled":"Disabled"));
    }

    public List<Map<String,Object>> notifications(String email) {
        Actor actor=actor(email);
        return repository.listNotifications(actor.id(), actor.role());
    }
    @Transactional
    public void readNotifications(String email, UUID notice) {
        Actor actor=actor(email);
        if (notice==null) {
            repository.markAllNotificationsRead(now(), actor.id(), actor.role());
        } else {
            repository.markNotificationRead(now(), actor.id(), notice, actor.role());
        }
    }

    public void checkUpload(String email, UUID ticketId) {
        Actor actor=actor(email);
        var ticket=ticket(actor,ticketId);
        requireOpenStay(actor,ticket);
        if (terminal((String)ticket.get("status"))) throw stateError();
    }
    @Transactional
    public UUID addPhoto(String email, UUID ticketId, Photo photo) {
        Actor actor=actor(email);
        var ticket=lock(actor,ticketId);
        if (terminal((String)ticket.get("status"))) throw stateError();
        if (repository.countPhotos(ticketId)>=4)
            throw error(409,"MAINTENANCE_PHOTOS","This ticket already has four photos.");
        UUID id=UUID.randomUUID();
        var at=now();
        repository.insertPhoto(id, ticketId, actor.id(), at, photo.type(), photo.data());
        event(ticketId,actor.id(),"PHOTO_ADDED",null,at);
        return id;
    }
    @Transactional(readOnly=true)
    public Photo photo(String email, UUID ticketId, UUID photoId) {
        Actor actor=actor(email);
        return repository.findPhoto((row,index)->new Photo(row.getString(1),row.getBytes(2)), photoId, ticketId, actor.id(), actor.role())
            .stream().findFirst().orElseThrow(this::missing);
    }
}
