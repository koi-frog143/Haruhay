package com.haruhay.backend.Repository;

import com.haruhay.backend.Entity.AnnouncementModels.*;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

@Repository
public class AnnouncementRepository {
    private static final String OWNER_VIEW="""
        SELECT n.*,p.name AS property_name,a.full_name AS author_name
        FROM property_announcements n JOIN properties p ON p.id=n.property_id
        JOIN accounts a ON a.id=n.author_id
        WHERE p.sample=FALSE AND p.owner_id=(SELECT id FROM accounts WHERE email=? AND role='OWNER')
        """;

    private static final String RESIDENT_SCOPE="""
        FROM property_announcements n JOIN properties p ON p.id=n.property_id
        WHERE n.status='PUBLISHED' AND p.sample=FALSE AND EXISTS (
            SELECT 1 FROM tenancies t JOIN rooms r ON r.id=t.room_id JOIN accounts a ON a.id=t.account_id
            WHERE t.status='ACTIVE' AND r.property_id=n.property_id AND a.email=?
              AND a.role='APPLICANT'
              AND NOT EXISTS(SELECT 1 FROM property_guard_assignments g WHERE g.account_id=a.id AND g.enabled=TRUE)
              AND NOT EXISTS(SELECT 1 FROM maintenance_staff s WHERE s.account_id=a.id)
        )
        """;

    private static final String SUMMARY="SELECT n.id,p.name AS property_name,n.title,n.category,n.summary,n.published_at";

    private final JdbcTemplate db;

    public AnnouncementRepository(JdbcTemplate db) {
        this.db = db;
    }

    public List<OwnerNotice> listOwnerNotices(String email) {
        return db.query(OWNER_VIEW + " ORDER BY n.updated_at DESC,n.id DESC", this::ownerNotice, email);
    }

    public Optional<UUID> lockOwner(String email) {
        return db.query("SELECT id FROM accounts WHERE email=? AND role='OWNER' FOR UPDATE",
            (row, index) -> row.getObject(1, UUID.class), email).stream().findFirst();
    }

    public boolean ownsProperty(UUID propertyId, UUID ownerId) {
        return db.queryForObject("SELECT COUNT(*) FROM properties WHERE id=? AND owner_id=? AND sample=FALSE",
            Integer.class, propertyId, ownerId) > 0;
    }

    public Optional<OwnerNotice> findOwnerNotice(String email, UUID id) {
        return db.query(OWNER_VIEW + " AND n.id=?", this::ownerNotice, email, id).stream().findFirst();
    }

    public int insertNotice(
        UUID id, UUID propertyId, UUID authorId, String title, String category, String summary, String message,
        String status, OffsetDateTime createdAt, OffsetDateTime updatedAt, OffsetDateTime publishedAt
    ) {
        return db.update("""
            INSERT INTO property_announcements(id,property_id,author_id,title,category,summary,message,status,created_at,updated_at,published_at)
            VALUES(?,?,?,?,?,?,?,?,?,?,?)
            """, id, propertyId, authorId, title, category, summary, message, status, createdAt, updatedAt, publishedAt);
    }

    public int updateNotice(
        String title, String category, String summary, String message, String status, OffsetDateTime publishedAt,
        OffsetDateTime updatedAt, UUID id, long version, String email
    ) {
        return db.update("""
            UPDATE property_announcements SET title=?,category=?,summary=?,message=?,status=?,published_at=?,updated_at=?,version=version+1
            WHERE id=? AND version=? AND status<>'ARCHIVED' AND property_id IN
              (SELECT p.id FROM properties p JOIN accounts a ON a.id=p.owner_id WHERE a.email=? AND a.role='OWNER' AND p.sample=FALSE)
            """, title, category, summary, message, status, publishedAt, updatedAt, id, version, email);
    }

    public int archiveNotice(OffsetDateTime archivedAt, OffsetDateTime updatedAt, UUID id, long version, String email) {
        return db.update("""
            UPDATE property_announcements SET status='ARCHIVED',archived_at=?,updated_at=?,version=version+1
            WHERE id=? AND version=? AND status<>'ARCHIVED' AND property_id IN
              (SELECT p.id FROM properties p JOIN accounts a ON a.id=p.owner_id WHERE a.email=? AND a.role='OWNER' AND p.sample=FALSE)
            """, archivedAt, updatedAt, id, version, email);
    }

    public List<ResidentSummary> listPublishedNotices(String email) {
        return db.query(SUMMARY + " " + RESIDENT_SCOPE + " ORDER BY n.published_at DESC,n.id DESC",
            this::residentSummary, email);
    }

    public Optional<ResidentDetail> findPublishedNotice(String email, UUID id) {
        return db.query(SUMMARY + ",n.message " + RESIDENT_SCOPE + " AND n.id=?",
            (row, index) -> new ResidentDetail(residentSummary(row, index), row.getString("message")), email, id)
            .stream().findFirst();
    }

    private OwnerNotice ownerNotice(ResultSet row, int index) throws SQLException {
        return new OwnerNotice(row.getObject("id", UUID.class), row.getObject("property_id", UUID.class),
            row.getString("property_name"), row.getString("author_name"),
            new Content(row.getString("title"), Category.valueOf(row.getString("category")),
                row.getString("summary"), row.getString("message")), row.getString("status"),
            row.getObject("created_at", OffsetDateTime.class), row.getObject("updated_at", OffsetDateTime.class),
            row.getObject("published_at", OffsetDateTime.class), row.getObject("archived_at", OffsetDateTime.class),
            row.getLong("version"));
    }

    private ResidentSummary residentSummary(ResultSet row, int index) throws SQLException {
        return new ResidentSummary(row.getObject("id", UUID.class), row.getString("property_name"),
            row.getString("title"), Category.valueOf(row.getString("category")), row.getString("summary"),
            row.getObject("published_at", OffsetDateTime.class));
    }
}
