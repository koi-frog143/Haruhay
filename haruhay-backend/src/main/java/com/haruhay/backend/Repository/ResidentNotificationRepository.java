package com.haruhay.backend.Repository;

import com.haruhay.backend.Entity.NotificationPreferences;
import com.haruhay.backend.Entity.ResidentNotificationModels.Notice;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Repository;

@Repository
public class ResidentNotificationRepository {
    private static final String RESIDENT = """
        SELECT a.id FROM accounts a WHERE a.email=? AND a.role='APPLICANT'
          AND EXISTS(SELECT 1 FROM tenancies t WHERE t.account_id=a.id AND t.status='ACTIVE')
          AND NOT EXISTS(SELECT 1 FROM property_guard_assignments g WHERE g.account_id=a.id)
          AND NOT EXISTS(SELECT 1 FROM maintenance_staff s WHERE s.account_id=a.id)
        """;

    // Stable source IDs preserve read state across edits. Transfers retain access to the prior room’s notices.
    private static final String INBOX = """
        FROM (
          SELECT e.notification_id,e.event_type,e.target_id,e.title,e.context_label,e.created_at,
            COALESCE(e.maintenance_read_at,r.read_at) AS read_at
          FROM (
            SELECT 'announcement:' || CAST(n.id AS VARCHAR(36)) AS notification_id,
              'ANNOUNCEMENT' AS event_type,n.id AS target_id,n.title,p.name AS context_label,
              n.published_at AS created_at,CAST(NULL AS TIMESTAMP WITH TIME ZONE) AS maintenance_read_at
            FROM property_announcements n JOIN properties p ON p.id=n.property_id
            WHERE n.status='PUBLISHED' AND p.sample=FALSE AND p.notify_announcements=TRUE
              AND EXISTS(SELECT 1 FROM tenancies t JOIN rooms r ON r.id=t.room_id
                JOIN accounts resident ON resident.id=t.account_id
                WHERE t.account_id=:accountId AND t.status='ACTIVE' AND r.property_id=n.property_id
                  AND resident.notify_announcements=TRUE)
            UNION ALL
            SELECT 'maintenance:' || CAST(n.id AS VARCHAR(36)), 'MAINTENANCE',t.id,n.message,p.name,n.created_at,n.read_at
            FROM maintenance_notifications n JOIN maintenance_tickets t ON t.id=n.ticket_id
            JOIN tenancies original ON original.id=t.tenancy_id JOIN properties p ON p.id=t.property_id
            JOIN accounts resident ON resident.id=n.recipient_id
            WHERE n.recipient_id=:accountId AND p.sample=FALSE
              AND ((p.owner_id=n.recipient_id AND :staff=TRUE)
              OR (t.resident_id=n.recipient_id AND p.notify_maintenance=TRUE AND resident.notify_maintenance=TRUE
              AND EXISTS(SELECT 1 FROM tenancies current_stay WHERE current_stay.application_id=original.application_id
                AND current_stay.account_id=n.recipient_id AND current_stay.status='ACTIVE')
              ))
            UNION ALL
            SELECT 'payment:' || CAST(review.id AS VARCHAR(20)), 'PAYMENT_' || review.action,s.id,
              CASE review.action WHEN 'APPROVED' THEN 'Payment approved'
                WHEN 'DECLINED' THEN 'Payment declined' ELSE 'Payment reversed' END,
              p.name || ' · ' || b.period,review.reviewed_at,CAST(NULL AS TIMESTAMP WITH TIME ZONE)
            FROM bill_payment_reviews review JOIN bill_payment_submissions s ON s.id=review.payment_id
            JOIN monthly_bills b ON b.id=s.bill_id JOIN properties p ON p.id=b.property_id
            JOIN tenancies original ON original.id=b.tenancy_id JOIN accounts resident ON resident.id=original.account_id
            WHERE original.account_id=:accountId AND p.sample=FALSE
              AND p.notify_payments=TRUE AND resident.notify_payments=TRUE
              AND EXISTS(SELECT 1 FROM tenancies current_stay WHERE current_stay.application_id=original.application_id
                AND current_stay.account_id=original.account_id AND current_stay.status='ACTIVE')
            UNION ALL
            SELECT 'visitor:' || CAST(u.id AS VARCHAR(36)), 'VISITOR',q.id,
              CASE u.status WHEN 'PENDING' THEN 'Visit waiting for approval' WHEN 'EXPECTED' THEN 'Visitor pass ready'
                WHEN 'DECLINED' THEN 'Visit declined' WHEN 'CANCELLED' THEN 'Visit cancelled'
                WHEN 'CHECKED_IN' THEN 'Guest checked in' WHEN 'CHECKED_OUT' THEN 'Guest checked out'
                WHEN 'REVOKED' THEN 'Visitor pass revoked' ELSE 'Visit updated' END,
              v.full_name || ' · ' || p.name,u.created_at,CAST(NULL AS TIMESTAMP WITH TIME ZONE)
            FROM visitor_updates u JOIN visitor_requests q ON q.id=u.request_id
            JOIN visitor_profiles v ON v.id=q.visitor_id JOIN properties p ON p.id=q.property_id
            JOIN tenancies t ON t.id=q.tenancy_id
            WHERE (u.actor_id IS NULL OR u.actor_id<>:accountId) AND (
              (:staff=FALSE AND t.account_id=:accountId)
              OR (:staff=TRUE AND (p.owner_id=:accountId OR EXISTS(
                SELECT 1 FROM property_guard_assignments g WHERE g.property_id=p.id AND g.account_id=:accountId AND g.enabled=TRUE
              )))
            )
            UNION ALL
            SELECT 'support:' || CAST(e.event_order AS VARCHAR(20)), 'SUPPORT',s.id,
              CASE WHEN e.message IS NULL THEN 'Support request updated' ELSE 'New support message' END,
              s.subject,e.occurred_at,CAST(NULL AS TIMESTAMP WITH TIME ZONE)
            FROM support_events e JOIN support_threads s ON s.id=e.thread_id JOIN properties p ON p.id=s.property_id
            WHERE e.author_id<>:accountId AND (
              (:staff=TRUE AND p.owner_id=:accountId)
              OR (:staff=FALSE AND s.resident_id=:accountId AND EXISTS(
                SELECT 1 FROM tenancies t JOIN rooms room ON room.id=t.room_id
                WHERE t.account_id=:accountId AND t.status='ACTIVE' AND room.property_id=s.property_id
              ))
            )
            UNION ALL
            SELECT 'holding:' || CAST(e.id AS VARCHAR(20)), 'HOLDING',i.application_id,
              CASE e.event_type WHEN 'RECEIVED' THEN 'Package ready for pickup' ELSE 'Package collected' END,
              p.name,e.occurred_at,CAST(NULL AS TIMESTAMP WITH TIME ZONE)
            FROM holding_item_transactions e JOIN holding_items i ON i.id=e.item_id
            JOIN tenancies original ON original.id=i.tenancy_id JOIN properties p ON p.id=i.property_id
            WHERE :staff=FALSE AND original.account_id=:accountId AND p.sample=FALSE
              AND e.event_type IN ('RECEIVED','RELEASED') AND i.status IN ('READY','CLAIMED')
              AND (original.status='ACTIVE' OR (original.end_kind='TRANSFER' AND EXISTS (
                SELECT 1 FROM tenancies next WHERE next.application_id=original.application_id AND next.status='ACTIVE'
              )))
            UNION ALL
            SELECT 'reported-payment:' || CAST(s.id AS VARCHAR(36)), 'PAYMENT_REPORTED',s.id,
              'Payment reported',p.name,s.submitted_at,CAST(NULL AS TIMESTAMP WITH TIME ZONE)
            FROM bill_payment_submissions s JOIN properties p ON p.id=s.property_id
            WHERE :staff=TRUE AND p.owner_id=:accountId AND p.sample=FALSE
          ) e LEFT JOIN resident_notification_reads r
            ON r.notification_id=e.notification_id AND r.account_id=:accountId
        ) inbox
        """;

