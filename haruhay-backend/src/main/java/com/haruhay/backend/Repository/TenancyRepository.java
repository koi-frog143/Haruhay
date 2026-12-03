package com.haruhay.backend.Repository;

import com.haruhay.backend.error.FlowException;
import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

@Repository
public class TenancyRepository {
    private static final String STAY = """
        SELECT t.*,r.label AS room_label,p.id AS property_id,p.name AS property_name,
          p.owner_id,u.full_name
        FROM tenancies t JOIN rooms r ON r.id=t.room_id JOIN properties p ON p.id=r.property_id
        JOIN accounts u ON u.id=t.account_id WHERE t.id=?
        """;

    private static final String TRANSFER = """
        SELECT x.*,o.room_id AS destination_room_id,o.room_version,r.label AS destination_room_label,old_room.label AS source_room_label
        FROM room_transfers x JOIN application_offers o ON o.id=x.offer_id
        JOIN rooms r ON r.id=o.room_id
        JOIN tenancies old_stay ON old_stay.id=x.source_tenancy_id JOIN rooms old_room ON old_room.id=old_stay.room_id
        """;

    private final JdbcTemplate db;

    public TenancyRepository(JdbcTemplate db) {
        this.db = db;
    }

    public int countUnpaidBills(UUID application) {
        return count("SELECT COUNT(*) FROM billing_balances WHERE application_id=? AND balance>0", application);
    }

    public BigDecimal sumOutstandingBalance(UUID application) {
        return db.queryForObject("SELECT COALESCE(SUM(balance),0) FROM billing_balances WHERE application_id=?", BigDecimal.class, application);
    }

    public int countUnclaimedPackages(UUID application) {
        return count("SELECT COUNT(*) FROM holding_items WHERE application_id=? AND status='READY'", application);
    }

    public int countOpenRepairs(UUID application) {
        return count("""
            SELECT COUNT(*) FROM maintenance_tickets m JOIN tenancies t ON t.id=m.tenancy_id
            WHERE t.application_id=? AND m.status NOT IN ('CLOSED','CANCELLED')
            """, application);
    }

    public int countPendingVisits(UUID tenancy) {
        return count("SELECT COUNT(*) FROM visitor_requests WHERE tenancy_id=? AND status='PENDING'", tenancy);
    }

    public Integer countReadyPasses(UUID tenancy, OffsetDateTime timestamp) {
        return db.queryForObject("""
            SELECT COUNT(*) FROM visitor_requests q JOIN visitor_visits v ON v.request_id=q.id
            WHERE q.tenancy_id=? AND v.status='EXPECTED' AND v.voided=FALSE AND q.departure>?
            """, Integer.class, tenancy, timestamp);
    }

    public int countGuestsInside(UUID application) {
        return count("""
            SELECT COUNT(*) FROM visitor_requests q JOIN visitor_visits v ON v.request_id=q.id
            JOIN tenancies t ON t.id=q.tenancy_id
            WHERE t.application_id=? AND v.status='CHECKED_IN' AND v.voided=FALSE
            """, application);
    }

    public List<Map<String,Object>> listOwnerTransfers(UUID applicationId) {
        return db.queryForList(TRANSFER+" WHERE old_stay.application_id=? ORDER BY o.created_at DESC", applicationId);
    }

    public List<Map<String,Object>> listResidentTransfers(String email) {
        return db.queryForList(TRANSFER+"""
            JOIN tenancies t ON t.id=x.source_tenancy_id JOIN accounts a ON a.id=t.account_id
            JOIN rooms source ON source.id=t.room_id JOIN properties p ON p.id=source.property_id
            WHERE a.email=? AND t.status='ACTIVE' AND x.status IN ('PROPOSED','ACCEPTED')
            ORDER BY o.created_at DESC
            """, email);
    }

    public int insertTransfer(UUID id, UUID sourceTenancyId, UUID offerId) {
        return db.update("INSERT INTO room_transfers(id,source_tenancy_id,offer_id,status) VALUES(?,?,?,'PROPOSED')", id, sourceTenancyId, offerId);
    }

    public Map<String,Object> findVerifiedAccount(String email) {
        return one("SELECT id FROM accounts WHERE email=? AND email_verified=TRUE", email);
    }

    public Map<String,Object> findStay(UUID source) {
        return one(STAY, source);
    }

