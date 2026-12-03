package com.haruhay.backend.Repository;

import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.stereotype.Repository;

@Repository
public class PropertySettingsAuditRepository {
    private final JdbcTemplate db;

    public PropertySettingsAuditRepository(JdbcTemplate db) {
        this.db = db;
    }

    public int insertAudit(UUID id, UUID entityId, String event, UUID actorId, OffsetDateTime occurredAt, String reason) {
        return db.update("INSERT INTO registration_audit(id,entity_id,event,actor_id,occurred_at,reason) VALUES(?,?,?,?,?,?)", id, entityId, event, actorId, occurredAt, reason);
    }

    public <T> List<T> listAuditHistory(RowMapper<T> mapper, UUID property, String eventPattern) {
        return db.query("""
            SELECT h.id,h.event,h.occurred_at,h.reason,COALESCE(a.full_name,'Property owner') AS actor
            FROM registration_audit h LEFT JOIN accounts a ON a.id=h.actor_id
            WHERE h.entity_id=? AND h.event LIKE ? ORDER BY h.occurred_at DESC,h.id LIMIT 100
            """, mapper, property, eventPattern);
    }
}
