package com.haruhay.backend.Service;

import com.haruhay.backend.error.FlowException;
import com.haruhay.backend.Repository.RegistrationRepository;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.*;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** All room occupancy writes lock the same room first; reservations never expire with their tokens. */
@Service
public class RegistrationService {
    private final RegistrationRepository repository;
    private final PasswordEncoder passwords;
    private final VerificationDelivery delivery;
    private final Clock clock;
    private final Duration invitationTtl, verificationTtl;
    private final String frontend;
    private final SecureRandom random=new SecureRandom();
    public RegistrationService(RegistrationRepository repository, PasswordEncoder passwords, VerificationDelivery delivery, Clock clock,
            @Value("${haruhay.invitation-ttl:72h}") Duration invitationTtl,
            @Value("${haruhay.verification-ttl:24h}") Duration verificationTtl,
            @Value("${haruhay.frontend-url}") String frontend) {
        this.repository = repository; this.passwords=passwords; this.delivery=delivery; this.clock=clock;
        this.invitationTtl=invitationTtl; this.verificationTtl=verificationTtl; this.frontend=frontend;
        if (invitationTtl.isNegative() || invitationTtl.isZero() || verificationTtl.isNegative() || verificationTtl.isZero())
            throw new IllegalArgumentException("Token lifetimes must be positive.");
    }
    private OffsetDateTime now() { return OffsetDateTime.ofInstant(clock.instant(),ZoneOffset.UTC); }
    private UUID id(Map<String,Object> r,String k) { return UUID.fromString(r.get(k).toString()); }
    private String str(Map<String,Object> r,String k) { return String.valueOf(r.get(k)); }