    private final JdbcTemplate db;
    private final NamedParameterJdbcTemplate queries;

    public ResidentNotificationRepository(JdbcTemplate db) {
        this.db = db;
        this.queries = new NamedParameterJdbcTemplate(db);
    }

    public List<Notice> listInbox(UUID accountId, boolean staff) {
        return queries.query("SELECT * " + INBOX + " ORDER BY created_at DESC,notification_id DESC",
            inboxParameters(accountId, staff), this::notice);
    }

    public Long countUnread(UUID accountId, boolean staff) {
        return queries.queryForObject("SELECT COUNT(*) " + INBOX + " WHERE read_at IS NULL",
            inboxParameters(accountId, staff), Long.class);
    }

    public NotificationPreferences findPreferences(UUID accountId) {
        return db.queryForObject("""
            SELECT notify_announcements,notify_maintenance,notify_payments FROM accounts WHERE id=?
            """, (row, index) -> NotificationPreferences.read(row), accountId);
    }

    public int updatePreferences(Boolean announcements, Boolean maintenance, Boolean payments, UUID resident) {
        return db.update("UPDATE accounts SET notify_announcements=?,notify_maintenance=?,notify_payments=? WHERE id=?", announcements, maintenance, payments, resident);
    }

    public Optional<Notice> findInboxNotice(UUID accountId, boolean staff, String noticeId) {
        return queries.query("SELECT * " + INBOX + " WHERE notification_id=:id",
            inboxParameters(accountId, staff).addValue("id", noticeId), this::notice).stream().findFirst();
    }

    public List<Notice> listUnread(UUID accountId, boolean staff) {
        return queries.query("SELECT * " + INBOX + " WHERE read_at IS NULL",
            inboxParameters(accountId, staff), this::notice);
    }

    public Optional<UUID> findStaffAccount(String email, boolean lock) {
        return db.query("""
            SELECT a.id FROM accounts a WHERE a.email=? AND (a.role='OWNER' OR EXISTS(
              SELECT 1 FROM property_guard_assignments g WHERE g.account_id=a.id AND g.enabled=TRUE))
            """+(lock?" FOR UPDATE":""), (row,index)->row.getObject(1,UUID.class), email).stream().findFirst();
    }

    public Optional<UUID> findResidentAccount(String email, boolean lock) {
        return db.query(RESIDENT+(lock?" FOR UPDATE":""), (row,index)->row.getObject(1,UUID.class), email)
            .stream().findFirst();
    }

    public int[] markMaintenanceRead(List<Object[]> batch) {
        return db.batchUpdate("UPDATE maintenance_notifications SET read_at=? WHERE recipient_id=? AND id=? AND read_at IS NULL", batch);
    }

    public int[] insertNoticeReads(List<Object[]> batch) {
        return db.batchUpdate("INSERT INTO resident_notification_reads(account_id,notification_id,read_at) VALUES(?,?,?)", batch);
    }

    private MapSqlParameterSource inboxParameters(UUID accountId, boolean staff) {
        return new MapSqlParameterSource().addValue("accountId", accountId).addValue("staff", staff);
    }

    private Notice notice(ResultSet row, int index) throws SQLException {
        return new Notice(row.getString("notification_id"), row.getString("event_type"),
            row.getObject("target_id", UUID.class), row.getString("title"), row.getString("context_label"),
            row.getObject("created_at", OffsetDateTime.class), row.getObject("read_at", OffsetDateTime.class));
    }
}
