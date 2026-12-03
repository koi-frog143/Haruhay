package com.haruhay.backend.Repository;

import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.stereotype.Repository;

@Repository
public class ResidentAccessRepository {
    private static final String CURRENT="""
        FROM resident_access_events e
        JOIN tenancies t ON t.id=e.tenancy_id
        JOIN accounts resident ON resident.id=t.account_id
        JOIN properties p ON p.id=e.property_id
        LEFT JOIN resident_access_corrections c ON c.event_id=e.id AND c.revision=(
            SELECT MAX(previous.revision) FROM resident_access_corrections previous WHERE previous.event_id=e.id
        )
        """;

    private static final String DIRECTION="COALESCE(c.direction,e.direction)";

    private static final String VOIDED="COALESCE(c.voided,FALSE)";

    private static final String COLUMNS="""
        e.id,p.name AS property_name,e.room_label,e.identity_confirmed,e.occurred_at,
        COALESCE(c.direction,e.direction) AS direction,COALESCE(c.entry_point,e.entry_point) AS entry_point
        """;

    private final JdbcTemplate db;

    public ResidentAccessRepository(JdbcTemplate db) {
        this.db = db;
    }

    public <T> List<T> findActiveResidents(RowMapper<T> mapper, UUID propertyId, String nameSearch, String roomSearch) {
        return db.query("""
            SELECT t.id,a.full_name,p.name,r.label FROM tenancies t JOIN accounts a ON a.id=t.account_id
            JOIN rooms r ON r.id=t.room_id JOIN properties p ON p.id=r.property_id
            WHERE p.id=? AND t.status='ACTIVE' AND
                (POSITION(? IN LOWER(a.full_name))>0 OR POSITION(? IN LOWER(r.label))>0)
            ORDER BY a.full_name,r.label,t.id LIMIT 25
            """, mapper, propertyId, nameSearch, roomSearch);
    }

    public <T> List<T> findMovementByRequest(RowMapper<T> mapper, UUID tenancyId, UUID requestId) {
        return db.query("""
            SELECT id,recorded_by,direction,entry_point FROM resident_access_events WHERE tenancy_id=? AND request_id=?
            """, mapper, tenancyId, requestId);
    }

    public List<String> findLastDirection(UUID tenancyId) {
        return db.queryForList("SELECT "+DIRECTION+" "+CURRENT+
        " WHERE e.tenancy_id=? AND NOT "+VOIDED+" ORDER BY e.event_order DESC LIMIT 1", String.class, tenancyId);
    }

    public int insertMovement(
        UUID id, UUID requestId, UUID tenancyId, UUID propertyId, String roomLabel, String direction,
        String entryPoint, UUID recordedBy, OffsetDateTime occurredAt
    ) {
        return db.update("""
            INSERT INTO resident_access_events(id,request_id,tenancy_id,property_id,room_label,direction,entry_point,
                identity_confirmed,recorded_by,occurred_at) VALUES(?,?,?,?,?,?,?,TRUE,?,?)
            """, id, requestId, tenancyId, propertyId, roomLabel, direction, entryPoint, recordedBy, occurredAt);
    }

    public <T> List<T> listResidentHistory(RowMapper<T> mapper, String email) {
        return db.query("SELECT "+COLUMNS+CURRENT+" WHERE resident.email=? AND t.status='ACTIVE' AND p.sample=FALSE AND NOT "+
        VOIDED+" ORDER BY e.occurred_at DESC,e.event_order DESC", mapper, email);
    }

    public <T> List<T> listOwnerHistory(UUID propertyId, String search, String direction,
            OffsetDateTime start, OffsetDateTime end, int limit, long offset, RowMapper<T> mapper) {
        var filter = new StringBuilder(" WHERE e.property_id=?");
        var arguments = new ArrayList<Object>();
        arguments.add(propertyId);
        if (search != null) {
            filter.append(" AND (POSITION(? IN LOWER(resident.full_name))>0 OR POSITION(? IN LOWER(e.room_label))>0)");
            arguments.add(search);
            arguments.add(search);
        }
        if (direction != null) {
            filter.append(" AND ").append(DIRECTION).append("=?");
            arguments.add(direction);
        }
        if (start != null) {
            filter.append(" AND e.occurred_at>=?");
            arguments.add(start);
        }
        if (end != null) {
            filter.append(" AND e.occurred_at<?");
            arguments.add(end);
        }
        arguments.add(limit);
        arguments.add(offset);
        return db.query("SELECT " + COLUMNS + ",resident.full_name AS resident_name,"
            + "COALESCE(c.revision,0) AS revision," + VOIDED + " AS voided " + CURRENT
            + filter + " ORDER BY e.occurred_at DESC,e.event_order DESC LIMIT ? OFFSET ?",
            mapper, arguments.toArray());
    }

    public <T> List<T> findOriginalMovement(RowMapper<T> mapper, UUID movementId, UUID propertyId) {
        return db.query("""
            SELECT e.*,p.name AS property_name,a.full_name AS actor_name FROM resident_access_events e
            JOIN properties p ON p.id=e.property_id JOIN accounts a ON a.id=e.recorded_by
            WHERE e.id=? AND e.property_id=?
            """, mapper, movementId, propertyId);
    }

    public <T> List<T> findCorrectionSource(RowMapper<T> mapper, UUID eventId, UUID property) {
        return db.query("SELECT tenancy_id,direction,entry_point FROM resident_access_events WHERE id=? AND property_id=?", mapper, eventId, property);
    }

    public int insertCorrection(
        UUID eventId, int revision, String direction, String entryPoint, boolean voided, String reason,
        UUID correctedBy, OffsetDateTime correctedAt
    ) {
        return db.update("""
            INSERT INTO resident_access_corrections(event_id,revision,direction,entry_point,voided,reason,corrected_by,corrected_at)
            VALUES(?,?,?,?,?,?,?,?)
            """, eventId, revision, direction, entryPoint, voided, reason, correctedBy, correctedAt);
    }

    public <T> List<T> listCorrections(RowMapper<T> mapper, UUID eventId) {
        return db.query("""
            SELECT c.*,a.full_name FROM resident_access_corrections c JOIN accounts a ON a.id=c.corrected_by
            WHERE c.event_id=? ORDER BY c.revision
            """, mapper, eventId);
    }

    public List<UUID> findAuthorizedStaff(UUID property, String email, boolean ownerOnly) {
        return db.query("""
            SELECT a.id FROM accounts a JOIN properties p ON p.id=? WHERE a.email=? AND p.sample=FALSE AND
                ((a.role='OWNER' AND p.owner_id=a.id) OR (?=FALSE AND EXISTS(
                    SELECT 1 FROM property_guard_assignments g WHERE g.account_id=a.id AND g.property_id=p.id AND g.enabled=TRUE
                )))
            """, (row,index)->row.getObject(1,UUID.class), property, email, ownerOnly);
    }

    public <T> List<T> lockStay(RowMapper<T> mapper, UUID tenancy, UUID property) {
        return db.query("""
            SELECT t.id,t.status,(SELECT r.label FROM rooms r WHERE r.id=t.room_id) AS room_label FROM tenancies t
            WHERE t.id=? AND EXISTS(SELECT 1 FROM rooms r WHERE r.id=t.room_id AND r.property_id=?) FOR UPDATE
            """, mapper, tenancy, property);
    }
}
