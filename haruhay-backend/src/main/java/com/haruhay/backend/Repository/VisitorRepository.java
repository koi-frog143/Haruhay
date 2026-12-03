package com.haruhay.backend.Repository;

import com.haruhay.backend.error.FlowException;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

@Repository
public class VisitorRepository {
    private static final String LIST="""
        SELECT q.id,q.visitor_id,q.tenancy_id,q.property_id,q.purpose,q.arrival,q.departure,q.status,
               q.created_at,q.reviewed_at,q.reviewed_by,q.reason,q.window_policy,q.planned_date,
               p.full_name,p.contact,a.full_name AS host_name,t.application_id AS host_application_id,t.status AS host_status,
               r.label AS room_label,v.id AS visit_id,v.status AS visit_status,v.checked_in,v.checked_out,v.voided,
               EXISTS(SELECT 1 FROM visitor_qr_credentials c
                      WHERE c.visit_id=v.id AND c.status='ACTIVE' AND c.share_hash IS NOT NULL) AS has_shareable_pass,
               EXISTS(SELECT 1 FROM visitor_qr_credentials c WHERE c.visit_id=v.id AND c.status='REVOKED') AS pass_revoked
        FROM visitor_requests q JOIN visitor_profiles p ON p.id=q.visitor_id
        JOIN tenancies t ON t.id=q.tenancy_id JOIN accounts a ON a.id=t.account_id
        JOIN rooms r ON r.id=t.room_id LEFT JOIN visitor_visits v ON v.request_id=q.id
        """;

    private final JdbcTemplate db;

    public VisitorRepository(JdbcTemplate db) {
        this.db = db;
    }

    public Map<String,Object> findAccount(String email) {
        return one("SELECT id FROM accounts WHERE email=?", email);
    }

    public boolean isEnabledGuard(UUID account) {
        return yes("SELECT count(*) FROM property_guard_assignments WHERE account_id=? AND enabled=TRUE", account);
    }

    public boolean ownsProperty(UUID property, UUID actor) {
        return yes("SELECT count(*) FROM properties WHERE id=? AND owner_id=?", property, actor);
    }

    public boolean hasGuardPermission(UUID actor, UUID property, boolean review) {
        return yes("SELECT count(*) FROM property_guard_assignments WHERE account_id=? AND property_id=? AND enabled=TRUE"+(review?" AND can_review=TRUE":""), actor, property);
    }

    public boolean hasActiveStay(Object tenancy) {
        return yes("SELECT count(*) FROM tenancies WHERE id=? AND status='ACTIVE'", tenancy);
    }

    public int insertAudit(
        UUID id, UUID propertyId, UUID visitId, UUID actorId, String event, OffsetDateTime occurredAt,
        String reason
    ) {
        return db.update("INSERT INTO visitor_audit(id,property_id,visit_id,actor_id,event,occurred_at,reason) VALUES(?,?,?,?,?,?,?)", id, propertyId, visitId, actorId, event, occurredAt, reason);
    }

    public List<Map<String,Object>> listStaffProperties(UUID ownerId, UUID guardId) {
        return rows("SELECT p.id,p.name,p.owner_id FROM properties p WHERE p.owner_id=? OR EXISTS(SELECT 1 FROM property_guard_assignments g WHERE g.property_id=p.id AND g.account_id=? AND g.enabled=TRUE) ORDER BY p.name", ownerId, guardId);
    }

    public boolean canReviewVisits(UUID a, Object id) {
        return yes("SELECT count(*) FROM property_guard_assignments WHERE account_id=? AND property_id=? AND enabled=TRUE AND can_review=TRUE", a, id);
    }

    private static final String HOSTS = """
        SELECT t.id,a.full_name,r.label,p.name AS property_name,p.id AS property_id,p.require_visitor_approval
        FROM tenancies t JOIN accounts a ON a.id=t.account_id
        JOIN rooms r ON r.id=t.room_id JOIN properties p ON p.id=r.property_id
        WHERE t.status='ACTIVE' AND
        """;