    private String token() { byte[] bytes=new byte[32]; random.nextBytes(bytes); return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes); }
    public static String hash(String token) {
        try { return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(token.getBytes(StandardCharsets.UTF_8))); }
        catch (Exception e) { throw new IllegalStateException(e); }
    }
    static void requirePassword(String password) {
        if (password==null || password.length()<12 || password.length()>72 || password.getBytes(StandardCharsets.UTF_8).length>72)
            throw new FlowException(400,"PASSWORD","Use a password with at least 12 characters and at most 72 UTF-8 bytes.");
    }
    private void audit(UUID entity,String event,UUID actor,String reason) {
        repository.insertAudit(UUID.randomUUID(), entity, event, actor, now(), reason);
    }
    public Map<String,Object> account(String email) {
        var account=repository.findAccount(email);
        if (!account.get("role").equals("OWNER") && repository.countGuardAssignments(account.get("id"))>0) account.put("role","GUARD");
        if ("APPLICANT".equals(account.get("role")) && repository.countTechnicianAssignments(account.get("id"))>0) account.put("role","TECHNICIAN");
        return account;
    }
    private UUID owner(String email) {
        Map<String,Object> account=account(email);
        if (!str(account,"role").equals("OWNER")) throw new FlowException(403,"FORBIDDEN","Owner access required.");
        return id(account,"id");
    }
    private void owns(UUID actor,UUID room) {
        if (repository.countOwnedRooms(room, actor)!=1) throw new FlowException(404,"NOT_FOUND","Property or room not found.");
    }
    public List<Map<String,Object>> rooms(String email) {
        return repository.listOwnerRooms(owner(email));
    }
    private Map<String,Object> lockRoom(UUID room) { return repository.lockRoom(room); }
    @Transactional
    public Map<String,Object> createInvitation(String email,UUID property,UUID room,String invitee) {
        UUID actor=owner(email); owns(actor,room);
        Map<String,Object> r=lockRoom(room);
        if (!id(r,"property_id").equals(property)) throw new FlowException(400,"ROOM_MISMATCH","Choose a room in the selected property.");
        int held=repository.countHeldReservations(room);
        int active=repository.countActiveStays(room);
        if (held+active>=((Number)r.get("capacity")).intValue()) throw new FlowException(409,"ROOM_FULL","This room has no available occupancy slots.");
        UUID reservation=UUID.randomUUID(), invitation=UUID.randomUUID();
        String raw=token(); OffsetDateTime expiry=now().plus(invitationTtl);
        repository.insertHeldReservation(reservation, room, actor, now());
        repository.insertInvitation(invitation, reservation, invitee.trim().toLowerCase(Locale.ROOT), hash(raw), expiry, actor, now());
        audit(reservation,"RESERVATION_HELD",actor,"Invitation created");
        audit(invitation,"INVITATION_CREATED",actor,null);
        return issued(invitation,raw,expiry);
    }
    private Map<String,Object> issued(UUID invitation,String raw,OffsetDateTime expiry) {
        return Map.of("id",invitation,"link",frontend+"/#/account/invitation?token="+raw,"token",raw,"expiresAt",expiry,
            "message","Copy this private link now. It is shown only once. The slot stays reserved until explicitly released.");
    }
    private Map<String,Object> lockInvitation(UUID invitation) {
        Map<String,Object> pointer=repository.findInvitationRoom(invitation);
        lockRoom(id(pointer,"room_id"));
        return repository.lockInvitation(invitation);
    }
    @Transactional
    public Map<String,Object> invitationAction(String email,UUID invitation,String action,String reason) {
        UUID actor=owner(email); Map<String,Object> i=lockInvitation(invitation); owns(actor,id(i,"room_id"));
        if (!str(i,"reservation_status").equals("HELD")) throw new FlowException(409,"NOT_HELD","This reservation is no longer held.");
        if (action.equals("cancel")) {
            repository.cancelInvitation(actor, now(), reason, invitation);
            repository.releaseReservation(actor, now(), reason, id(i,"reservation_id"));
            repository.cancelInvitedApplication(actor, now(), reason, invitation);
            audit(invitation,"INVITATION_CANCELLED",actor,reason); audit(id(i,"reservation_id"),"RESERVATION_RELEASED",actor,reason);
        } else {
            if (str(i,"status").equals("CLAIMED")) throw new FlowException(409,"CLAIMED","This invitation already has an application. Review or explicitly cancel it.");
            if (action.equals("replace")) {
                String raw=token(); OffsetDateTime expiry=now().plus(invitationTtl);
                repository.replaceInvitationToken(hash(raw), expiry, actor, now(), reason, invitation);
                audit(invitation,"TOKEN_REPLACED",actor,reason); return issued(invitation,raw,expiry);
            }
            if (!action.equals("revoke")) throw new FlowException(400,"ACTION","Unknown action.");
            repository.revokeInvitation(actor, now(), reason, invitation);
            audit(invitation,"TOKEN_REVOKED",actor,reason);
        }
        return Map.of("message",action.equals("cancel") ? "Invitation cancelled and reservation released." : "Token revoked. Reservation remains held.");
    }
    private void usable(Map<String,Object> i) {
        String status=str(i,"status");
        if (status.equals("CLAIMED")) throw new FlowException(409,"CLAIMED","This invitation was already claimed. Sign in to view your application.");
        if (!status.equals("OPEN")) throw new FlowException(410,status,"This invitation is "+status.toLowerCase(Locale.ROOT)+". Contact the owner.");
        Instant expiry=((OffsetDateTime)i.get("token_expires_at")).toInstant();
        if (!clock.instant().isBefore(expiry)) throw new FlowException(410,"EXPIRED","This invitation token has expired. Ask the owner for a replacement; the reservation remains held.");
        if (!str(i,"reservation_status").equals("HELD")) throw new FlowException(410,"RELEASED","The reservation is no longer available.");
    }
    private UUID invitationForToken(String raw) {
        if (raw==null || raw.length()!=43) throw new FlowException(404,"INVALID","Invitation is invalid. Check the private link.");
        List<Map<String,Object>> rows=repository.findInvitationIdsByHash(hash(raw));
        if (rows.isEmpty()) throw new FlowException(404,"INVALID","Invitation is invalid or has been replaced. Contact the owner.");
        return id(rows.getFirst(),"id");
    }
    @Transactional(readOnly=true)
    public Map<String,Object> inspect(String raw) {
        UUID invitation=invitationForToken(raw);
        Map<String,Object> i=repository.findInvitationPreview(invitation);
        usable(i);
        return Map.of("propertyName",i.get("property_name"),"roomLabel",i.get("room_label"),"capacity",i.get("capacity"),
            "sample",i.get("sample"),"expiresAt",i.get("token_expires_at"));
    }
    @Transactional
    public Map<String,Object> claim(String raw,String email,String name,String contact,String password,String authenticatedEmail) {
        UUID invitation=invitationForToken(raw); Map<String,Object> i=lockInvitation(invitation); usable(i);
        String normalized=email.trim().toLowerCase(Locale.ROOT);
        if (!normalized.equals(str(i,"email"))) throw new FlowException(400,"EMAIL_MISMATCH","Email must match the address invited by the owner.");
        UUID user;
        if (authenticatedEmail!=null) {
            Map<String,Object> a=account(authenticatedEmail); user=id(a,"id");
            if (Set.of("TECHNICIAN","GUARD").contains(a.get("role"))) throw new FlowException(403,"STAFF_ACCOUNT","Use a separate resident account to apply.");
            if (!str(a,"email").equals(normalized)) throw new FlowException(403,"EMAIL_MISMATCH","Sign in using the invited email address.");
        } else {
            if (repository.countAccountsByEmail(normalized)>0)
                throw new FlowException(409,"ACCOUNT_EXISTS","An account already exists. Sign in, then accept this invitation.");
            requirePassword(password);
            user=UUID.randomUUID();
            repository.insertApplicant(user, normalized, passwords.encode(password), name.trim(), contact.trim(), now());
            audit(user,"ACCOUNT_CREATED",user,null);
        }
        Map<String,Object> a=repository.lockEmailVerification(user);
        boolean verified=Boolean.TRUE.equals(a.get("email_verified"));
        UUID app=UUID.randomUUID();
        repository.insertInvitedApplication(app, invitation, user, name.trim(), contact.trim(), verified ? "PENDING_APPROVAL" : "AWAITING_EMAIL", now());
        repository.claimInvitation(user, now(), invitation);
        audit(invitation,"INVITATION_CLAIMED",user,null); audit(app,"APPLICATION_SUBMITTED",user,null);
        String channel=verified ? "NOT_REQUIRED" : sendVerification(user,normalized);
        return Map.of("applicationId",app,"status",verified ? "PENDING_APPROVAL" : "AWAITING_EMAIL","delivery",channel);
    }
    private String sendVerification(UUID account,String email) {
        String raw=token();
        repository.deleteVerification(account);
        repository.insertVerification(UUID.randomUUID(), account, hash(raw), now().plus(verificationTtl));
        return delivery.deliver(account,email,raw);
    }
    @Transactional
    public Map<String,Object> resend(String email) {
        Map<String,Object> a=account(email); UUID user=id(a,"id");
        a=repository.lockAccountEmail(user);
        if (Boolean.TRUE.equals(a.get("email_verified"))) return Map.of("delivery","NOT_REQUIRED","message","Email already verified.");
        audit(user,"VERIFICATION_REPLACED",user,null);
        return Map.of("delivery",sendVerification(user,email));
    }
    @Transactional
    public Map<String,Object> verify(String raw) {
        if (raw==null || raw.length()!=43) throw new FlowException(400,"INVALID_VERIFICATION","Invalid verification link.");
        Map<String,Object> v=repository.findVerificationAccount(hash(raw));
        UUID user=id(v,"account_id");
        repository.lockAccount(user);
        List<Map<String,Object>> tokens=repository.findVerificationTokens(hash(raw));
        if (tokens.isEmpty()) throw new FlowException(410,"USED_VERIFICATION","Verification link was replaced or already used. Sign in to view status.");
        v=tokens.getFirst();
        if (!clock.instant().isBefore(((OffsetDateTime)v.get("expires_at")).toInstant()))
            throw new FlowException(410,"EXPIRED_VERIFICATION","Verification link expired. Sign in to request another.");
        repository.markEmailVerified(user);
        repository.markApplicationsVerified(user);
        repository.deleteVerification(user);
        audit(user,"EMAIL_VERIFIED",user,null);
        return Map.of("message","Email verified. Your application is pending owner approval.");
    }

    public List<Map<String,Object>> myApplications(String email) {
        return repository.listAccountApplications(id(account(email),"id"));
    }
    public List<Map<String,Object>> applications(String email) {
        return repository.listOwnerApplications(owner(email));
    }
    public List<Map<String,Object>> invitations(String email) {
        return repository.listOwnerInvitations(owner(email));
    }
    private Map<String,Object> lockApplication(UUID application) {
        Map<String,Object> a=repository.findApplicationInvitation(application);
        Map<String,Object> i=lockInvitation(id(a,"invitation_id"));
        Map<String,Object> result=new HashMap<>(repository.lockApplication(application));
        result.put("room_id",i.get("room_id")); result.put("reservation_id",i.get("reservation_id"));
        result.put("reservation_status",i.get("reservation_status"));
        return result;
    }
    @Transactional
    public Map<String,Object> review(String email,UUID application,String action,String reason) {
        UUID actor=owner(email); Map<String,Object> a=lockApplication(application); UUID room=id(a,"room_id"); owns(actor,room);
        String status=str(a,"status");
        if (action.equals("approve") && status.equals("APPROVED")) return Map.of("message","Already approved. No duplicate tenancy created.");
        if (!status.equals("PENDING_APPROVAL")) throw new FlowException(409,"APPLICATION_STATE","Only verified applications pending approval can be reviewed.");
        if (!str(a,"reservation_status").equals("HELD")) throw new FlowException(409,"NOT_HELD","The reservation is no longer held.");
        String next=switch(action) { case "approve" -> "APPROVED"; case "corrections" -> "CORRECTIONS_REQUESTED"; case "reject" -> "REJECTED";
            default -> throw new FlowException(400,"ACTION","Unknown review action."); };
        if (action.equals("approve")) {
            repository.convertReservation(actor, now(), id(a,"reservation_id"));
            repository.insertTenancy(UUID.randomUUID(), id(a,"reservation_id"), application, id(a,"account_id"), room, now(), actor);
            audit(id(a,"reservation_id"),"RESERVATION_CONVERTED",actor,reason);
        }
        repository.updateReview(next, actor, now(), reason, application);
        audit(application,"APPLICATION_"+next,actor,reason);
        return Map.of("status",next,"message",next.equals("APPROVED") ? "Approved. Reservation converted to active tenancy." : "Review saved. Reservation remains held.");
    }
    @Transactional
    public Map<String,Object> correct(String email,UUID application,String name,String contact) {
        Map<String,Object> a=lockApplication(application); UUID user=id(account(email),"id");
        if (!id(a,"account_id").equals(user)) throw new FlowException(404,"NOT_FOUND","Application not found.");
        if (!str(a,"status").equals("CORRECTIONS_REQUESTED") || !str(a,"reservation_status").equals("HELD"))
            throw new FlowException(409,"APPLICATION_STATE","This application is not awaiting corrections.");
        repository.submitCorrections(name.trim(), contact.trim(), now(), application);
        audit(application,"CORRECTIONS_SUBMITTED",user,null);
        return Map.of("message","Corrections submitted. Pending owner approval.");
    }
    public List<Map<String,Object>> tenancies(String email) {
        List<Map<String,Object>> rows=repository.listAccountTenancies(id(account(email),"id"));
        if (rows.isEmpty()) throw new FlowException(403,"APPROVAL_REQUIRED","An approved active tenancy is required for resident services.");
        return rows;
    }
    public List<Map<String,Object>> history(String email,UUID invitation) {
        Map<String,Object> scope=repository.findInvitationReservation(invitation);
        owns(owner(email),id(scope,"room_id"));
        return repository.listInvitationAudit(invitation, id(scope,"reservation_id"), invitation);
    }
}