    public int acceptOffer(UUID resident, OffsetDateTime accepted, UUID offerId) {
        return db.update("UPDATE application_offers SET accepted_by=?,accepted_at=? WHERE id=?", resident, accepted, offerId);
    }

    public int acceptTransfer(UUID transfer) {
        return db.update("UPDATE room_transfers SET status='ACCEPTED' WHERE id=?", transfer);
    }

    public int insertTransferReservation(
        UUID id, UUID roomId, UUID createdBy, OffsetDateTime createdAt, UUID updatedBy, OffsetDateTime updatedAt
    ) {
        return db.update("""
            INSERT INTO reservations(id,room_id,status,created_by,created_at,updated_by,updated_at,reason)
            VALUES(?,?,'CONVERTED',?,?,?,?,'Room transfer')
            """, id, roomId, createdBy, createdAt, updatedBy, updatedAt);
    }

    public int insertDestinationTenancy(
        UUID id, UUID reservationId, UUID applicationId, UUID accountId, UUID roomId, OffsetDateTime startedAt,
        UUID approvedBy, UUID offerId
    ) {
        return db.update("""
            INSERT INTO tenancies(id,reservation_id,application_id,account_id,room_id,status,started_at,approved_by,offer_id)
            VALUES(?,?,?,?,?,'ACTIVE',?,?,?)
            """, id, reservationId, applicationId, accountId, roomId, startedAt, approvedBy, offerId);
    }

    public int completeTransfer(UUID next, OffsetDateTime effective, UUID owner, UUID transfer) {
        return db.update("""
            UPDATE room_transfers SET status='COMPLETED',destination_tenancy_id=?,completed_at=?,completed_by=? WHERE id=?
            """, next, effective, owner, transfer);
    }

    public int endStay(OffsetDateTime effective, UUID owner, String kind, String reason, UUID id) {
        return db.update("""
            UPDATE tenancies SET status='ENDED',ended_at=?,ended_by=?,end_kind=?,end_reason=? WHERE id=?
            """, effective, owner, kind, reason, id);
    }

    public int releaseReservation(OffsetDateTime effective, UUID owner, String reason, UUID reservationId) {
        return db.update("""
            UPDATE reservations SET status='RELEASED',updated_at=?,updated_by=?,reason=? WHERE id=?
            """, effective, owner, reason, reservationId);
    }

    public List<UUID> findOpenTransferIds(UUID tenancy) {
        return db.queryForList("""
            SELECT id FROM room_transfers WHERE source_tenancy_id=? AND status IN ('PROPOSED','ACCEPTED')
            """, UUID.class, tenancy);
    }

    public int cancelTransfer(UUID id) {
        return db.update("UPDATE room_transfers SET status='CANCELLED' WHERE id=?", id);
    }

    public Map<String,Object> findOwnerStay(UUID tenancy, String email) {
        return one(STAY+" AND p.owner_id=(SELECT id FROM accounts WHERE email=? AND role='OWNER')", tenancy, email);
    }

    public Map<String,Object> lockRoom(UUID room) {
        return one("SELECT * FROM rooms WHERE id=? FOR UPDATE", room);
    }

    public Map<String,Object> lockStay(UUID stay) {
        return one("SELECT * FROM tenancies WHERE id=? FOR UPDATE", stay);
    }

    public Map<String,Object> findTransfer(UUID transfer) {
        return one(TRANSFER+" WHERE x.id=?", transfer);
    }

    public int countActiveStays(UUID id) {
        return count("SELECT COUNT(*) FROM tenancies WHERE room_id=? AND status='ACTIVE'", id);
    }

    public int countHeldReservations(UUID id) {
        return count("SELECT COUNT(*) FROM reservations WHERE room_id=? AND status='HELD'", id);
    }

    public int insertAudit(UUID id, UUID entityId, String event, UUID actorId, OffsetDateTime occurredAt, String reason) {
        return db.update("""
            INSERT INTO registration_audit(id,entity_id,event,actor_id,occurred_at,reason) VALUES(?,?,?,?,?,?)
            """, id, entityId, event, actorId, occurredAt, reason);
    }

    private Map<String,Object> one(String sql,Object... args) {
        return db.queryForList(sql,args).stream().findFirst().orElseThrow(() -> new FlowException(404,"NOT_FOUND","Tenancy or transfer not found."));
    }

    private int count(String sql,UUID id) {
        return db.queryForObject(sql,Integer.class,id);
    }
}
