package com.haruhay.backend.Repository;

import java.util.List;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

@Repository
public class VisitorUpdateRepository {
    private final JdbcTemplate db;

    public VisitorUpdateRepository(JdbcTemplate db) {
        this.db = db;
    }

    public List<UUID> requestsForTenancy(UUID tenancyId) {
        return db.queryForList("SELECT id FROM visitor_requests WHERE tenancy_id=?", UUID.class, tenancyId);
    }

    public Integer countHoldingRecipients(String email, long credentials, UUID owner, Long itemId) {
        return db.queryForObject("""
            SELECT COUNT(*) FROM accounts a WHERE a.email=? AND a.credential_version=? AND (
                (a.role='OWNER' AND a.id=?)
                OR (a.role='APPLICANT' AND EXISTS (
                    SELECT 1 FROM holding_items i JOIN tenancies t ON t.id=i.tenancy_id
                    WHERE i.id=? AND t.account_id=a.id AND (
                        t.status='ACTIVE' OR (t.end_kind='TRANSFER' AND EXISTS (
                            SELECT 1 FROM tenancies next WHERE next.application_id=t.application_id AND next.status='ACTIVE'
                        ))
                    )
                ))
            )
            """, Integer.class, email, credentials, owner, itemId);
    }

    public Integer countVisitRecipients(String email, long credentialVersion, UUID propertyId, UUID hostId) {
        return db.queryForObject("""
            SELECT COUNT(*) FROM accounts a WHERE a.email=? AND a.credential_version=? AND (
                EXISTS(SELECT 1 FROM properties p WHERE p.id=? AND p.owner_id=a.id)
                OR EXISTS(SELECT 1 FROM property_guard_assignments g WHERE g.property_id=? AND g.account_id=a.id AND g.enabled=TRUE)
                OR (a.id=? AND EXISTS(SELECT 1 FROM tenancies t WHERE t.account_id=a.id AND t.status='ACTIVE'))
            )
            """, Integer.class, email, credentialVersion, propertyId, propertyId, hostId);
    }
}
