package com.haruhay.backend.Repository;

import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.stereotype.Repository;

@Repository
public class ResidentSupportRepository {
    private static final String STAY = """
        FROM tenancies t JOIN rooms r ON r.id=t.room_id
        WHERE t.account_id=? AND t.status='ACTIVE' AND
        """;

    private static final String RESIDENT_SCOPE="""
        s.resident_id=? AND EXISTS(
            SELECT 1
        """+STAY+" r.property_id=s.property_id)";

    private static final String OWNER_SCOPE="p.owner_id=?";

    private static final String SUMMARY="""
        SELECT s.*,p.name AS property_name,a.full_name AS resident_name
        FROM support_threads s JOIN properties p ON p.id=s.property_id JOIN accounts a ON a.id=s.resident_id
        WHERE p.sample=FALSE AND
        """;

    private final JdbcTemplate db;

    public ResidentSupportRepository(JdbcTemplate db) {
        this.db = db;
    }

    public <T> List<T> listResidentThreads(RowMapper<T> mapper, UUID residentId, UUID accountId) {
        return db.query(SUMMARY+RESIDENT_SCOPE+" ORDER BY s.updated_at DESC,s.id DESC", mapper, residentId, accountId);
    }

    public Integer countOwnedProperties(UUID property, UUID id) {
        return db.queryForObject("SELECT COUNT(*) FROM properties WHERE id=? AND owner_id=? AND sample=FALSE", Integer.class, property, id);
    }

    public <T> List<T> searchOwnerThreads(
        RowMapper<T> mapper, UUID ownerId, UUID propertyId, String search, String subjectSearch,
        String residentSearch, Object statusFilter, Object status, int limit, long offset
    ) {
        return db.query(SUMMARY+OWNER_SCOPE+" "+"""
            AND p.id=? AND (?='' OR POSITION(? IN LOWER(s.subject))>0 OR POSITION(? IN LOWER(a.full_name))>0)
            AND (?='' OR s.status=?)
            ORDER BY s.updated_at DESC,s.id DESC LIMIT ? OFFSET ?
            """, mapper, ownerId, propertyId, search, subjectSearch, residentSearch, statusFilter, status, limit, offset);
    }

    public List<UUID> lockResidentAccount(UUID id) {
        return db.queryForList("SELECT id FROM accounts WHERE id=? FOR UPDATE", UUID.class, id);
    }

    public <T> List<T> findThreadByRequest(RowMapper<T> mapper, UUID id, UUID requestId) {
        return db.query(SUMMARY+"s.resident_id=? AND s.request_id=?", mapper, id, requestId);
    }

    public int insertThread(
        UUID id, UUID propertyId, UUID residentId, UUID requestId, String subject, OffsetDateTime createdAt,
        OffsetDateTime updatedAt
    ) {
        return db.update("""
            INSERT INTO support_threads(id,property_id,resident_id,request_id,subject,status,created_at,updated_at)
            VALUES(?,?,?,?,?,'OPEN',?,?)
            """, id, propertyId, residentId, requestId, subject, createdAt, updatedAt);
    }

    public <T> List<T> findOwnerThread(RowMapper<T> mapper, UUID ownerId, UUID threadId) {
        return db.query(SUMMARY+OWNER_SCOPE+" AND s.id=?", mapper, ownerId, threadId);
    }

    public <T> List<T> findResidentThread(RowMapper<T> mapper, UUID residentId, UUID accountId, UUID threadId) {
        return db.query(SUMMARY+RESIDENT_SCOPE+" AND s.id=?", mapper, residentId, accountId, threadId);
    }

    public <T> List<T> listEvents(RowMapper<T> mapper, UUID id) {
        return db.query("""
            SELECT e.*,a.full_name FROM support_events e JOIN accounts a ON a.id=e.author_id
            WHERE e.thread_id=? ORDER BY e.event_order
            """, mapper, id);
    }

    public <T> List<T> lockVisibleThread(RowMapper<T> mapper, UUID threadId, UUID actorId, boolean owner) {
        return db.query("""
            SELECT s.property_id,s.status FROM support_threads s WHERE s.id=? AND EXISTS(
                SELECT 1 FROM properties p WHERE p.id=s.property_id AND p.sample=FALSE AND
            """+(owner ? "p.owner_id=?" : "s.resident_id=?")+") FOR UPDATE", mapper, threadId, actorId);
    }

    public List<UUID> lockActiveStay(UUID resident, UUID property) {
        return db.queryForList("""
            SELECT t.id FROM tenancies t WHERE t.account_id=? AND t.status='ACTIVE' AND EXISTS(
                SELECT 1 FROM rooms r JOIN properties p ON p.id=r.property_id
                WHERE r.id=t.room_id AND p.id=? AND p.sample=FALSE
            ) FOR UPDATE
            """, UUID.class, resident, property);
    }

    public <T> List<T> findScopedAccount(RowMapper<T> mapper, String email, boolean owner) {
        return db.query("SELECT a.id FROM accounts a WHERE a.email=? AND "+accountScope(owner), mapper, email);
    }

    public <T> List<T> findSavedEvent(RowMapper<T> mapper, UUID threadId, UUID actorId, UUID requestId) {
        return db.query("""
            SELECT message,previous_status,new_status FROM support_events WHERE thread_id=? AND author_id=? AND request_id=?
            """, mapper, threadId, actorId, requestId);
    }

    public int insertEvent(
        UUID threadId, UUID authorId, String authorRole, UUID requestId, String message, String previousStatus,
        String newStatus, OffsetDateTime occurredAt
    ) {
        return db.update("""
            INSERT INTO support_events(thread_id,author_id,author_role,request_id,message,previous_status,new_status,occurred_at)
            VALUES(?,?,?,?,?,?,?,?)
            """, threadId, authorId, authorRole, requestId, message, previousStatus, newStatus, occurredAt);
    }

    public int updateThread(OffsetDateTime time, Object name, UUID id) {
        return db.update("UPDATE support_threads SET updated_at=?,status=COALESCE(?,status) WHERE id=?", time, name, id);
    }

    private static String accountScope(boolean owner) {
        return owner ? "a.role='OWNER'" : """
            a.role='APPLICANT'
            AND NOT EXISTS(SELECT 1 FROM property_guard_assignments g WHERE g.account_id=a.id)
            AND NOT EXISTS(SELECT 1 FROM maintenance_staff m WHERE m.account_id=a.id)
            """;
    }
}
