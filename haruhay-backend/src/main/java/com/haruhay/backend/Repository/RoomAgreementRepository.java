package com.haruhay.backend.Repository;

import com.haruhay.backend.error.FlowException;
import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.stereotype.Repository;

@Repository
public class RoomAgreementRepository {
    private static final String ROOMS="""
        SELECT r.*,p.name AS property_name,p.sample,
        (SELECT count(*) FROM reservations h WHERE h.room_id=r.id AND h.status='HELD') AS held,
        (SELECT count(*) FROM tenancies t WHERE t.room_id=r.id AND t.status='ACTIVE') AS active
        FROM rooms r JOIN properties p ON p.id=r.property_id
        """;

    private final JdbcTemplate db;

    public RoomAgreementRepository(JdbcTemplate db) {
        this.db = db;
    }

    public Integer countOwnedProperties(UUID property, String email) {
        return db.queryForObject("SELECT count(*) FROM properties p JOIN accounts a ON a.id=p.owner_id WHERE p.id=? AND a.email=? AND a.role='OWNER'", Integer.class, property, email);
    }

    public int insertAudit(UUID id, UUID entityId, String event, UUID actorId, OffsetDateTime occurredAt, String reason) {
        return db.update("INSERT INTO registration_audit(id,entity_id,event,actor_id,occurred_at,reason) VALUES(?,?,?,?,?,?)", id, entityId, event, actorId, occurredAt, reason);
    }

    public List<Map<String,Object>> listRoomCharges(Object id) {
        return db.queryForList("SELECT name,basis,amount,notes FROM room_charges WHERE room_id=? ORDER BY position", id);
    }

    public <T> List<T> findOwnerOccupancy(RowMapper<T> mapper, UUID property, UUID ownerId) {
        return db.query(ROOMS+" WHERE p.id=? AND p.owner_id=? ORDER BY r.label,r.id", mapper, property, ownerId);
    }

    public List<Map<String,Object>> listOwnerRooms(UUID ownerId) {
        return db.queryForList(ROOMS+" WHERE p.owner_id=? ORDER BY p.name,r.label", ownerId);
    }

    public List<Map<String,Object>> listPublicRooms(UUID property) {
        return db.queryForList(ROOMS+" WHERE p.id=? AND p.sample=FALSE AND r.published=TRUE ORDER BY r.label", property);
    }

    public Map<String,Object> findPublicRoom(UUID room) {
        return one(ROOMS+" WHERE r.id=? AND p.sample=FALSE AND r.published=TRUE", room);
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

    public int updateListing(
        String label, int capacity, String roomType, String description, boolean published,
        boolean acceptingApplications, String pricingBasis, BigDecimal monthlyRent,
        BigDecimal applicantMonthlyQuote, BigDecimal securityDeposit, Integer advanceMonths, String inclusions,
        String houseRules, UUID room
    ) {
        return db.update("""
            UPDATE rooms SET label=?,capacity=?,room_type=?,description=?,published=?,accepting_applications=?,pricing_basis=?,monthly_rent=?,
            applicant_monthly_quote=?,security_deposit=?,advance_months=?,inclusions=?,house_rules=?,terms_version=terms_version+1 WHERE id=?
            """, label, capacity, roomType, description, published, acceptingApplications, pricingBasis, monthlyRent, applicantMonthlyQuote, securityDeposit, advanceMonths, inclusions, houseRules, room);
    }

    public int deleteRoomCharges(UUID room) {
        return db.update("DELETE FROM room_charges WHERE room_id=?", room);
    }

    public int insertRoomCharge(
        UUID id, UUID roomId, String name, String basis, BigDecimal amount, String notes, int position
    ) {
        return db.update("INSERT INTO room_charges(id,room_id,name,basis,amount,notes,position) VALUES(?,?,?,?,?,?,?)", id, roomId, name, basis, amount, notes, position);
    }

    public Map<String,Object> findRoomDetails(UUID room) {
        return one(ROOMS+" WHERE r.id=?", room);
    }

    public Map<String,Object> findApplicantId(UUID app) {
        return one("SELECT account_id FROM registration_applications WHERE id=?", app);
    }

    public List<Map<String,Object>> listApplicationOffers(UUID app) {
        return db.queryForList("""
            SELECT o.* FROM application_offers o WHERE o.application_id=? AND NOT EXISTS
            (SELECT 1 FROM room_transfers x WHERE x.offer_id=o.id) ORDER BY o.version DESC
            """, app);
    }

    public Map<String,Object> findOffer(UUID id) {
        return one("SELECT * FROM application_offers WHERE id=?", id);
    }

    public Integer findNextOfferVersion(UUID app) {
        return db.queryForObject("SELECT COALESCE(MAX(version),0)+1 FROM application_offers WHERE application_id=?", Integer.class, app);
    }

    public int selectPreferredRoom(Object id, UUID app) {
        return db.update("UPDATE registration_applications SET preferred_room_id=? WHERE id=?", id, app);
    }

    public int insertOffer(
        UUID id, UUID applicationId, int version, Object roomId, Object roomVersion, String snapshot,
        UUID createdBy, OffsetDateTime createdAt, String reason, Object acceptedBy, Object acceptedAt
    ) {
        return db.update("INSERT INTO application_offers(id,application_id,version,room_id,room_version,snapshot,created_by,created_at,reason,accepted_by,accepted_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)", id, applicationId, version, roomId, roomVersion, snapshot, createdBy, createdAt, reason, acceptedBy, acceptedAt);
    }

    public Map<String,Object> findApplicationProperty(UUID app) {
        return one("SELECT property_id FROM registration_applications WHERE id=?", app);
    }

    public Map<String,Object> lockRoomId(UUID room) {
        return one("SELECT id FROM rooms WHERE id=? FOR UPDATE", room);
    }

    public Map<String,Object> lockApplication(UUID app) {
        return one("SELECT * FROM registration_applications WHERE id=? FOR UPDATE", app);
    }

    public List<Map<String,Object>> findHeldRoomIds(Object invitationId) {
        return db.queryForList("SELECT h.room_id FROM reservations h JOIN invitations i ON i.reservation_id=h.id WHERE i.id=? AND h.status='HELD'", invitationId);
    }

    public Map<String,Object> findOfferRoom(UUID app, UUID offer) {
        return one("SELECT room_id FROM application_offers WHERE application_id=? AND id=?", app, offer);
    }

    public int acceptOffer(UUID accountId, OffsetDateTime timestamp, UUID offer) {
        return db.update("UPDATE application_offers SET accepted_by=?,accepted_at=? WHERE id=?", accountId, timestamp, offer);
    }

    public String findAccountEmail(Object accountId) {
        return db.queryForObject("SELECT email FROM accounts WHERE id=?", String.class, accountId);
    }

    public List<Map<String,Object>> listActiveAgreements(String email) {
        return db.queryForList("SELECT t.application_id,t.offer_id FROM tenancies t JOIN accounts u ON u.id=t.account_id WHERE u.email=? AND t.status='ACTIVE' ORDER BY t.started_at DESC", email);
    }

    private Map<String,Object> one(String sql,Object...args){return db.queryForList(sql,args).stream().findFirst().orElseThrow(()->new FlowException(404,"NOT_FOUND","Room or application not found."));}
}
