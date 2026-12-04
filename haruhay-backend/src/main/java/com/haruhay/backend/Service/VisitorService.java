package com.haruhay.backend.Service;

import com.haruhay.backend.error.FlowException;
import com.haruhay.backend.Service.PropertySettingsAudit.Action;
import com.haruhay.backend.Repository.VisitorRepository;
import java.time.*;
import java.util.*;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class VisitorService {
    private static final ZoneId PHILIPPINE_TIME = ZoneId.of("Asia/Manila");
    private final VisitorRepository repository; private final Clock clock; private final PasswordEncoder passwords;
    private final VisitorPassKeys passKeys;
    private final PropertySettingsAudit settingsAudit;
    private final ApplicationEventPublisher events;
    private final VerificationDelivery delivery;
    public VisitorService(VisitorRepository repository, Clock clock, PasswordEncoder passwords, VisitorPassKeys passKeys, PropertySettingsAudit settingsAudit,
            ApplicationEventPublisher events, VerificationDelivery delivery) {
        this.repository = repository; this.clock=clock; this.passwords=passwords; this.passKeys=passKeys; this.settingsAudit=settingsAudit;
        this.events=events; this.delivery=delivery;
    }
    private OffsetDateTime now() { return clock.instant().atOffset(ZoneOffset.UTC); }

    private FlowException error(int status,String message) { return new FlowException(status,"VISITOR_FLOW",message); }
    private UUID id(Map<String,Object> r,String key) { return UUID.fromString(r.get(key).toString()); }
    private UUID actor(String email) { return id(repository.findAccount(email),"id"); }

    public boolean isGuard(UUID account) { return repository.isEnabledGuard(account); }
    private void staff(UUID actor,UUID property,boolean review) {
        if (repository.ownsProperty(property, actor)) return;
        if (!repository.hasGuardPermission(actor, property, review)) throw error(403,"You are not authorized for this property or action.");
    }
    private void active(UUID tenancy) { if (!repository.hasActiveStay(tenancy)) throw error(409,"The host no longer has an active tenancy."); }
    private void audit(UUID property,UUID visit,UUID actor,String event,String reason) {
        repository.insertAudit(UUID.randomUUID(), property, visit, actor, event, now(), reason);
    }
    private String required(String value,int max) { if(value==null||value.isBlank()||value.length()>max)throw error(400,"Complete all required fields within the displayed limits.");return value.trim(); }
    public record Request(UUID tenancyId,String fullName,String contact,String purpose,OffsetDateTime arrival,OffsetDateTime departure,LocalDate plannedDate,String guestEmail,UUID clientRequestId) {
        public Request(UUID tenancyId,String fullName,String contact,String purpose,OffsetDateTime arrival,OffsetDateTime departure) {
            this(tenancyId,fullName,contact,purpose,arrival,departure,null,null,null);
        }
        public Request(UUID tenancyId,String fullName,String contact,String purpose,OffsetDateTime arrival,OffsetDateTime departure,LocalDate plannedDate) {
            this(tenancyId,fullName,contact,purpose,arrival,departure,plannedDate,null,null);
        }
        public Request(UUID tenancyId,String fullName,String contact,String purpose,OffsetDateTime arrival,OffsetDateTime departure,LocalDate plannedDate,String guestEmail) {
            this(tenancyId,fullName,contact,purpose,arrival,departure,plannedDate,guestEmail,null);
        }
        @Override public String toString(){return "VisitorRequest[REDACTED]";}
    }
    public record Review(String action,String reason) {}
    public record Pass(boolean replace) {}
    public record Scan(String token) { @Override public String toString(){return "Scan[REDACTED]";} }
    public record IssuedPass(String token,String shareToken,UUID visitId,OffsetDateTime startsAt,OffsetDateTime expiresAt,String propertyName,boolean entryWindowEnded) {
        @Override public String toString(){return "IssuedPass[REDACTED]";}
    }
    public record GuestPass(String token,OffsetDateTime startsAt,OffsetDateTime expiresAt,String propertyName,boolean entryWindowEnded,String status) {
        @Override public String toString(){return "GuestPass[REDACTED]";}
    }
    public record Movement(String action,String method,String token,boolean identityConfirmed,String idType,String idLastFour,String reason) { @Override public String toString(){return "Movement[REDACTED]";} }
    public record Guard(String email,String fullName,String password,boolean canReview) { @Override public String toString(){return "Guard[REDACTED]";} }
    public record Assignment(boolean enabled,boolean canReview) {}
    public record Policy(boolean requireApproval) {}
    public record StatusLink(String shareToken) {
        @Override public String toString(){return "StatusLink[REDACTED]";}
    }
    public record Changed(UUID request,UUID property,UUID host,String status) {}
    record ApprovalEmail(UUID request,String email,String link) {
        @Override public String toString(){return "VisitorApprovalEmail[REDACTED]";}
    }
    public record WalkIn(Request visitor,boolean hostAuthorized,String reason) {}
    public List<Map<String,Object>> properties(String email) {
        UUID a=actor(email);var result=repository.listStaffProperties(a, a);
        for(var p:result){p.put("can_review",id(p,"owner_id").equals(a)||repository.canReviewVisits(a, p.get("id")));p.remove("owner_id");}return result;
    }
    public List<Map<String,Object>> hosts(String email,UUID property) {
        UUID a=actor(email); if(property!=null) staff(a,property,false);
        return property == null ? repository.listResidentHosts(a) : repository.listPropertyHosts(property);
    }
    public List<Map<String,Object>> guards(String email,UUID property) { owner(email,property);return repository.listGuards(property); }
    private UUID owner(String email,UUID property) {
        return repository.findOwnerId(property, email).stream().findFirst()
            .orElseThrow(()->error(403,"Property owner access required."));
    }
    public Policy policy(String email,UUID property) {
        owner(email,property);
        return new Policy(Boolean.TRUE.equals(repository.findVisitorPolicy(property).get("require_visitor_approval")));
    }
    @Transactional public void policy(String email,UUID property,Policy policy) {
        UUID actor=owner(email,property);
        repository.updateVisitorPolicy(policy.requireApproval(), property);
        settingsAudit.record(property,actor,Action.VISITOR_POLICY,policy.requireApproval()?"Approval required":"Immediate passes");
    }
    @Transactional public void createGuard(String email,UUID property,Guard g) {
        UUID owner=owner(email,property); String address=required(g.email(),254).toLowerCase(Locale.ROOT);
        if(!address.matches("[^\\s@]+@[^\\s@]+\\.[^\\s@]+"))throw error(400,"Enter a valid email address.");
        if(g.password()==null||g.password().length()<12||g.password().getBytes(java.nio.charset.StandardCharsets.UTF_8).length>72)throw error(400,"Use at least 12 characters and at most 72 UTF-8 bytes.");
        if(repository.hasAccountEmail(address))throw error(409,"This email already has an account. Use a dedicated staff email.");
        String name=required(g.fullName(),100);
        UUID a=UUID.randomUUID();repository.insertGuardAccount(a, address, passwords.encode(g.password()), name, "", now());
        repository.insertGuardAssignment(a, property, g.canReview(), owner, now());
        audit(property,null,owner,"GUARD_CREATED",address);
        settingsAudit.record(property,owner,Action.GUARD_CREATED,guardDetails(name,new Assignment(true,g.canReview())));
    }
    @Transactional public void assignment(String email,UUID property,UUID guard,Assignment g) {
        UUID owner=owner(email,property);
        var current=repository.lockGuardAssignment(guard, property).stream().findFirst().orElseThrow(()->error(404,"Guard assignment not found."));
        if (Boolean.valueOf(g.enabled()).equals(current.get("enabled")) &&
                Boolean.valueOf(g.canReview()).equals(current.get("can_review"))) return;
        repository.updateGuardAssignment(g.enabled(), g.canReview(), guard, property);
        audit(property,null,owner,"GUARD_UPDATED",guard.toString());
        String name=repository.findAccountName(guard);
        settingsAudit.record(property,owner,Action.GUARD_UPDATED,guardDetails(name,g));
    }
    private String guardDetails(String name,Assignment assignment) {
        return name+" · "+(assignment.enabled()?"Enabled":"Disabled")+" · "+
            (assignment.canReview()?"Visitor review allowed":"Visitor review disabled");
    }
    @Transactional public UUID request(String email,Request r) { return createRequest(actor(email),r,false); }
    private UUID createRequest(UUID a,Request r,boolean walkin) {
        if(r==null)throw error(400,"Enter visitor details.");
        if(r.tenancyId()==null)throw error(400,"Choose an active host.");
        repository.lockTenancyId(r.tenancyId());
        var host=repository.findTenancyProperty(r.tenancyId());
        active(r.tenancyId()); if(walkin)staff(a,id(host,"property_id"),true);else if(!id(host,"account_id").equals(a))throw error(403,"Choose your own active tenancy.");
        UUID retryKey=walkin?null:r.clientRequestId();
        if(retryKey!=null) {
            var previous=repository.findRequestsByClientId(r.tenancyId(), retryKey);
            if(!previous.isEmpty())return id(previous.getFirst(),"id");
        }
        OffsetDateTime created=now();
        boolean legacy=r.arrival()!=null||r.departure()!=null;
        if(legacy&&(r.plannedDate()!=null||r.arrival()==null||r.departure()==null||!r.departure().isAfter(r.arrival())||!r.departure().isAfter(created)||(!walkin&&r.arrival().isBefore(created.minusMinutes(5))))) throw error(400,"Choose a valid arrival and later departure in the future.");
        LocalDate today=created.atZoneSameInstant(PHILIPPINE_TIME).toLocalDate();
        if(r.plannedDate()!=null&&(walkin||r.plannedDate().isBefore(today))) throw error(400,"Choose today or a future visit date in Philippine time.");
        String contact=r.contact()==null?"":r.contact().trim();
        if(!contact.isEmpty()&&(!contact.matches("[+()0-9 -]{7,30}")||contact.replaceAll("[^0-9]", "").length()<7))throw error(400,"Enter a valid visitor contact number or leave it blank.");
        String guestEmail=r.guestEmail()==null||r.guestEmail().isBlank()?null:r.guestEmail().strip();
        if(guestEmail!=null&&(guestEmail.length()>254||!guestEmail.matches("[^\\s@\\p{Cc}]+@[^\\s@\\p{Cc}]+\\.[^\\s@\\p{Cc}]+")))
            throw error(400,"Enter a valid guest email address or leave it blank.");
        UUID property=id(host,"property_id");
        UUID visitor=UUID.randomUUID(),request=UUID.randomUUID();
        repository.insertVisitorProfile(visitor, required(r.fullName(),100), contact);
        repository.insertVisitorRequest(request, visitor, r.tenancyId(), property, required(r.purpose(),500), r.arrival(), r.departure(), created, legacy?"LEGACY":"FLEXIBLE", r.plannedDate(), guestEmail, retryKey);
        audit(property,null,a,"REQUEST_CREATED",request.toString());
        if(!walkin && !legacy && !Boolean.TRUE.equals(repository.findVisitorPolicy(property).get("require_visitor_approval"))) {
            decide(a,request,lockRequest(request),new Review("APPROVE",null),true,true);
        } else if(!walkin) update(request,a,"PENDING");
        return request;
    }

    public List<Map<String,Object>> list(String email,UUID property) {
        UUID a=actor(email);
        if(property!=null)staff(a,property,false);
        var result=property!=null?repository.listPropertyRequests(property):
            repository.listAccountRequests(a, a);
        OffsetDateTime at=now();
        return result.stream().map(record->displayStatus(record,at)).toList();
    }
    public Map<String,Object> record(String email,UUID request) {
        UUID a=actor(email);
        var row=repository.findRequest(request);
        if(!repository.ownsTenancy(row.get("tenancy_id"), a))
            staff(a,id(row,"property_id"),false);
        return displayStatus(row,now());
    }
    private Map<String,Object> displayStatus(Map<String,Object> record,OffsetDateTime at) {
        Object state=record.get("visit_status");
        if(state==null)state=record.get("status");
        if(Boolean.TRUE.equals(record.get("voided")))state="VOIDED";
        else if(!"ACTIVE".equals(record.get("host_status"))&&Set.of("EXPECTED","PENDING").contains(state))state="CANCELLED";
        else if("EXPECTED".equals(state)&&!((OffsetDateTime)record.get("departure")).isAfter(at))state="EXPIRED";
        else if("EXPECTED".equals(state)&&Boolean.TRUE.equals(record.get("pass_revoked"))&&!Boolean.TRUE.equals(record.get("has_shareable_pass")))state="REVOKED";
        record.put("display_status",state);
        return record;
    }
    private Map<String,Object> lockRequest(UUID request) { return repository.lockRequest(request); }
    @Transactional public UUID review(String email,UUID request,Review r) {
        UUID a=actor(email);var q=lockRequest(request);UUID p=id(q,"property_id");staff(a,p,true);
        return decide(a,request,q,r,false,true);
    }
    private UUID decide(UUID a,UUID request,Map<String,Object> q,Review r,boolean immediate,boolean shareable) {
        UUID p=id(q,"property_id");
        if(r.action()==null||!Set.of("APPROVE","DECLINE").contains(r.action()))throw error(400,"Choose approve or decline.");
        if(r.reason()!=null&&r.reason().length()>1000)throw error(400,"Use at most 1000 characters for the review reason.");
        if(q.get("status").equals("APPROVED")&&r.action().equals("APPROVE"))return id(repository.findVisitId(request),"id");
        if(!q.get("status").equals("PENDING"))throw error(409,"This request has already been reviewed.");
        boolean approve=r.action().equals("APPROVE");
        if(approve){
            repository.lockTenancyId(id(q,"tenancy_id"));
            active(id(q,"tenancy_id"));
        }
        String reason=approve?r.reason():required(r.reason(),1000);
        OffsetDateTime reviewed=now(),arrival=(OffsetDateTime)q.get("arrival"),departure=(OffsetDateTime)q.get("departure");
        if(approve&&q.get("window_policy").equals("FLEXIBLE")){
            LocalDate planned=(LocalDate)q.get("planned_date");
            arrival=reviewed;
            departure=reviewed.plusHours(24);
            if(planned!=null){
                OffsetDateTime start=planned.atStartOfDay(PHILIPPINE_TIME).toInstant().atOffset(ZoneOffset.UTC);
                departure=planned.plusDays(1).atStartOfDay(PHILIPPINE_TIME).toInstant().atOffset(ZoneOffset.UTC);
                if(!departure.isAfter(reviewed))throw error(409,"The planned date has passed. Decline this request and ask the resident to invite the guest again with a new date.");
                if(start.isAfter(reviewed))arrival=start;
            }
        }
        if (approve && !departure.isAfter(reviewed)) {
            throw new FlowException(409, "VISIT_WINDOW_ENDED",
                "The visit window has ended. Decline this request and ask the resident to invite the guest again.");
        }
        repository.updateReview(approve?"APPROVED":"DECLINED", a, reviewed, reason, arrival, departure, request);
        UUID visit=null;if(approve){visit=UUID.randomUUID();repository.insertExpectedVisit(visit, request);}
        audit(p,visit,a,immediate?"PASS_READY_IMMEDIATELY":"REQUEST_"+r.action(),reason);
        if(approve && shareable && passKeys.configured() && (!"LEGACY".equals(q.get("window_policy")) || q.get("guest_link_id")!=null)) {
            createCredential(visit,departure);
        }
        if(approve && shareable && passKeys.configured() && q.get("guest_email") instanceof String email) {
            events.publishEvent(new ApprovalEmail(request,email,statusLink(q,false)));
        }
        update(request,a,approve?"EXPECTED":"DECLINED");
        return visit;
    }
    @Transactional public UUID walkin(String email,WalkIn w) {
        if(!w.hostAuthorized())throw error(400,"Confirm authorization with the active host first.");required(w.reason(),1000);
        UUID staff=actor(email);
        UUID request=createRequest(staff,w.visitor(),true);
        var row=lockRequest(request);
        UUID visit=decide(staff,request,row,new Review("APPROVE",w.reason()),false,false);
        audit(id(row,"property_id"),visit,staff,"WALK_IN_AUTHORIZED",w.reason());
        return visit;
    }
    private Map<String,Object> visit(UUID visit) {
        // Cancellation, credential changes and movement always lock the request before the visit.
        var reference=repository.findVisitRequest(visit);lockRequest(id(reference,"request_id"));
        repository.lockVisitId(visit);
        return repository.findVisitDetails(visit);
    }
    private void ownsVisit(UUID actor,Map<String,Object> v) { if(!id(v,"account_id").equals(actor))staff(actor,id(v,"property_id"),false); }
    private void update(UUID request,UUID actor,String status) {
        var scope=repository.findRequestRecipient(request);
        repository.insertUpdate(UUID.randomUUID(), request, actor, status, now());
        events.publishEvent(new Changed(request,id(scope,"property_id"),id(scope,"account_id"),status));
    }
    private String statusLink(Map<String,Object> request,boolean replace) {
        if(!replace && request.get("guest_link_id") instanceof UUID link) {
            String token=passKeys.statusLink(link);
            if(RegistrationService.hash(token).equals(request.get("guest_link_hash")))return token;
        }
        UUID link=UUID.randomUUID();
        String token=passKeys.statusLink(link);
        repository.updateGuestLink(link, RegistrationService.hash(token), request.get("id"));
        return token;
    }
    @Transactional public StatusLink shareStatus(String email,UUID request) {
        UUID a=actor(email);
        var q=lockRequest(request);
        var t=repository.findTenancyHost(q.get("tenancy_id"));
        if(!a.equals(id(t,"account_id")))staff(a,id(q,"property_id"),false);
        if(!"ACTIVE".equals(t.get("status")) || !Set.of("PENDING","APPROVED").contains(q.get("status")))
            throw error(410,"This invitation no longer has a shareable link.");
        return new StatusLink(statusLink(q,false));
    }
    private UUID createCredential(UUID visit,OffsetDateTime expiry) {
        UUID credential=UUID.randomUUID();
        repository.insertCredential(credential, visit, RegistrationService.hash(passKeys.scan(credential)), RegistrationService.hash(passKeys.share(credential)), now(), expiry);
        return credential;
    }
    @Transactional public IssuedPass issue(String email,UUID visit,Pass pass) {
        UUID a=actor(email);var v=visit(visit);ownsVisit(a,v);
        repository.lockTenancyId(id(v,"tenancy_id"));active(id(v,"tenancy_id"));
        boolean expected=v.get("status").equals("EXPECTED"),inside=v.get("status").equals("CHECKED_IN");
        if((!expected&&!inside)||Boolean.TRUE.equals(v.get("voided")))throw error(409,"This visit no longer has a shareable pass.");
        OffsetDateTime expiry=(OffsetDateTime)v.get("departure");
        if(expected&&!expiry.isAfter(now()))throw error(410,"The entry window has ended. Invite the guest again for a new pass.");
        var earlier=repository.findActiveCredentials(visit).stream().findFirst();
        String propertyName=repository.findPropertyName(v.get("property_id")).get("name").toString();
        if(!pass.replace()&&earlier.isPresent()&&earlier.get().get("share_hash")!=null){
            var credential=earlier.get(); UUID existing=id(credential,"id");
            String token=passKeys.scan(existing),share=passKeys.share(existing);
            if(RegistrationService.hash(token).equals(credential.get("token_hash"))&&RegistrationService.hash(share).equals(credential.get("share_hash")))
                return new IssuedPass(token,share,visit,(OffsetDateTime)v.get("arrival"),expiry,propertyName,!expiry.isAfter(now()));
        }
        if(inside)throw error(409,"A new pass cannot be issued after check-in. The front desk can look up the visit to check out.");
        if(!pass.replace()&&repository.hasVisitCredentials(visit))throw error(409,"The previous pass cannot be reopened. Replace it to get a new link and QR.");
        repository.replaceCredentials(visit);
        UUID credential=createCredential(visit,expiry);
        if(pass.replace()) {
            var request=lockRequest(id(v,"request_id"));
            if(request.get("guest_link_id")!=null)statusLink(request,true);
            update(id(request,"id"),a,"EXPECTED");
        }
        audit(id(v,"property_id"),visit,a,pass.replace()?"PASS_REPLACED":"PASS_ISSUED",null);
        return new IssuedPass(passKeys.scan(credential),passKeys.share(credential),visit,(OffsetDateTime)v.get("arrival"),expiry,propertyName,false);
    }
    public GuestPass guestPass(Scan link) {
        String token=link.token();
        if(token==null||!token.matches("[A-Za-z0-9_-]{43}"))throw error(404,"This guest pass link is invalid.");
        String hash=RegistrationService.hash(token);
        var request=repository.findRequestByGuestLink(hash).stream().findFirst();
        if(request.isPresent()) {
            var guest=request.get();
            if(!RegistrationService.hash(passKeys.statusLink(id(guest,"guest_link_id"))).equals(hash))
                throw error(410,"This guest pass is no longer available. Contact your host.");
            return currentGuestStatus(id(guest,"id"),guest.get("name").toString(),hash);
        }
        var credential=repository.findGuestPass(hash).stream().findFirst().orElseThrow(()->error(404,"This guest pass link is invalid."));
        OffsetDateTime expiry=(OffsetDateTime)credential.get("expires_at");
        if(!credential.get("status").equals("ACTIVE")||Boolean.TRUE.equals(credential.get("voided")))throw error(410,"This guest pass is no longer available. Contact your host.");
        if(!credential.get("visit_status").equals("CHECKED_IN")&&(!credential.get("visit_status").equals("EXPECTED")||!expiry.isAfter(now())||!credential.get("tenancy_status").equals("ACTIVE")))throw error(410,"This pass is no longer valid for entry. Ask your host for a new invitation.");
        String raw=passKeys.scan(id(credential,"id"));
        if(!RegistrationService.hash(raw).equals(credential.get("token_hash")))throw error(410,"This pass is no longer available. Ask your host for a new link.");
        return new GuestPass(raw,(OffsetDateTime)credential.get("arrival"),expiry,credential.get("name").toString(),!expiry.isAfter(now()),credential.get("visit_status").toString());
    }
    private GuestPass currentGuestStatus(UUID request,String property,String hash) {
        var record=displayStatus(repository.findGuestStatus(request, hash),now());
        String status=record.get("display_status").toString();
        OffsetDateTime end=(OffsetDateTime)record.get("departure");
        String scan=null;
        if(Set.of("EXPECTED","CHECKED_IN").contains(status) && record.get("credential_id") instanceof UUID credential) {
            String value=passKeys.scan(credential);
            if(RegistrationService.hash(value).equals(record.get("credential_hash")))scan=value;
        }
        return new GuestPass(scan,(OffsetDateTime)record.get("arrival"),end,property,end!=null&&!end.isAfter(now()),status);
    }
    UUID guestRequest(Scan link) {
        var hash=RegistrationService.hash(link.token());
        return id(repository.findGuestRequest(hash, hash),"id");
    }
    @org.springframework.transaction.event.TransactionalEventListener
    public void sendApproval(ApprovalEmail email) {
        try { delivery.deliverVisitorApproval(email.request(),email.email(),email.link()); }
        catch(FlowException unavailable) {
            // The visit is already committed. The resident can still share its link manually.
            org.slf4j.LoggerFactory.getLogger(VisitorService.class).warn("Guest approval email delivery failed.");
        }
    }
    @Transactional public void revokePass(String email,UUID visit,Review review) {
        UUID a=actor(email);var v=visit(visit);UUID p=id(v,"property_id");
        if(!id(v,"account_id").equals(a))staff(a,p,true);
        String reason=required(review.reason(),1000);
        if(repository.revokeCredential(visit)>0) {
            audit(p,visit,a,"REVOKE",reason);
            update(id(v,"request_id"),a,"REVOKED");
        }
    }
    @Transactional public void cancel(String email,UUID request) {
        UUID a=actor(email);var q=lockRequest(request);var host=repository.findTenancyAccount(q.get("tenancy_id"));
        if(!id(host,"account_id").equals(a))staff(a,id(q,"property_id"),true);
        var visits=repository.lockRequestVisits(request);
        if(q.get("status").equals("CANCELLED"))return;
        if(!visits.isEmpty()&&!Set.of("EXPECTED","CANCELLED").contains(visits.get(0).get("status")))throw error(409,"A visit with entry evidence cannot be cancelled. Use checkout or an audited correction.");
        if(q.get("status").equals("DECLINED"))throw error(409,"This request was declined.");
        repository.cancelRequest(request);
        for(var v:visits){repository.cancelVisit(v.get("id"));repository.revokeCredential(v.get("id"));}
        audit(id(q,"property_id"),visits.isEmpty()?null:id(visits.get(0),"id"),a,"REQUEST_CANCELLED",null);
        update(request,a,"CANCELLED");
    }
    private String tokenProblem(UUID property,String token,Map<String,Object> v,boolean entry) {
        if(token==null||!token.matches("haruhay:visit:[A-Za-z0-9_-]{43}"))return "Unreadable or non-Haruhay pass.";
        var found=repository.findCredentialsByToken(RegistrationService.hash(token));
        if(found.isEmpty())return "Invalid pass.";var c=found.get(0);
        if(!id(c,"visit_id").equals(id(v,"id"))||!id(v,"property_id").equals(property))return "This pass belongs to a different visit or property.";
        if(c.get("status").equals("REPLACED"))return "This pass was replaced. Ask for the current pass or find the guest.";
        if(v.get("status").equals("CHECKED_IN")&&!entry)return null; // Expiry/revocation never prevents controlled departure.
        if(!c.get("status").equals("ACTIVE"))return "This pass is replaced, revoked or completed.";
        if(!((OffsetDateTime)c.get("expires_at")).isAfter(now()))return "This pass has expired. Ask the resident to send a new invitation.";
        return entryProblem(v);
    }
    private String entryProblem(Map<String,Object> v) {
        if(!v.get("status").equals("EXPECTED")||Boolean.TRUE.equals(v.get("voided"))||!v.get("request_status").equals("APPROVED"))return "This visit is not awaiting arrival. Do not record another entry.";
        if(!repository.hasActiveStay(v.get("tenancy_id")))return "The host no longer has an active tenancy.";
        if(repository.hasRevokedCredentials(v.get("id"))&&!repository.hasActiveCredentials(v.get("id")))return "This visit pass was revoked. An authorized replacement is required before entry.";
        if(now().isBefore((OffsetDateTime)v.get("arrival")))return "This visit is scheduled for later. Check the approved entry window.";
        if(!now().isBefore((OffsetDateTime)v.get("departure")))return "The entry window has ended. Ask the resident to send a new invitation.";
        return null;
    }
    @Transactional public Map<String,Object> scan(String email,UUID property,Scan scan) {
        UUID a=actor(email);staff(a,property,false);String raw=scan.token();
        var credentials=raw==null||raw.length()>100?List.<Map<String,Object>>of():repository.findVisitByToken(RegistrationService.hash(raw));
        if(credentials.isEmpty()){audit(property,null,a,"SCAN_DENIED","Invalid pass");return Map.of("allowed",false,"message","Invalid or non-Haruhay pass.");}
        UUID visit=id(credentials.get(0),"visit_id");var v=visit(visit);String problem=tokenProblem(property,raw,v,false);
        if(problem!=null){audit(property,null,a,"SCAN_DENIED",problem);return Map.of("allowed",false,"message",problem);}
        audit(property,visit,a,"PASS_VALIDATED",null);return Map.of("allowed",true,"record",displayStatus(repository.findRecordByVisit(visit),now()));
    }
    @Transactional public Map<String,Object> movement(String email,UUID property,UUID visit,Movement m) {
        UUID a=actor(email);staff(a,property,false);var v=visit(visit);if(!property.equals(id(v,"property_id")))throw error(403,"Visit not in this property.");
        if(m.action()==null||m.method()==null||!Set.of("ENTRY","EXIT").contains(m.action())||!Set.of("QR","MANUAL").contains(m.method()))throw error(400,"Choose an explicit entry or exit and verification method.");
        if(m.reason()!=null&&m.reason().length()>1000||m.idType()!=null&&m.idType().length()>80)throw error(400,"Keep verification details within the displayed limits.");
        if(m.action().equals("ENTRY")&&v.get("status").equals("CHECKED_IN")||m.action().equals("EXIT")&&v.get("status").equals("CHECKED_OUT"))return Map.of("allowed",true,"message","This movement was already recorded.");
        if(m.action().equals("ENTRY"))repository.lockTenancyId(id(v,"tenancy_id"));
        String problem=m.action().equals("ENTRY")?entryProblem(v):v.get("status").equals("CHECKED_IN")?null:"Only an open visit can be checked out.";
        if(problem==null&&m.method().equals("QR"))problem=tokenProblem(property,m.token(),v,m.action().equals("ENTRY"));
        if(problem!=null){audit(property,visit,a,"MOVEMENT_DENIED",problem);return Map.of("allowed",false,"message",problem);}
        if(m.action().equals("ENTRY")&&!m.identityConfirmed())throw error(400,"Confirm the visitor's presented identity first.");
        String idType=m.action().equals("ENTRY")?required(m.idType(),80):m.idType();
        if(m.idLastFour()!=null&&!m.idLastFour().isBlank()&&!m.idLastFour().matches("[A-Za-z0-9]{4}"))throw error(400,"Record only the last four alphanumeric ID characters, or leave blank.");
        String reason=m.method().equals("MANUAL")?required(m.reason(),1000):m.reason();
        OffsetDateTime occurred=now();
        repository.insertMovement(UUID.randomUUID(), visit, m.action(), a, occurred, m.method(), idType, m.idLastFour(), reason);
        repository.updateVisitMovement(m.action().equals("ENTRY")?"CHECKED_IN":"CHECKED_OUT", occurred, visit, m.action().equals("ENTRY"));
        if(m.action().equals("EXIT"))repository.completeCredential(visit);
        audit(property,visit,a,m.action()+"_"+m.method(),reason);
        update(id(v,"request_id"),a,m.action().equals("ENTRY")?"CHECKED_IN":"CHECKED_OUT");
        return Map.of("allowed",true,"message",m.action().equals("ENTRY")?"Visitor checked in.":"Visitor checked out.");
    }
    @Transactional public void amend(String email,UUID property,UUID visit,Review r) {
        UUID a=actor(email);staff(a,property,true);var v=visit(visit);if(!property.equals(id(v,"property_id")))throw error(403,"Visit not in this property.");String reason=required(r.reason(),1000);
        if(r.action()==null)throw error(400,"Choose a correction action.");
        if(r.action().equals("REVOKE")){
            if(repository.revokeCredential(visit)>0)
                update(id(v,"request_id"),a,"REVOKED");
        }
        else if(r.action().equals("VOID")){if(v.get("status").equals("CHECKED_IN"))throw error(409,"Check out the open visit before voiding it.");repository.voidVisit(visit);repository.revokeCredential(visit);}
        else if(!r.action().equals("CORRECTION"))throw error(400,"Choose correction, revoke or void.");
        audit(property,visit,a,r.action(),reason);
        if(r.action().equals("VOID"))update(id(v,"request_id"),a,"VOIDED");
    }
    public List<Map<String,Object>> history(String email,UUID property,UUID visit) {UUID a=actor(email);staff(a,property,false);if(!repository.belongsToProperty(visit, property))throw error(404,"Visit not found.");return repository.listVisitHistory(visit);}
    public List<Map<String,Object>> activity(String email,UUID property) {staff(actor(email),property,false);return repository.listPropertyHistory(property);}
}