    public List<Map<String,Object>> listResidentHosts(UUID accountId) {
        return rows(HOSTS + " t.account_id=? ORDER BY a.full_name", accountId);
    }

    public List<Map<String,Object>> listPropertyHosts(UUID propertyId) {
        return rows(HOSTS + " p.id=? ORDER BY a.full_name", propertyId);
    }

    public List<Map<String,Object>> listGuards(UUID property) {
        return rows("SELECT a.id,a.email,a.full_name,g.can_review,g.enabled FROM property_guard_assignments g JOIN accounts a ON a.id=g.account_id WHERE g.property_id=?", property);
    }

    public List<UUID> findOwnerId(UUID property, String email) {
        return db.query("""
            SELECT a.id FROM properties p JOIN accounts a ON a.id=p.owner_id WHERE p.id=? AND a.email=? AND a.role='OWNER'
            """, (row,index)->row.getObject(1,UUID.class), property, email);
    }

    public Map<String,Object> findVisitorPolicy(UUID property) {
        return one("SELECT require_visitor_approval FROM properties WHERE id=?", property);
    }

    public int updateVisitorPolicy(boolean requireApproval, UUID property) {
        return db.update("UPDATE properties SET require_visitor_approval=? WHERE id=?", requireApproval, property);
    }

    public boolean hasAccountEmail(String address) {
        return yes("SELECT count(*) FROM accounts WHERE email=?", address);
    }

    public int insertGuardAccount(
        UUID id, String email, String passwordHash, String fullName, String contact, OffsetDateTime createdAt
    ) {
        return db.update("INSERT INTO accounts(id,email,password_hash,full_name,contact,role,email_verified,created_at) VALUES(?,?,?,?,?,'APPLICANT',TRUE,?)", id, email, passwordHash, fullName, contact, createdAt);
    }

    public int insertGuardAssignment(
        UUID accountId, UUID propertyId, boolean canReview, UUID createdBy, OffsetDateTime createdAt
    ) {
        return db.update("INSERT INTO property_guard_assignments(account_id,property_id,can_review,enabled,created_by,created_at) VALUES(?,?,?,TRUE,?,?)", accountId, propertyId, canReview, createdBy, createdAt);
    }

    public List<Map<String,Object>> lockGuardAssignment(UUID guard, UUID property) {
        return db.queryForList("""
            SELECT enabled,can_review FROM property_guard_assignments WHERE account_id=? AND property_id=? FOR UPDATE
            """, guard, property);
    }

    public int updateGuardAssignment(boolean enabled, boolean canReview, UUID guard, UUID property) {
        return db.update("UPDATE property_guard_assignments SET enabled=?,can_review=? WHERE account_id=? AND property_id=?", enabled, canReview, guard, property);
    }

    public String findAccountName(UUID guard) {
        return db.queryForObject("SELECT full_name FROM accounts WHERE id=?", String.class, guard);
    }

    public Map<String,Object> lockTenancyId(UUID tenancyId) {
        return one("SELECT id FROM tenancies WHERE id=? FOR UPDATE", tenancyId);
    }

    public Map<String,Object> findTenancyProperty(UUID tenancyId) {
        return one("SELECT t.*,r.property_id FROM tenancies t JOIN rooms r ON r.id=t.room_id WHERE t.id=?", tenancyId);
    }

    public List<Map<String,Object>> findRequestsByClientId(UUID tenancyId, UUID retryKey) {
        return rows("SELECT id FROM visitor_requests WHERE tenancy_id=? AND client_request_id=?", tenancyId, retryKey);
    }

    public int insertVisitorProfile(UUID id, String fullName, String contact) {
        return db.update("INSERT INTO visitor_profiles(id,full_name,contact) VALUES(?,?,?)", id, fullName, contact);
    }

