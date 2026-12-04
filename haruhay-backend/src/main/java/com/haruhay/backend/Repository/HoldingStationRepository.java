package com.haruhay.backend.Repository;

import java.sql.PreparedStatement;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.jdbc.support.GeneratedKeyHolder;
import org.springframework.jdbc.support.KeyHolder;
import org.springframework.stereotype.Repository;

@Repository
public class HoldingStationRepository {
    private static final String ITEM_QUERY = """
        SELECT i.id,i.application_id,i.property_id,i.category,i.description,i.sender,i.depositor,i.tracking,
               i.slot,i.pickup_pin,i.status,i.received_at,i.claimed_at,i.claimed_by,
               a.full_name AS resident_name,r.label AS room
        FROM holding_items i
        JOIN tenancies t ON t.id=i.tenancy_id
        JOIN accounts a ON a.id=t.account_id
        JOIN rooms r ON r.id=t.room_id
        """;

    private final JdbcTemplate db;

    public HoldingStationRepository(JdbcTemplate db) {
        this.db = db;
    }

    public long insertItem(UUID ownerId, UUID propertyId, UUID applicationId, UUID tenancyId,
            String category, String description, String sender, String depositor, String tracking,
            String slot, String pin, OffsetDateTime receivedAt) {
        KeyHolder key = new GeneratedKeyHolder();
        db.update(connection -> {
            PreparedStatement statement = connection.prepareStatement("""
                INSERT INTO holding_items(owner_id,property_id,application_id,tenancy_id,category,description,
                    sender,depositor,tracking,slot,pickup_pin,status,received_at,received_by)
                VALUES(?,?,?,?,?,?,?,?,?,?,?,'READY',?,?)
                """, new String[]{"id"});
            statement.setObject(1, ownerId);
            statement.setObject(2, propertyId);
            statement.setObject(3, applicationId);
            statement.setObject(4, tenancyId);
            statement.setString(5, category);
            statement.setString(6, description);
            statement.setString(7, sender);
            statement.setString(8, depositor);
            statement.setString(9, tracking);
            statement.setString(10, slot);
            statement.setString(11, pin);
            statement.setObject(12, receivedAt);
            statement.setObject(13, ownerId);
            return statement;
        }, key);
        Number generatedId = key.getKey();
        if (generatedId == null) throw new IllegalStateException("The database did not return a holding record ID.");
        return generatedId.longValue();
    }

    public <T> List<T> searchReadyItems(UUID ownerId, UUID applicationId, String tracking, RowMapper<T> mapper) {
        StringBuilder sql = new StringBuilder(ITEM_QUERY)
            .append("JOIN properties p ON p.id=r.property_id WHERE i.owner_id=? AND i.status='READY' ");
        ArrayList<Object> parameters = new ArrayList<>();
        parameters.add(ownerId);
        if (applicationId != null) {
            sql.append("AND i.application_id=? ");
            parameters.add(applicationId);
        }
        if (!tracking.isEmpty()) {
            sql.append("AND LOWER(i.tracking)=LOWER(?) ");
            parameters.add(tracking);
        }
        sql.append("ORDER BY i.received_at DESC,i.id DESC");
        return db.query(sql.toString(), mapper, parameters.toArray());
    }

    public Optional<Map<String, Object>> lockOwnedItem(long id, UUID ownerId) {
        return db.query("""
            SELECT i.id,i.owner_id,i.property_id,i.application_id,i.tenancy_id,i.category,
                   i.description,i.slot,i.status,i.pickup_pin
            FROM holding_items i WHERE i.id=? AND i.owner_id=? FOR UPDATE
            """, (rs, row) -> Map.<String, Object>of(
            "id", rs.getLong("id"), "owner_id", rs.getObject("owner_id", UUID.class),
            "property_id", rs.getObject("property_id", UUID.class),
            "application_id", rs.getObject("application_id", UUID.class),
            "tenancy_id", rs.getObject("tenancy_id", UUID.class),
            "category", rs.getString("category"), "description", rs.getString("description"),
            "slot", rs.getString("slot"), "status", rs.getString("status"), "pickup_pin", rs.getString("pickup_pin")
        ), id, ownerId).stream().findFirst();
    }

    public <T> List<T> listOwnerItems(RowMapper<T> mapper, UUID ownerId) {
        return db.query(ITEM_QUERY + """
            JOIN properties p ON p.id=r.property_id
            WHERE i.owner_id=? AND i.status<>'DELETED'
            ORDER BY i.received_at DESC,i.id DESC
            """, mapper, ownerId);
    }

    public <T> List<T> listResidentItems(RowMapper<T> mapper, String email) {
        return db.query(ITEM_QUERY + """
            WHERE t.account_id=(SELECT id FROM accounts WHERE email=?)
              AND i.status IN ('READY','CLAIMED')
              AND (t.status='ACTIVE' OR (t.end_kind='TRANSFER' AND EXISTS (
                SELECT 1 FROM tenancies current_stay WHERE current_stay.application_id=t.application_id AND current_stay.status='ACTIVE'
              )))
            ORDER BY i.received_at DESC,i.id DESC
            """, mapper, email);
    }

