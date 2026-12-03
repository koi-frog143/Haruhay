package com.haruhay.backend.Repository;

import java.time.OffsetDateTime;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

@Repository
public class DevelopmentSeedRepository {
    private final JdbcTemplate db;

    public DevelopmentSeedRepository(JdbcTemplate db) {
        this.db = db;
    }

    public Integer countAccountsByEmail(String email) {
        return db.queryForObject("SELECT count(*) FROM accounts WHERE email=?", Integer.class, email);
    }

    public int insertOwner(
        UUID id, String email, String passwordHash, String fullName, String contact, OffsetDateTime createdAt
    ) {
        return db.update("INSERT INTO accounts(id,email,password_hash,full_name,contact,role,email_verified,created_at) VALUES(?,?,?,?,?,'OWNER',TRUE,?)", id, email, passwordHash, fullName, contact, createdAt);
    }

    public int insertBootstrapAudit(UUID id, UUID entityId, UUID actorId, OffsetDateTime occurredAt, String reason) {
        return db.update("INSERT INTO registration_audit(id,entity_id,event,actor_id,occurred_at,reason) VALUES(?,?,'DEV_OWNER_BOOTSTRAPPED',?,?,?)", id, entityId, actorId, occurredAt, reason);
    }

    public int insertSampleProperty(UUID id, UUID ownerId, String name) {
        return db.update("INSERT INTO properties(id,owner_id,name,sample) VALUES(?,?,?,TRUE)", id, ownerId, name);
    }

    public int insertPrivateRoom(UUID id, UUID propertyId, String label) {
        return db.update("INSERT INTO rooms(id,property_id,label,capacity) VALUES(?,?,?,1)", id, propertyId, label);
    }

    public int insertSharedRoom(UUID id, UUID propertyId, String label) {
        return db.update("INSERT INTO rooms(id,property_id,label,capacity) VALUES(?,?,?,3)", id, propertyId, label);
    }

    public int insertSampleAudit(UUID id, UUID entityId, UUID actorId, OffsetDateTime occurredAt, String reason) {
        return db.update("INSERT INTO registration_audit(id,entity_id,event,actor_id,occurred_at,reason) VALUES(?,?,'DEV_SAMPLE_CREATED',?,?,?)", id, entityId, actorId, occurredAt, reason);
    }
}