    public int insertVisitorRequest(
        UUID id, UUID visitorId, UUID tenancyId, UUID propertyId, String purpose, OffsetDateTime arrival,
        OffsetDateTime departure, OffsetDateTime createdAt, String windowPolicy, LocalDate plannedDate,
        String guestEmail, UUID clientRequestId
    ) {
        return db.update("INSERT INTO visitor_requests(id,visitor_id,tenancy_id,property_id,purpose,arrival,departure,status,created_at,window_policy,planned_date,guest_email,client_request_id) VALUES(?,?,?,?,?,?,?,'PENDING',?,?,?,?,?)", id, visitorId, tenancyId, propertyId, purpose, arrival, departure, createdAt, windowPolicy, plannedDate, guestEmail, clientRequestId);
    }

    public List<Map<String,Object>> listPropertyRequests(UUID property) {
        return rows(LIST+"WHERE q.property_id=? ORDER BY q.created_at DESC", property);
    }

    public List<Map<String,Object>> listAccountRequests(UUID accountId, UUID ownerId) {
        return rows(LIST+"WHERE t.account_id=? OR EXISTS(SELECT 1 FROM properties owned WHERE owned.id=q.property_id AND owned.owner_id=?) ORDER BY q.created_at DESC", accountId, ownerId);
    }

    public Map<String,Object> findRequest(UUID request) {
        return one(LIST+"WHERE q.id=?", request);
    }

    public boolean ownsTenancy(Object tenancyId, UUID a) {
        return yes("SELECT COUNT(*) FROM tenancies WHERE id=? AND account_id=?", tenancyId, a);
    }

    public Map<String,Object> lockRequest(UUID request) {
        return one("SELECT * FROM visitor_requests WHERE id=? FOR UPDATE", request);
    }

    public Map<String,Object> findVisitId(UUID request) {
        return one("SELECT id FROM visitor_visits WHERE request_id=?", request);
    }

    public int updateReview(
        String status, UUID reviewerId, OffsetDateTime reviewedAt, String reason, OffsetDateTime arrival,
        OffsetDateTime departure, UUID request
    ) {
        return db.update("UPDATE visitor_requests SET status=?,reviewed_by=?,reviewed_at=?,reason=?,arrival=?,departure=? WHERE id=?", status, reviewerId, reviewedAt, reason, arrival, departure, request);
    }

    public int insertExpectedVisit(UUID id, UUID requestId) {
        return db.update("INSERT INTO visitor_visits(id,request_id,status) VALUES(?,?,'EXPECTED')", id, requestId);
    }

    public Map<String,Object> findVisitRequest(UUID visit) {
        return one("SELECT request_id FROM visitor_visits WHERE id=?", visit);
    }

    public Map<String,Object> lockVisitId(UUID visit) {
        return one("SELECT id FROM visitor_visits WHERE id=? FOR UPDATE", visit);
    }

    public Map<String,Object> findVisitDetails(UUID visit) {
        return one("SELECT v.*,q.property_id,q.tenancy_id,q.arrival,q.departure,q.status AS request_status,t.account_id FROM visitor_visits v JOIN visitor_requests q ON q.id=v.request_id JOIN tenancies t ON t.id=q.tenancy_id WHERE v.id=?", visit);
    }

    public Map<String,Object> findRequestRecipient(UUID request) {
        return one("""
            SELECT q.property_id,t.account_id FROM visitor_requests q JOIN tenancies t ON t.id=q.tenancy_id WHERE q.id=?
            """, request);
    }

    public int insertUpdate(UUID id, UUID requestId, UUID actorId, String status, OffsetDateTime createdAt) {
        return db.update("INSERT INTO visitor_updates(id,request_id,actor_id,status,created_at) VALUES(?,?,?,?,?)", id, requestId, actorId, status, createdAt);
    }