    public int updateItem(String newDescription, String newSlot, long id, UUID ownerId) {
        return db.update("UPDATE holding_items SET description=?,slot=? WHERE id=? AND owner_id=?", newDescription, newSlot, id, ownerId);
    }

    public int releaseItem(
        OffsetDateTime claimedAt, String claimedBy, String relationship, String idType, String idLastFour,
        long id, UUID ownerId
    ) {
        return db.update("""
            UPDATE holding_items SET status='CLAIMED',claimed_at=?,claimed_by=?,relationship=?,
                id_type=?,id_last_four=?,receipt_confirmed=TRUE
            WHERE id=? AND owner_id=? AND status='READY'
            """, claimedAt, claimedBy, relationship, idType, idLastFour, id, ownerId);
    }

    public int archiveItem(long id, UUID ownerId) {
        return db.update("UPDATE holding_items SET status='DELETED' WHERE id=? AND owner_id=?", id, ownerId);
    }

    public List<String> findResidentNames(UUID applicationId, UUID ownerId) {
        return db.query("""
            SELECT DISTINCT a.full_name FROM tenancies t JOIN accounts a ON a.id=t.account_id
            JOIN rooms r ON r.id=t.room_id JOIN properties p ON p.id=r.property_id
            WHERE t.application_id=? AND p.owner_id=?
            """, (rs,row)->rs.getString(1), applicationId, ownerId);
    }

    public int insertInquiry(
        UUID id, UUID ownerId, UUID actorId, String visitorName, String idType, String idLastFour,
        String lookingFor, String purpose, String result, OffsetDateTime occurredAt
    ) {
        return db.update("""
            INSERT INTO holding_inquiries(id,owner_id,actor_id,visitor_name,id_type,id_last_four,
                looking_for,purpose,result,occurred_at)
            VALUES(?,?,?,?,?,?,?,?,?,?)
            """, id, ownerId, actorId, visitorName, idType, idLastFour, lookingFor, purpose, result, occurredAt);
    }

    public <T> List<T> listInquiries(RowMapper<T> mapper, UUID ownerId) {
        return db.query("""
            SELECT id,occurred_at,visitor_name,id_type,id_last_four,looking_for,purpose,result
            FROM holding_inquiries WHERE owner_id=? ORDER BY occurred_at DESC,id DESC
            """, mapper, ownerId);
    }

    public <T> List<T> findOwnerItem(RowMapper<T> mapper, long id, UUID ownerId) {
        return db.query(ITEM_QUERY + """
            JOIN properties p ON p.id=r.property_id
            WHERE i.id=? AND i.owner_id=? AND i.status<>'DELETED'
            """, mapper, id, ownerId);
    }

    public <T> List<T> findActiveTenancy(RowMapper<T> mapper, UUID applicationId, UUID ownerId) {
        return db.query("""
            SELECT t.id AS tenancy_id,t.account_id,r.property_id,a.id AS application_id,u.full_name
            FROM registration_applications a
            JOIN tenancies t ON t.application_id=a.id AND t.status='ACTIVE'
            JOIN accounts u ON u.id=t.account_id
            JOIN rooms r ON r.id=t.room_id
            JOIN properties p ON p.id=r.property_id
            WHERE a.id=? AND p.owner_id=? AND a.status='APPROVED'
            """, mapper, applicationId, ownerId);
    }

    public boolean lockActiveTenancy(UUID tenancyId) {
        return !db.queryForList(
            "SELECT id FROM tenancies WHERE id=? AND status='ACTIVE' FOR UPDATE", UUID.class, tenancyId
        ).isEmpty();
    }

    public Integer countOccupiedSlots(UUID propertyId, String slot) {
        return db.queryForObject("SELECT count(*) FROM holding_items WHERE property_id=? AND slot=? AND status='READY'", Integer.class, propertyId, slot);
    }

    public Integer countOtherOccupiedSlots(UUID propertyId, String slot, Long exceptId) {
        return db.queryForObject("SELECT count(*) FROM holding_items WHERE property_id=? AND slot=? AND status='READY' AND id<>?", Integer.class, propertyId, slot, exceptId);
    }

    public UUID lockOwner(UUID ownerId) {
        return db.queryForObject("SELECT id FROM accounts WHERE id=? FOR UPDATE", UUID.class, ownerId);
    }

    public UUID findOwnerId(String email) {
        return db.queryForObject("SELECT id FROM accounts WHERE email=? AND role='OWNER'", UUID.class, email);
    }

    public int insertItemTransaction(
        long itemId, UUID actorId, String eventType, OffsetDateTime occurredAt, String details
    ) {
        return db.update("INSERT INTO holding_item_transactions(item_id,actor_id,event_type,occurred_at,details) VALUES(?,?,?,?,?)", itemId, actorId, eventType, occurredAt, details);
    }

    public <T> List<T> listItemTransactions(RowMapper<T> mapper, long id) {
        return db.query("""
            SELECT event_type,occurred_at,details FROM holding_item_transactions
            WHERE item_id=? ORDER BY id
            """, mapper, id);
    }
}
