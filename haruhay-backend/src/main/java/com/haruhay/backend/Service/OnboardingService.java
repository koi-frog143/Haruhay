package com.haruhay.backend.Service;

import com.haruhay.backend.error.FlowException;
import com.haruhay.backend.Repository.OnboardingRepository;
import java.time.*;
import java.util.*;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** Signup establishes identity. Owner approval holds a place; emailed code consumption starts tenancy. */
@Service
public class OnboardingService {
    private final OnboardingRepository repository;
    private final RoomAgreementService agreements;
    private final RegistrationService identities;
    private final PasswordEncoder passwords;
    private final VerificationDelivery mail;
    private final Clock clock;
    private final Duration ttl;
    public OnboardingService(RoomAgreementService agreements,OnboardingRepository repository,RegistrationService identities,PasswordEncoder passwords,VerificationDelivery mail,Clock clock,
            @Value("${haruhay.activation-ttl:24h}") Duration ttl) {
        this.agreements=agreements; this.repository = repository; this.identities=identities; this.passwords=passwords; this.mail=mail; this.clock=clock; this.ttl=ttl;
        if(ttl.isZero()||ttl.isNegative()) throw new IllegalArgumentException("Activation lifetime must be positive.");
    }
    private OffsetDateTime now() { return OffsetDateTime.ofInstant(clock.instant(),ZoneOffset.UTC); }
    private UUID id(Map<String,Object> row,String key) { return UUID.fromString(row.get(key).toString()); }

    private UUID user(String email) { return id(identities.account(email),"id"); }
    private UUID owner(String email) {
        var a=identities.account(email);
        if(!a.get("role").equals("OWNER")) throw new FlowException(403,"FORBIDDEN","Owner access required.");
        return id(a,"id");
    }
    private void propertyOwner(UUID actor,UUID property) {
        if(repository.countOwnedProperties(property, actor)!=1)
            throw new FlowException(404,"NOT_FOUND","Property not found.");
    }
    private void audit(UUID entity,String event,UUID actor,String reason) {
        repository.insertAudit(UUID.randomUUID(), entity, event, actor, now(), reason);
    }
    public List<Map<String,Object>> publicProperties() { return repository.listPublicProperties(); }
    public List<Map<String,Object>> properties(String email) {
        return repository.listOwnerProperties(owner(email));
    }
    @Transactional public Map<String,Object> createProperty(String email,String name) {
        UUID actor=owner(email), property=UUID.randomUUID();
        repository.insertProperty(property, actor, name.trim());
        audit(property,"PROPERTY_CREATED",actor,"Initial inventory setup");
        return Map.of("id",property,"name",name.trim());
    }
    @Transactional public Map<String,Object> createRoom(String email,UUID property,String label,int capacity) {
        UUID actor=owner(email); propertyOwner(actor,property);
        if(capacity<1 || capacity>100) throw new FlowException(400,"CAPACITY","Choose a capacity between 1 and 100.");
        UUID room=UUID.randomUUID();
        repository.insertRoom(room, property, label.trim(), capacity, capacity==1?"PRIVATE":"SHARED");
        audit(room,"ROOM_CREATED",actor,"Capacity "+capacity);
        return Map.of("id",room);
    }
    @Transactional public Map<String,Object> signup(String email,String name,String contact,String password,UUID property,String authenticatedEmail) {
        if(repository.countPublicProperties(property)!=1)
            throw new FlowException(400,"PROPERTY_UNAVAILABLE","Choose a property accepting applications.");
        String normalized=email.trim().toLowerCase(Locale.ROOT); UUID account;
        if(authenticatedEmail!=null) {
            var a=identities.account(authenticatedEmail);
            if (Set.of("TECHNICIAN","GUARD").contains(a.get("role"))) throw new FlowException(403,"STAFF_ACCOUNT","Use a separate resident account to apply.");
            if(!normalized.equals(a.get("email"))) throw new FlowException(403,"EMAIL_MISMATCH","Use your signed-in email.");
            account=id(a,"id");
        } else {
            if(repository.countAccountsByEmail(normalized)>0)
                throw new FlowException(409,"ACCOUNT_EXISTS","This email already has an account. Sign in to apply.");
            RegistrationService.requirePassword(password);
            account=UUID.randomUUID();
            repository.insertApplicant(account, normalized, passwords.encode(password), name.trim(), contact.trim(), now());
            audit(account,"ACCOUNT_CREATED",account,null);
        }
        var a=repository.lockEmailVerification(account);
        if(repository.countOpenApplications(account, property)>0)
            throw new FlowException(409,"APPLICATION_EXISTS","You already have an application or tenancy at this property.");
        UUID application=UUID.randomUUID(); boolean verified=Boolean.TRUE.equals(a.get("email_verified"));
        repository.insertApplication(application, account, property, name.trim(), contact.trim(), verified ? "PENDING_APPROVAL" : "AWAITING_EMAIL", now());
        audit(application,"APPLICATION_SUBMITTED",account,null);
        String delivery=verified ? "NOT_REQUIRED" : String.valueOf(identities.resend(normalized).get("delivery"));
        return Map.of("applicationId",application,"delivery",delivery,"status",verified ? "PENDING_APPROVAL" : "AWAITING_EMAIL");
    }

