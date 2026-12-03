package com.haruhay.backend.Repository;

import com.haruhay.backend.error.FlowException;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

@Repository
public class RegistrationRepository {
    private static final String APPLICATIONS="""
        SELECT a.id,a.invitation_id,a.full_name,a.contact,a.status,a.submitted_at,a.reviewed_at,a.review_reason,
        u.email,u.email_verified,p.name AS property_name,p.sample,r.label AS room_label,h.status AS reservation_status
        FROM registration_applications a JOIN accounts u ON u.id=a.account_id JOIN invitations i ON i.id=a.invitation_id
        JOIN reservations h ON h.id=i.reservation_id JOIN rooms r ON r.id=h.room_id JOIN properties p ON p.id=r.property_id
        """;

    private final JdbcTemplate db;

    public RegistrationRepository(JdbcTemplate db) {
        this.db = db;
    }

    public int insertAudit(UUID id, UUID entityId, String event, UUID actorId, OffsetDateTime occurredAt, String reason) {
        return db.update("INSERT INTO registration_audit(id,entity_id,event,actor_id,occurred_at,reason) VALUES(?,?,?,?,?,?)", id, entityId, event, actorId, occurredAt, reason);
    }

    public Map<String,Object> findAccount(String email) {
        return one("""
            SELECT a.id,a.email,a.full_name,a.contact,a.role,a.email_verified,a.nickname,p.version AS photo_version
            FROM accounts a LEFT JOIN resident_profile_photos p ON p.account_id=a.id WHERE a.email=?
            """, email);
    }

    public Integer countGuardAssignments(Object id) {
        return db.queryForObject("SELECT count(*) FROM property_guard_assignments WHERE account_id=?", Integer.class, id);
    }

    public Integer countTechnicianAssignments(Object id) {
        return db.queryForObject("SELECT count(*) FROM maintenance_staff WHERE account_id=?", Integer.class, id);
    }

    public Integer countOwnedRooms(UUID room, UUID actor) {
        return db.queryForObject("SELECT count(*) FROM rooms r JOIN properties p ON p.id=r.property_id WHERE r.id=? AND p.owner_id=?", Integer.class, room, actor);
    }

    public List<Map<String,Object>> listOwnerRooms(UUID ownerId) {
        return rows("""
            SELECT r.id,r.property_id,r.label,r.capacity,p.name AS property_name,p.sample,
            (SELECT count(*) FROM reservations h WHERE h.room_id=r.id AND h.status='HELD') AS held,
            (SELECT count(*) FROM tenancies t WHERE t.room_id=r.id AND t.status='ACTIVE') AS active
            FROM rooms r JOIN properties p ON p.id=r.property_id WHERE p.owner_id=? ORDER BY p.name,r.label
            """, ownerId);
    }

    public Map<String,Object> lockRoom(UUID room) {
        return one("SELECT * FROM rooms WHERE id=? FOR UPDATE", room);
    }

    public Integer countHeldReservations(UUID room) {
        return db.queryForObject("SELECT count(*) FROM reservations WHERE room_id=? AND status='HELD'", Integer.class, room);
    }

    public Integer countActiveStays(UUID room) {
        return db.queryForObject("SELECT count(*) FROM tenancies WHERE room_id=? AND status='ACTIVE'", Integer.class, room);
    }

    public int insertHeldReservation(UUID id, UUID roomId, UUID createdBy, OffsetDateTime createdAt) {
        return db.update("INSERT INTO reservations(id,room_id,status,created_by,created_at) VALUES(?,?,'HELD',?,?)", id, roomId, createdBy, createdAt);
    }

    public int insertInvitation(
        UUID id, UUID reservationId, String email, String tokenHash, OffsetDateTime tokenExpiresAt,
        UUID createdBy, OffsetDateTime createdAt
    ) {
        return db.update("""
            INSERT INTO invitations(id,reservation_id,email,token_hash,token_expires_at,status,created_by,created_at)
            VALUES(?,?,?,?,?,'OPEN',?,?)
            """, id, reservationId, email, tokenHash, tokenExpiresAt, createdBy, createdAt);
    }

    public Map<String,Object> findInvitationRoom(UUID invitation) {
        return one("SELECT h.room_id FROM invitations i JOIN reservations h ON h.id=i.reservation_id WHERE i.id=?", invitation);
    }

    public Map<String,Object> lockInvitation(UUID invitation) {
        return one("SELECT i.*,h.room_id,h.status AS reservation_status FROM invitations i JOIN reservations h ON h.id=i.reservation_id WHERE i.id=? FOR UPDATE", invitation);
    }

    public int cancelInvitation(UUID actor, OffsetDateTime timestamp, String reason, UUID invitation) {
        return db.update("UPDATE invitations SET status='CANCELLED',updated_by=?,updated_at=?,reason=? WHERE id=?", actor, timestamp, reason, invitation);
    }