    public int updateGuestLink(UUID link, String tokenHash, Object id) {
        return db.update("UPDATE visitor_requests SET guest_link_id=?,guest_link_hash=? WHERE id=?", link, tokenHash, id);
    }

    public Map<String,Object> findTenancyHost(Object tenancyId) {
        return one("SELECT account_id,status FROM tenancies WHERE id=?", tenancyId);
    }

    public int insertCredential(
        UUID id, UUID visitId, String tokenHash, String shareHash, OffsetDateTime issuedAt,
        OffsetDateTime expiresAt
    ) {
        return db.update("INSERT INTO visitor_qr_credentials(id,visit_id,token_hash,share_hash,status,issued_at,expires_at) VALUES(?,?,?,?,'ACTIVE',?,?)", id, visitId, tokenHash, shareHash, issuedAt, expiresAt);
    }

    public List<Map<String,Object>> findActiveCredentials(UUID visit) {
        return rows("SELECT id,token_hash,share_hash FROM visitor_qr_credentials WHERE visit_id=? AND status='ACTIVE'", visit);
    }

    public Map<String,Object> findPropertyName(Object propertyId) {
        return one("SELECT name FROM properties WHERE id=?", propertyId);
    }

    public boolean hasVisitCredentials(UUID visit) {
        return yes("SELECT count(*) FROM visitor_qr_credentials WHERE visit_id=?", visit);
    }

    public int replaceCredentials(UUID visit) {
        return db.update("UPDATE visitor_qr_credentials SET status='REPLACED' WHERE visit_id=? AND status IN ('ACTIVE','REVOKED')", visit);
    }

    public List<Map<String,Object>> findRequestByGuestLink(String hash) {
        return rows("""
            SELECT q.id,q.guest_link_id,p.name FROM visitor_requests q JOIN properties p ON p.id=q.property_id WHERE q.guest_link_hash=?
            """, hash);
    }

    public List<Map<String,Object>> findGuestPass(String hash) {
        return rows("""
            SELECT c.id,c.token_hash,c.status,q.arrival,c.expires_at,v.status AS visit_status,v.voided,p.name,
                   t.status AS tenancy_status
            FROM visitor_qr_credentials c JOIN visitor_visits v ON v.id=c.visit_id
            JOIN visitor_requests q ON q.id=v.request_id JOIN properties p ON p.id=q.property_id
            JOIN tenancies t ON t.id=q.tenancy_id WHERE c.share_hash=?
            """, hash);
    }

    public Map<String,Object> findGuestStatus(UUID request, String hash) {
        return one("""
            SELECT state.*, c.id AS credential_id,c.token_hash AS credential_hash
            FROM (
            """+LIST+"""
            WHERE q.id=? AND q.guest_link_hash=?
        ) state LEFT JOIN visitor_qr_credentials c ON c.visit_id=state.visit_id AND c.status='ACTIVE'
        """, request, hash);
    }

    public Map<String,Object> findGuestRequest(String guestLinkHash, String shareHash) {
        return one("""
            SELECT id FROM visitor_requests WHERE guest_link_hash=?
            UNION ALL
            SELECT q.id FROM visitor_requests q JOIN visitor_visits v ON v.request_id=q.id
            JOIN visitor_qr_credentials c ON c.visit_id=v.id WHERE c.share_hash=?
            """, guestLinkHash, shareHash);
    }

    public int revokeCredential(Object visit) {
        return db.update("UPDATE visitor_qr_credentials SET status='REVOKED' WHERE visit_id=? AND status='ACTIVE'", visit);
    }

    public Map<String,Object> findTenancyAccount(Object tenancyId) {
        return one("SELECT account_id FROM tenancies WHERE id=?", tenancyId);
    }

    public List<Map<String,Object>> lockRequestVisits(UUID request) {
        return rows("SELECT id,status FROM visitor_visits WHERE request_id=? FOR UPDATE", request);
    }

