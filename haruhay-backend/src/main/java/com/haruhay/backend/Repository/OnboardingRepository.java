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
public class OnboardingRepository {
    private static final String VIEW="""
        SELECT a.id,a.invitation_id,a.property_id,
        CASE WHEN a.status='APPROVED' THEN u.full_name ELSE a.full_name END AS full_name,
        CASE WHEN a.status='APPROVED' THEN u.contact ELSE a.contact END AS contact,
        a.status,
        a.review_reason,a.reviewed_at,a.submitted_at,a.activation_pending,
        u.email,u.email_verified,p.name AS property_name,p.sample,r.id AS room_id,r.label AS room_label,
        COALESCE(stay_reservation.status,h.status) AS reservation_status,c.expires_at AS code_expires_at,c.failed_attempts,
        t.id AS tenancy_id,t.status AS tenancy_status,t.started_at AS tenancy_started_at,t.ended_at AS tenancy_ended_at,
        t.end_kind AS tenancy_end_kind,
        t.offer_id AS tenancy_offer_id
        FROM registration_applications a JOIN accounts u ON u.id=a.account_id
        JOIN properties p ON p.id=a.property_id LEFT JOIN invitations i ON i.id=a.invitation_id
        LEFT JOIN reservations h ON h.id=i.reservation_id
        LEFT JOIN tenancies t ON t.id=(
          SELECT stay.id FROM tenancies stay WHERE stay.application_id=a.id
          ORDER BY CASE WHEN stay.status='ACTIVE' THEN 0 ELSE 1 END,stay.started_at DESC,stay.id LIMIT 1
        )
        LEFT JOIN reservations stay_reservation ON stay_reservation.id=t.reservation_id
        LEFT JOIN rooms r ON r.id=COALESCE(t.room_id,h.room_id)
        LEFT JOIN tenancy_activation_codes c ON c.application_id=a.id
        """;

    private final JdbcTemplate db;

    public OnboardingRepository(JdbcTemplate db) {
        this.db = db;
    }

    public Integer countOwnedProperties(UUID property, UUID actor) {
        return db.queryForObject("SELECT count(*) FROM properties WHERE id=? AND owner_id=?", Integer.class, property, actor);
    }

    public int insertAudit(UUID id, UUID entityId, String event, UUID actorId, OffsetDateTime occurredAt, String reason) {
        return db.update("INSERT INTO registration_audit(id,entity_id,event,actor_id,occurred_at,reason) VALUES(?,?,?,?,?,?)", id, entityId, event, actorId, occurredAt, reason);
    }

    public List<Map<String,Object>> listPublicProperties() {
        return rows("SELECT id,name FROM properties WHERE sample=FALSE ORDER BY name");
    }

    public List<Map<String,Object>> listOwnerProperties(UUID ownerId) {
        return rows("SELECT id,name,sample,billing_due_day,billing_grace_days FROM properties WHERE owner_id=? ORDER BY name", ownerId);
    }

    public int insertProperty(UUID id, UUID ownerId, String name) {
        return db.update("INSERT INTO properties(id,owner_id,name,sample) VALUES(?,?,?,FALSE)", id, ownerId, name);
    }

    public int insertRoom(UUID id, UUID propertyId, String label, int capacity, String roomType) {
        return db.update("INSERT INTO rooms(id,property_id,label,capacity,room_type) VALUES(?,?,?,?,?)", id, propertyId, label, capacity, roomType);
    }

    public Integer countPublicProperties(UUID property) {
        return db.queryForObject("SELECT count(*) FROM properties WHERE id=? AND sample=FALSE", Integer.class, property);
    }

    public Integer countAccountsByEmail(String normalized) {
        return db.queryForObject("SELECT count(*) FROM accounts WHERE email=?", Integer.class, normalized);
    }

    public int insertApplicant(
        UUID id, String email, String passwordHash, String fullName, String contact, OffsetDateTime createdAt
    ) {
        return db.update("INSERT INTO accounts(id,email,password_hash,full_name,contact,role,email_verified,created_at) VALUES(?,?,?,?,?,'APPLICANT',FALSE,?)", id, email, passwordHash, fullName, contact, createdAt);
    }