    public int releaseReservation(UUID actor, OffsetDateTime timestamp, String reason, UUID reservationId) {
        return db.update("UPDATE reservations SET status='RELEASED',updated_by=?,updated_at=?,reason=? WHERE id=?", actor, timestamp, reason, reservationId);
    }

    public int cancelInvitedApplication(UUID actor, OffsetDateTime timestamp, String reason, UUID invitation) {
        return db.update("UPDATE registration_applications SET status='CANCELLED',reviewed_by=?,reviewed_at=?,review_reason=? WHERE invitation_id=?", actor, timestamp, reason, invitation);
    }

    public int replaceInvitationToken(
        String tokenHash, OffsetDateTime expiry, UUID actor, OffsetDateTime timestamp, String reason,
        UUID invitation
    ) {
        return db.update("UPDATE invitations SET token_hash=?,token_expires_at=?,status='OPEN',updated_by=?,updated_at=?,reason=? WHERE id=?", tokenHash, expiry, actor, timestamp, reason, invitation);
    }

    public int revokeInvitation(UUID actor, OffsetDateTime timestamp, String reason, UUID invitation) {
        return db.update("UPDATE invitations SET status='REVOKED',updated_by=?,updated_at=?,reason=? WHERE id=?", actor, timestamp, reason, invitation);
    }

    public List<Map<String,Object>> findInvitationIdsByHash(String tokenHash) {
        return rows("SELECT id FROM invitations WHERE token_hash=?", tokenHash);
    }

    public Map<String,Object> findInvitationPreview(UUID invitation) {
        return one("""
            SELECT i.status,i.token_expires_at,h.status AS reservation_status,p.name AS property_name,r.label AS room_label,r.capacity,p.sample
            FROM invitations i JOIN reservations h ON h.id=i.reservation_id JOIN rooms r ON r.id=h.room_id
            JOIN properties p ON p.id=r.property_id WHERE i.id=?
            """, invitation);
    }

    public Integer countAccountsByEmail(String normalized) {
        return db.queryForObject("SELECT count(*) FROM accounts WHERE email=?", Integer.class, normalized);
    }

    public int insertApplicant(
        UUID id, String email, String passwordHash, String fullName, String contact, OffsetDateTime createdAt
    ) {
        return db.update("INSERT INTO accounts(id,email,password_hash,full_name,contact,role,email_verified,created_at) VALUES(?,?,?,?,?,'APPLICANT',FALSE,?)", id, email, passwordHash, fullName, contact, createdAt);
    }

    public Map<String,Object> lockEmailVerification(UUID user) {
        return one("SELECT email_verified FROM accounts WHERE id=? FOR UPDATE", user);
    }

    public int insertInvitedApplication(
        UUID id, UUID invitationId, UUID accountId, String fullName, String contact, String status,
        OffsetDateTime submittedAt
    ) {
        return db.update("INSERT INTO registration_applications(id,invitation_id,account_id,full_name,contact,status,submitted_at) VALUES(?,?,?,?,?,?,?)", id, invitationId, accountId, fullName, contact, status, submittedAt);
    }

    public int claimInvitation(UUID user, OffsetDateTime timestamp, UUID invitation) {
        return db.update("UPDATE invitations SET status='CLAIMED',updated_by=?,updated_at=? WHERE id=?", user, timestamp, invitation);
    }

    public int deleteVerification(UUID account) {
        return db.update("DELETE FROM email_verifications WHERE account_id=?", account);
    }

    public int insertVerification(UUID id, UUID accountId, String tokenHash, OffsetDateTime expiresAt) {
        return db.update("INSERT INTO email_verifications(id,account_id,token_hash,expires_at) VALUES(?,?,?,?)", id, accountId, tokenHash, expiresAt);
    }

    public Map<String,Object> lockAccountEmail(UUID user) {
        return one("SELECT email,email_verified FROM accounts WHERE id=? FOR UPDATE", user);
    }

    public Map<String,Object> findVerificationAccount(String tokenHash) {
        return one("SELECT account_id FROM email_verifications WHERE token_hash=?", tokenHash);
    }

    public Map<String,Object> lockAccount(UUID user) {
        return one("SELECT id FROM accounts WHERE id=? FOR UPDATE", user);
    }

    public List<Map<String,Object>> findVerificationTokens(String tokenHash) {
        return rows("SELECT * FROM email_verifications WHERE token_hash=?", tokenHash);
    }

    public int markEmailVerified(UUID user) {
        return db.update("UPDATE accounts SET email_verified=TRUE WHERE id=?", user);
    }

