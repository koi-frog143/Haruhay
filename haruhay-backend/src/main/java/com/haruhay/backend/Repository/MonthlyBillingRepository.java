package com.haruhay.backend.Repository;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.stereotype.Repository;

@Repository
public class MonthlyBillingRepository {
    private static final String RULES="""
        SELECT p.id,p.owner_id,p.billing_due_day,p.billing_grace_days,p.auto_billing_enabled,
            p.auto_billing_posting_day,p.auto_billing_first_period FROM properties p
        """;

    private final JdbcTemplate db;

    public MonthlyBillingRepository(JdbcTemplate db) {
        this.db = db;
    }

    public <T> List<T> findManualRules(RowMapper<T> mapper, String email, UUID application) {
        return db.query(RULES+"""
            WHERE p.owner_id=(SELECT id FROM accounts WHERE email=? AND role='OWNER')
              AND EXISTS(SELECT 1 FROM tenancies t JOIN rooms r ON r.id=t.room_id
                         WHERE t.application_id=? AND r.property_id=p.id)
            FOR UPDATE
            """, mapper, email, application);
    }

    public List<UUID> findDuePropertyIds(String period, int getDayOfMonth, String period2) {
        return db.queryForList("""
            SELECT p.id FROM properties p JOIN accounts a ON a.id=p.owner_id
            WHERE p.auto_billing_enabled=TRUE AND p.sample=FALSE AND a.role='OWNER'
                AND p.auto_billing_first_period<=? AND p.auto_billing_posting_day<=?
                AND NOT EXISTS(SELECT 1 FROM monthly_billing_runs r WHERE r.property_id=p.id AND r.period=?)
            ORDER BY p.id
            """, UUID.class, period, getDayOfMonth, period2);
    }

    public <T> List<T> lockBillingRules(RowMapper<T> mapper, UUID property) {
        return db.query(RULES+"""
            WHERE p.id=? AND p.sample=FALSE AND p.owner_id IN (SELECT id FROM accounts WHERE role='OWNER') FOR UPDATE
            """, mapper, property);
    }

    public List<UUID> findActiveApplicationIds(UUID property) {
        return db.queryForList("""
            SELECT t.application_id FROM tenancies t JOIN rooms r ON r.id=t.room_id
            WHERE r.property_id=? AND t.status='ACTIVE' ORDER BY t.application_id
            """, UUID.class, property);
    }

    public int insertRun(
        UUID id, UUID propertyId, String period, LocalDate scheduledFor, OffsetDateTime completedAt,
        int postedCount, int existingCount
    ) {
        return db.update("""
            INSERT INTO monthly_billing_runs(id,property_id,period,scheduled_for,completed_at,posted_count,existing_count)
            VALUES(?,?,?,?,?,?,?)
            """, id, propertyId, period, scheduledFor, completedAt, postedCount, existingCount);
    }

    public int insertRunIssue(UUID runId, UUID applicationId, String roomLabel, String reason) {
        return db.update("""
            INSERT INTO monthly_billing_run_issues(run_id,application_id,room_label,reason) VALUES(?,?,?,?)
            """, runId, applicationId, roomLabel, reason);
    }

    public <T> List<T> findOwnerRules(RowMapper<T> mapper, UUID property, String email) {
        return db.query(RULES+"""
            WHERE p.id=? AND p.sample=FALSE AND p.owner_id=(SELECT id FROM accounts WHERE email=? AND role='OWNER')
            """, mapper, property, email);
    }

    public <T> List<T> findRecentRuns(RowMapper<T> mapper, UUID property) {
        return db.query("""
            SELECT id,period,scheduled_for,completed_at,posted_count,existing_count FROM monthly_billing_runs
            WHERE property_id=? ORDER BY period DESC LIMIT 12
            """, mapper, property);
    }

    public int insertBill(
        UUID id, UUID tenancyId, UUID applicationId, UUID propertyId, Object offerId, String period,
        LocalDate dueDate, BigDecimal rent, BigDecimal fixedCharges, UUID postedBy, OffsetDateTime postedAt,
        int graceDays
    ) {
        return db.update("""
            INSERT INTO monthly_bills(id,tenancy_id,application_id,property_id,offer_id,period,due_date,
                rent,fixed_charges,posted_by,posted_at,grace_days) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)
            """, id, tenancyId, applicationId, propertyId, offerId, period, dueDate, rent, fixedCharges, postedBy, postedAt, graceDays);
    }

    public int insertBillAudit(
        UUID id, UUID entityId, String event, UUID actorId, OffsetDateTime occurredAt, String reason
    ) {
        return db.update("""
            INSERT INTO registration_audit(id,entity_id,event,actor_id,occurred_at,reason) VALUES(?,?,?,?,?,?)
            """, id, entityId, event, actorId, occurredAt, reason);
    }

    public <T> List<T> lockActiveStays(RowMapper<T> mapper, UUID application, UUID property) {
        return db.query("""
            SELECT t.id,t.application_id,t.offer_id,t.started_at,
                (SELECT r.label FROM rooms r WHERE r.id=t.room_id) AS room_label
            FROM tenancies t WHERE t.application_id=? AND t.status='ACTIVE'
                AND EXISTS(SELECT 1 FROM rooms r WHERE r.id=t.room_id AND r.property_id=?)
            ORDER BY t.started_at DESC,t.id FOR UPDATE
            """, mapper, application, property);
    }

    public List<UUID> findExistingBillIds(UUID application, String toString) {
        return db.queryForList("SELECT id FROM monthly_bills WHERE application_id=? AND period=?", UUID.class, application, toString);
    }

    public Integer countRuns(UUID property, String toString) {
        return db.queryForObject("SELECT COUNT(*) FROM monthly_billing_runs WHERE property_id=? AND period=?", Integer.class, property, toString);
    }

    public <T> List<T> findRunIssues(RowMapper<T> mapper, String period, UUID run) {
        return db.query("""
            SELECT i.application_id,i.room_label,i.reason,a.full_name,(b.id IS NOT NULL) AS bill_posted FROM monthly_billing_run_issues i
            JOIN registration_applications app ON app.id=i.application_id JOIN accounts a ON a.id=app.account_id
            LEFT JOIN monthly_bills b ON b.application_id=i.application_id AND b.period=?
            WHERE i.run_id=? ORDER BY a.full_name,i.application_id
            """, mapper, period, run);
    }
}