    public Map<String,Object> lockEmailVerification(UUID account) {
        return one("SELECT email_verified FROM accounts WHERE id=? FOR UPDATE", account);
    }

    public Integer countOpenApplications(UUID account, UUID property) {
        return db.queryForObject("""
            SELECT count(*) FROM registration_applications a WHERE a.account_id=? AND a.property_id=?
            AND (a.status NOT IN ('REJECTED','CANCELLED','APPROVED') OR EXISTS
              (SELECT 1 FROM tenancies t WHERE t.application_id=a.id AND t.status='ACTIVE'))
            """, Integer.class, account, property);
    }

    public int insertApplication(
        UUID id, UUID accountId, UUID propertyId, String fullName, String contact, String status,
        OffsetDateTime submittedAt
    ) {
        return db.update("INSERT INTO registration_applications(id,account_id,property_id,full_name,contact,status,submitted_at) VALUES(?,?,?,?,?,?,?)", id, accountId, propertyId, fullName, contact, status, submittedAt);
    }

    public List<Map<String,Object>> listAccountApplications(UUID accountId) {
        return rows(VIEW+" WHERE a.account_id=? ORDER BY a.submitted_at DESC", accountId);
    }

    public List<Map<String,Object>> listOwnerApplications(UUID ownerId) {
        return rows(VIEW+" WHERE p.owner_id=? ORDER BY a.submitted_at DESC", ownerId);
    }

    public Map<String,Object> findApplicationPointer(UUID app) {
        return one("""
            SELECT a.property_id,a.invitation_id,h.room_id FROM registration_applications a
            LEFT JOIN invitations i ON i.id=a.invitation_id LEFT JOIN reservations h ON h.id=i.reservation_id WHERE a.id=?
            """, app);
    }

    public Map<String,Object> lockRoomId(UUID roomId) {
        return one("SELECT id FROM rooms WHERE id=? FOR UPDATE", roomId);
    }

    public Map<String,Object> lockApplication(UUID app) {
        return one("SELECT * FROM registration_applications WHERE id=? FOR UPDATE", app);
    }

    public Map<String,Object> lockRoom(UUID room) {
        return one("SELECT * FROM rooms WHERE id=? FOR UPDATE", room);
    }

    public Map<String,Object> findEmailVerification(UUID accountId) {
        return one("SELECT email_verified FROM accounts WHERE id=?", accountId);
    }

    public Integer countHeldReservations(UUID room) {
        return db.queryForObject("SELECT count(*) FROM reservations WHERE room_id=? AND status='HELD'", Integer.class, room);
    }

    public Integer countActiveStays(UUID room) {
        return db.queryForObject("SELECT count(*) FROM tenancies WHERE room_id=? AND status='ACTIVE'", Integer.class, room);
    }

    public Map<String,Object> findAccountEmail(UUID accountId) {
        return one("SELECT email FROM accounts WHERE id=?", accountId);
    }

    public int insertHeldReservation(UUID id, UUID roomId, UUID createdBy, OffsetDateTime createdAt) {
        return db.update("INSERT INTO reservations(id,room_id,status,created_by,created_at) VALUES(?,?,'HELD',?,?)", id, roomId, createdBy, createdAt);
    }

    public int insertInternalInvitation(
        UUID id, UUID reservationId, Object email, String tokenHash, OffsetDateTime tokenExpiresAt,
        UUID createdBy, OffsetDateTime createdAt, UUID updatedBy, OffsetDateTime updatedAt
    ) {
        return db.update("INSERT INTO invitations(id,reservation_id,email,token_hash,token_expires_at,status,created_by,created_at,updated_by,updated_at) VALUES(?,?,?,?,?,'CLAIMED',?,?,?,?)", id, reservationId, email, tokenHash, tokenExpiresAt, createdBy, createdAt, updatedBy, updatedAt);
    }

    public int attachInvitation(UUID invitation, UUID app) {
        return db.update("UPDATE registration_applications SET invitation_id=? WHERE id=?", invitation, app);
    }