    public int cancelRequest(UUID request) {
        return db.update("UPDATE visitor_requests SET status='CANCELLED' WHERE id=?", request);
    }

    public int cancelVisit(Object id) {
        return db.update("UPDATE visitor_visits SET status='CANCELLED' WHERE id=?", id);
    }

    public List<Map<String,Object>> findCredentialsByToken(String tokenHash) {
        return rows("SELECT * FROM visitor_qr_credentials WHERE token_hash=?", tokenHash);
    }

    public boolean hasRevokedCredentials(Object id) {
        return yes("SELECT count(*) FROM visitor_qr_credentials WHERE visit_id=? AND status='REVOKED'", id);
    }

    public boolean hasActiveCredentials(Object id) {
        return yes("SELECT count(*) FROM visitor_qr_credentials WHERE visit_id=? AND status='ACTIVE'", id);
    }

    public List<Map<String,Object>> findVisitByToken(String tokenHash) {
        return rows("SELECT visit_id FROM visitor_qr_credentials WHERE token_hash=?", tokenHash);
    }

    public Map<String,Object> findRecordByVisit(UUID visit) {
        return one(LIST+"WHERE v.id=?", visit);
    }

    public int insertMovement(
        UUID id, UUID visitId, String movement, UUID actorId, OffsetDateTime occurredAt, String method,
        String idType, String idLastFour, String reason
    ) {
        return db.update("INSERT INTO visitor_movements(id,visit_id,movement,actor_id,occurred_at,method,id_type,id_last_four,reason) VALUES(?,?,?,?,?,?,?,?,?)", id, visitId, movement, actorId, occurredAt, method, idType, idLastFour, reason);
    }

    public int updateVisitMovement(String status, OffsetDateTime occurredAt, UUID visitId, boolean entry) {
        return db.update("UPDATE visitor_visits SET status=?,"+(entry?"checked_in":"checked_out")+"=? WHERE id=?", status, occurredAt, visitId);
    }

    public int completeCredential(UUID visit) {
        return db.update("UPDATE visitor_qr_credentials SET status='COMPLETE' WHERE visit_id=? AND status='ACTIVE'", visit);
    }

    public int voidVisit(UUID visit) {
        return db.update("UPDATE visitor_visits SET voided=TRUE,status=CASE WHEN status='EXPECTED' THEN 'CANCELLED' ELSE status END WHERE id=?", visit);
    }

    public boolean belongsToProperty(UUID visit, UUID property) {
        return yes("SELECT count(*) FROM visitor_visits v JOIN visitor_requests q ON q.id=v.request_id WHERE v.id=? AND q.property_id=?", visit, property);
    }

    public List<Map<String,Object>> listVisitHistory(UUID visit) {
        return rows("SELECT h.event,h.occurred_at,h.reason,a.full_name AS actor FROM visitor_audit h JOIN accounts a ON a.id=h.actor_id WHERE h.visit_id=? ORDER BY h.occurred_at", visit);
    }

    public List<Map<String,Object>> listPropertyHistory(UUID property) {
        return rows("SELECT h.event,h.occurred_at,h.reason,a.full_name AS actor FROM visitor_audit h JOIN accounts a ON a.id=h.actor_id WHERE h.property_id=? ORDER BY h.occurred_at DESC LIMIT 250", property);
    }

    private List<Map<String,Object>> rows(String sql,Object... args) {
        var result=db.queryForList(sql,args);
        result.forEach(r->r.replaceAll((k,v)->v instanceof java.sql.Timestamp t?t.toInstant().atOffset(ZoneOffset.UTC):v instanceof java.sql.Date d?d.toLocalDate():v)); return result;
    }

    private Map<String,Object> one(String sql,Object... args) { return rows(sql,args).stream().findFirst().orElseThrow(()->new FlowException(404,"VISITOR_FLOW","Record not found.")); }

    private boolean yes(String sql,Object... args) { return db.queryForObject(sql,Integer.class,args)>0; }
}