    public List<Map<String,Object>> mine(String email) { var list=repository.listAccountApplications(user(email)); list.forEach(agreements::enrich);return list; }
    public List<Map<String,Object>> pending(String email) { var list=repository.listOwnerApplications(owner(email));list.forEach(agreements::enrich);return list; }
    private Map<String,Object> pointer(UUID app) {
        return repository.findApplicationPointer(app);
    }
    private Map<String,Object> lockApp(UUID app) {
        var pointer=pointer(app);
        if(pointer.get("room_id")!=null) repository.lockRoomId(id(pointer,"room_id"));
        return repository.lockApplication(app);
    }
    @Transactional public Map<String,Object> approve(String email,UUID app,UUID room,String reason) {
        UUID actor=owner(email); var pointer=pointer(app); propertyOwner(actor,id(pointer,"property_id"));
        if(pointer.get("room_id")!=null && !room.equals(id(pointer,"room_id")))
            throw new FlowException(409,"ROOM_FIXED","This application already has a held room. Release it before assigning another.");
        var r=repository.lockRoom(room);
        if(!id(r,"property_id").equals(id(pointer,"property_id"))) throw new FlowException(400,"ROOM_MISMATCH","Select a room belonging to this application’s property.");
        var a=repository.lockApplication(app);
        if(a.get("status").equals("APPROVED"))
            return Map.of("message","Already approved. No duplicate tenancy was created.","delivery","NOT_REQUIRED");
        if(!a.get("status").equals("PENDING_APPROVAL") || !Boolean.TRUE.equals(
                repository.findEmailVerification(id(a,"account_id")).get("email_verified")))
            throw new FlowException(409,"APPLICATION_STATE","Only verified applications pending approval can be approved.");
        agreements.requireAccepted(app,room,r);
        UUID invitation;
        if(a.get("invitation_id")==null) {
            int held=repository.countHeldReservations(room);
            int active=repository.countActiveStays(room);
            if(held+active>=((Number)r.get("capacity")).intValue()) throw new FlowException(409,"ROOM_FULL","That room has no available place. Choose another.");
            UUID reservation=UUID.randomUUID(); invitation=UUID.randomUUID();
            var account=repository.findAccountEmail(id(a,"account_id"));
            repository.insertHeldReservation(reservation, room, actor, now());
            // This reference is already claimed; its unused random token is never exposed or delivered.
            repository.insertInternalInvitation(invitation, reservation, account.get("email"), RegistrationService.hash(UUID.randomUUID().toString()+UUID.randomUUID()), now().plus(ttl), actor, now(), id(a,"account_id"), now());
            repository.attachInvitation(invitation, app);
            audit(reservation,"RESERVATION_HELD",actor,"Owner approved room assignment");
            audit(invitation,"APPROVAL_INVITATION_CREATED",actor,reason);
        } else {
            invitation=id(a,"invitation_id");
            var h=repository.findReservationStatus(invitation);
            if(!h.get("status").equals("HELD")) throw new FlowException(409,"NOT_HELD","The reservation is no longer held.");
        }
        var h=repository.findReservationByInvitation(invitation);
        repository.convertReservation(actor, now(), reason, id(h,"id"));
        repository.insertTenancy(UUID.randomUUID(), id(h,"id"), app, id(a,"account_id"), room, now(), actor);
        repository.approveApplication(actor, now(), reason, app);
        repository.deleteActivationCode(app);
        audit(app,"OWNER_APPROVED",actor,reason); audit(id(h,"id"),"RESERVATION_CONVERTED",actor,"Owner approval started tenancy");
        var details=repository.findApplicationSummary(app);
        String delivery;
        try { delivery=mail.deliverApproval(id(a,"account_id"),String.valueOf(details.get("email")),String.valueOf(details.get("property_name")),String.valueOf(details.get("room_label"))); }
        catch(FlowException unavailable) { delivery="FAILED"; audit(app,"APPROVAL_NOTIFICATION_FAILED",actor,"Approval remains valid; email notification unavailable"); }
        return Map.of("status","APPROVED","delivery",delivery,"message","Approved. The resident tenancy is active; no further email verification is needed.");
    }
    public Map<String,Object> resend(String email,UUID app,boolean asOwner) {
        UUID actor=asOwner ? owner(email) : user(email);
        if(asOwner) propertyOwner(actor,id(pointer(app),"property_id"));
        else if(!id(repository.findApplicantId(app),"account_id").equals(actor))
            throw new FlowException(404,"NOT_FOUND","Application not found.");
        throw new FlowException(410,"ACTIVATION_RETIRED","There is no second email verification. Owner approval activates the tenancy automatically.");
    }
    public Map<String,Object> activate(String email,UUID app,String ignored) {
        UUID actor=user(email); var a=repository.findApplicantStatus(app);
        if(!id(a,"account_id").equals(actor)) throw new FlowException(404,"NOT_FOUND","Application not found.");
        if(a.get("status").equals("APPROVED")) return Map.of("message","Your tenancy is already active. No code is needed.");
        throw new FlowException(410,"ACTIVATION_RETIRED","Wait for owner approval. No second verification code is needed.");
    }
    @Transactional public Map<String,Object> review(String email,UUID app,String action,String reason) {
        UUID actor=owner(email); var p=pointer(app); propertyOwner(actor,id(p,"property_id")); var a=lockApp(app);
        if(action.equals("release")) {
            if(a.get("invitation_id")==null) throw new FlowException(409,"NO_RESERVATION","No place has been reserved for this application.");
            var h=repository.findReservationByInvitation(id(a,"invitation_id"));
            if(!h.get("status").equals("HELD")) throw new FlowException(409,"NOT_HELD","Only held reservations can be released.");
            repository.releaseReservation(actor, now(), reason, id(h,"id"));
            repository.cancelInvitation(actor, now(), reason, id(a,"invitation_id"));
            repository.cancelApplication(actor, now(), reason, app);
            audit(id(h,"id"),"RESERVATION_RELEASED",actor,reason); audit(app,"APPLICATION_CANCELLED",actor,reason);
            return Map.of("message","Application cancelled and reserved place released.");
        }
        if(!List.of("PENDING_APPROVAL","CORRECTIONS_REQUESTED").contains(a.get("status")))
            throw new FlowException(409,"APPLICATION_STATE","This application cannot be reviewed in its current state.");
        String status=switch(action) { case "corrections" -> "CORRECTIONS_REQUESTED"; case "reject" -> "REJECTED"; default -> throw new FlowException(400,"ACTION","Unknown action."); };
        repository.updateReview(status, actor, now(), reason, app);
        repository.deleteActivationCode(app);
        audit(app,"APPLICATION_"+status,actor,reason);
        String delivery=agreements.notifyUpdate(repository.findApplication(app),"Application update",reason);
        return Map.of("delivery",delivery,"message",status.equals("REJECTED") ? "Application rejected. Any existing reservation remains held." : "Corrections requested. Any existing reservation remains held.");
    }
    @Transactional public Map<String,Object> correct(String email,UUID app,String name,String contact) {
        UUID actor=user(email); var a=lockApp(app);
        if(!id(a,"account_id").equals(actor)) throw new FlowException(404,"NOT_FOUND","Application not found.");
        if(!a.get("status").equals("CORRECTIONS_REQUESTED")) throw new FlowException(409,"APPLICATION_STATE","Corrections have not been requested.");
        repository.submitCorrections(name.trim(), contact.trim(), now(), app);
        audit(app,"CORRECTIONS_SUBMITTED",actor,null);
        return Map.of("message","Corrections submitted for owner review.");
    }
}