    public Map<String,Object> findReservationStatus(UUID invitation) {
        return one("SELECT h.status FROM reservations h JOIN invitations i ON i.reservation_id=h.id WHERE i.id=?", invitation);
    }

    public Map<String,Object> findReservationByInvitation(UUID invitation) {
        return one("SELECT h.* FROM reservations h JOIN invitations i ON i.reservation_id=h.id WHERE i.id=?", invitation);
    }

    public int convertReservation(UUID actor, OffsetDateTime timestamp, String reason, UUID id) {
        return db.update("UPDATE reservations SET status='CONVERTED',updated_by=?,updated_at=?,reason=? WHERE id=?", actor, timestamp, reason, id);
    }

    public int insertTenancy(
        UUID id, UUID reservationId, UUID applicationId, UUID accountId, UUID roomId, OffsetDateTime startedAt,
        UUID approvedBy
    ) {
        return db.update("INSERT INTO tenancies(id,reservation_id,application_id,account_id,room_id,status,started_at,approved_by) VALUES(?,?,?,?,?,'ACTIVE',?,?)", id, reservationId, applicationId, accountId, roomId, startedAt, approvedBy);
    }

    public int approveApplication(UUID actor, OffsetDateTime timestamp, String reason, UUID app) {
        return db.update("UPDATE registration_applications SET status='APPROVED',activation_pending=FALSE,reviewed_by=?,reviewed_at=?,review_reason=? WHERE id=?", actor, timestamp, reason, app);
    }

    public int deleteActivationCode(UUID app) {
        return db.update("DELETE FROM tenancy_activation_codes WHERE application_id=?", app);
    }

    public Map<String,Object> findApplicationSummary(UUID app) {
        return one(VIEW+" WHERE a.id=?", app);
    }

    public Map<String,Object> findApplicantId(UUID app) {
        return one("SELECT account_id FROM registration_applications WHERE id=?", app);
    }

    public Map<String,Object> findApplicantStatus(UUID app) {
        return one("SELECT account_id,status FROM registration_applications WHERE id=?", app);
    }

    public int releaseReservation(UUID actor, OffsetDateTime timestamp, String reason, UUID id) {
        return db.update("UPDATE reservations SET status='RELEASED',updated_by=?,updated_at=?,reason=? WHERE id=?", actor, timestamp, reason, id);
    }

    public int cancelInvitation(UUID actor, OffsetDateTime timestamp, String reason, UUID invitationId) {
        return db.update("UPDATE invitations SET status='CANCELLED',updated_by=?,updated_at=?,reason=? WHERE id=?", actor, timestamp, reason, invitationId);
    }

    public int cancelApplication(UUID actor, OffsetDateTime timestamp, String reason, UUID app) {
        return db.update("UPDATE registration_applications SET status='CANCELLED',activation_pending=FALSE,reviewed_by=?,reviewed_at=?,review_reason=? WHERE id=?", actor, timestamp, reason, app);
    }

    public int updateReview(String status, UUID actor, OffsetDateTime timestamp, String reason, UUID app) {
        return db.update("UPDATE registration_applications SET status=?,activation_pending=FALSE,reviewed_by=?,reviewed_at=?,review_reason=? WHERE id=?", status, actor, timestamp, reason, app);
    }

    public Map<String,Object> findApplication(UUID app) {
        return one("SELECT * FROM registration_applications WHERE id=?", app);
    }

    public int submitCorrections(String trim, String trim2, OffsetDateTime timestamp, UUID app) {
        return db.update("UPDATE registration_applications SET full_name=?,contact=?,status='PENDING_APPROVAL',submitted_at=? WHERE id=?", trim, trim2, timestamp, app);
    }

    private List<Map<String,Object>> rows(String sql,Object... args) {
        var result=db.queryForList(sql,args);
        result.forEach(row -> row.replaceAll((key,value) -> value instanceof java.sql.Timestamp t ? t.toInstant().atOffset(ZoneOffset.UTC) : value));
        return result;
    }

    private Map<String,Object> one(String sql,Object... args) {
        return rows(sql,args).stream().findFirst().orElseThrow(() -> new FlowException(404,"NOT_FOUND","Record not found."));
    }
}