    public int markApplicationsVerified(UUID user) {
        return db.update("UPDATE registration_applications SET status='PENDING_APPROVAL' WHERE account_id=? AND status='AWAITING_EMAIL'", user);
    }

    public List<Map<String,Object>> listAccountApplications(UUID id) {
        return rows(APPLICATIONS+" WHERE a.account_id=? ORDER BY a.submitted_at DESC", id);
    }

    public List<Map<String,Object>> listOwnerApplications(UUID ownerId) {
        return rows(APPLICATIONS+" WHERE p.owner_id=? ORDER BY a.submitted_at DESC", ownerId);
    }

    public List<Map<String,Object>> listOwnerInvitations(UUID ownerId) {
        return rows("""
            SELECT i.id,i.email,i.status,i.token_expires_at,i.created_at,i.updated_at,i.reason,
            h.id AS reservation_id,h.status AS reservation_status,p.name AS property_name,p.sample,r.label AS room_label,
            a.id AS application_id,a.status AS application_status
            FROM invitations i JOIN reservations h ON h.id=i.reservation_id JOIN rooms r ON r.id=h.room_id
            JOIN properties p ON p.id=r.property_id LEFT JOIN registration_applications a ON a.invitation_id=i.id
            WHERE p.owner_id=? ORDER BY i.created_at DESC
            """, ownerId);
    }

    public Map<String,Object> findApplicationInvitation(UUID application) {
        return one("SELECT invitation_id FROM registration_applications WHERE id=?", application);
    }

    public Map<String,Object> lockApplication(UUID application) {
        return one("SELECT * FROM registration_applications WHERE id=? FOR UPDATE", application);
    }

    public int convertReservation(UUID actor, OffsetDateTime timestamp, UUID reservationId) {
        return db.update("UPDATE reservations SET status='CONVERTED',updated_by=?,updated_at=?,reason='Approved tenancy' WHERE id=?", actor, timestamp, reservationId);
    }

    public int insertTenancy(
        UUID id, UUID reservationId, UUID applicationId, UUID accountId, UUID roomId, OffsetDateTime startedAt,
        UUID approvedBy
    ) {
        return db.update("INSERT INTO tenancies(id,reservation_id,application_id,account_id,room_id,status,started_at,approved_by) VALUES(?,?,?,?,?,'ACTIVE',?,?)", id, reservationId, applicationId, accountId, roomId, startedAt, approvedBy);
    }

    public int updateReview(String next, UUID actor, OffsetDateTime timestamp, String reason, UUID application) {
        return db.update("UPDATE registration_applications SET status=?,reviewed_by=?,reviewed_at=?,review_reason=? WHERE id=?", next, actor, timestamp, reason, application);
    }

    public int submitCorrections(String trim, String trim2, OffsetDateTime timestamp, UUID application) {
        return db.update("UPDATE registration_applications SET full_name=?,contact=?,status='PENDING_APPROVAL',submitted_at=? WHERE id=?", trim, trim2, timestamp, application);
    }

    public List<Map<String,Object>> listAccountTenancies(UUID id) {
        return rows("""
            SELECT t.id,t.started_at,p.name AS property_name,r.label AS room_label FROM tenancies t
            JOIN rooms r ON r.id=t.room_id JOIN properties p ON p.id=r.property_id
            WHERE t.account_id=? AND t.status='ACTIVE'
            """, id);
    }

    public Map<String,Object> findInvitationReservation(UUID invitation) {
        return one("SELECT h.room_id,h.id AS reservation_id FROM invitations i JOIN reservations h ON h.id=i.reservation_id WHERE i.id=?", invitation);
    }

    public List<Map<String,Object>> listInvitationAudit(UUID invitation, UUID reservationId, UUID invitation2) {
        return rows("""
            SELECT e.event,e.occurred_at,e.reason,u.email AS actor_email FROM registration_audit e
            LEFT JOIN accounts u ON u.id=e.actor_id WHERE e.entity_id IN (?,?)
            OR e.entity_id IN (SELECT id FROM registration_applications WHERE invitation_id=?) ORDER BY e.occurred_at
            """, invitation, reservationId, invitation2);
    }

    private List<Map<String,Object>> rows(String sql,Object... args) {
        List<Map<String,Object>> result=db.queryForList(sql,args);
        // PostgreSQL returns Timestamp for timestamptz; H2 returns OffsetDateTime.
        result.forEach(row -> row.replaceAll((key,value) -> value instanceof java.sql.Timestamp t
            ? t.toInstant().atOffset(ZoneOffset.UTC) : value));
        return result;
    }

    private Map<String,Object> one(String sql,Object... args) {
        return rows(sql,args).stream().findFirst().orElseThrow(() -> new FlowException(404,"NOT_FOUND","Record not found."));
    }
}
