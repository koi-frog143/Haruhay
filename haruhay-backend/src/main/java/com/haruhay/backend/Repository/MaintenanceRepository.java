package com.haruhay.backend.Repository;

import com.haruhay.backend.Entity.MaintenanceRole;
import com.haruhay.backend.error.FlowException;
import java.sql.Timestamp;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.jdbc.support.GeneratedKeyHolder;
import org.springframework.stereotype.Repository;

@Repository
public class MaintenanceRepository {
    private static final String VIEW = """
        SELECT t.id,t.number,t.property_id,t.resident_id,t.category,t.description,t.location,t.priority,t.status,
               t.shared_area,t.version,t.submitted_at,t.updated_at,t.archived_at,p.name AS property_name,
               r.label AS room_label,c.label AS category_label,a.full_name AS resident_name,
               x.id AS assignment_id,x.technician_id,s.full_name AS technician_name,
               COALESCE(m.enabled,FALSE) AS technician_enabled,p.owner_id,
               EXISTS(SELECT 1 FROM tenancies active_stay WHERE active_stay.application_id=original.application_id
                   AND active_stay.status='ACTIVE') AS resident_can_update
        FROM maintenance_tickets t
        JOIN tenancies original ON original.id=t.tenancy_id
        JOIN properties p ON p.id=t.property_id JOIN rooms r ON r.id=t.room_id
        JOIN maintenance_categories c ON c.code=t.category JOIN accounts a ON a.id=t.resident_id
        LEFT JOIN maintenance_assignments x ON x.active_ticket=t.id
        LEFT JOIN maintenance_staff m ON m.account_id=x.technician_id AND m.property_id=t.property_id
        LEFT JOIN accounts s ON s.id=x.technician_id
        """;

    private static final String NOTICES = """
        FROM maintenance_notifications n
        JOIN maintenance_tickets t ON t.id=n.ticket_id JOIN properties p ON p.id=t.property_id
        JOIN tenancies original ON original.id=t.tenancy_id
        WHERE n.recipient_id=? AND
        """;

    private final JdbcTemplate db;

    public MaintenanceRepository(JdbcTemplate db) {
        this.db = db;
    }

    public long insertActivity(UUID ticketId, UUID actorId, String kind, String message, OffsetDateTime occurredAt) {
        var key = new GeneratedKeyHolder();
        db.update(connection -> {
            var statement = connection.prepareStatement("""
                INSERT INTO maintenance_activity(ticket_id,actor_id,kind,message,occurred_at) VALUES(?,?,?,?,?)
                """, new String[]{"id"});
            statement.setObject(1, ticketId);
            statement.setObject(2, actorId);
            statement.setString(3, kind);
            statement.setString(4, message);
            statement.setObject(5, occurredAt);
            return statement;
        }, key);
        return Objects.requireNonNull(key.getKey()).longValue();
    }

    public Map<String,Object> findAccount(String email) {
        return one("SELECT id,role FROM accounts WHERE email=?", email);
    }

    public boolean isEnabledTechnician(UUID user) {
        return exists("SELECT EXISTS(SELECT 1 FROM maintenance_staff WHERE account_id=? AND enabled=TRUE)", user);
    }

    public boolean hasStaffAssignment(UUID user, UUID user2) {
        return exists("""
            SELECT EXISTS(SELECT 1 FROM maintenance_staff WHERE account_id=?)
                OR EXISTS(SELECT 1 FROM property_guard_assignments WHERE account_id=?)
            """, user, user2);
    }

    public boolean hasActiveStay(UUID user) {
        return exists("SELECT EXISTS(SELECT 1 FROM tenancies WHERE account_id=? AND status='ACTIVE')", user);
    }

    public boolean ownsProperty(UUID property, UUID id) {
        return exists("SELECT EXISTS(SELECT 1 FROM properties WHERE id=? AND owner_id=?)", property, id);
    }

    public List<Map<String,Object>> listCategories() {
        return rows("SELECT code,label FROM maintenance_categories ORDER BY CASE WHEN code='OTHER' THEN 1 ELSE 0 END,label");
    }

    public List<Map<String,Object>> listResidentLocations(UUID id) {
        return rows("""
            SELECT t.id,p.name AS property_name,r.label AS room_label FROM tenancies t
            JOIN rooms r ON r.id=t.room_id JOIN properties p ON p.id=r.property_id
            WHERE t.account_id=? AND t.status='ACTIVE' ORDER BY p.name,r.label
            """, id);
    }

    public List<Map<String,Object>> listVisibleTickets(UUID id, MaintenanceRole role) {
        return rows(VIEW+"WHERE "+visible(role)+" ORDER BY t.updated_at DESC,t.id", id);
    }

    public Map<String,Object> findVisibleTicket(UUID ticketId, UUID actorId, MaintenanceRole role) {
        return one(VIEW+"WHERE t.id=? AND "+visible(role), ticketId, actorId);
    }

    public List<Map<String,Object>> listActivity(UUID id) {
        return rows("""
            SELECT e.id,e.kind,e.message,e.occurred_at,a.full_name AS actor,c.materials
            FROM maintenance_activity e JOIN accounts a ON a.id=e.actor_id
            LEFT JOIN maintenance_completions c ON c.activity_id=e.id
            WHERE e.ticket_id=? ORDER BY e.id
            """, id);
    }

    public List<Map<String,Object>> listPhotos(UUID id) {
        return rows("SELECT id,uploaded_at FROM maintenance_photos WHERE ticket_id=? ORDER BY uploaded_at,id", id);
    }

    public int insertNotification(UUID id, UUID ticketId, UUID recipientId, String message, OffsetDateTime createdAt) {
        return db.update("INSERT INTO maintenance_notifications(id,ticket_id,recipient_id,message,created_at) VALUES(?,?,?,?,?)", id, ticketId, recipientId, message, createdAt);
    }

    public Map<String,Object> lockResidentStay(UUID tenancyId, UUID id) {
        return one("SELECT id FROM tenancies WHERE id=? AND account_id=? FOR UPDATE", tenancyId, id);
    }

    public Map<String,Object> lockAccount(UUID id) {
        return one("SELECT id FROM accounts WHERE id=? FOR UPDATE", id);
    }

    public List<Map<String,Object>> findReplayTicket(UUID id, UUID requestKey) {
        return rows("""
            SELECT id,tenancy_id,category,description,shared_area,location FROM maintenance_tickets
            WHERE resident_id=? AND request_key=?
            """, id, requestKey);
    }

    public boolean hasCategory(String category) {
        return exists("SELECT EXISTS(SELECT 1 FROM maintenance_categories WHERE code=?)", category);
    }

    public Map<String,Object> findActiveRoom(UUID tenancyId, UUID id) {
        return one("""
            SELECT r.id AS room_id,r.label,p.id AS property_id,p.owner_id FROM tenancies t
            JOIN rooms r ON r.id=t.room_id JOIN properties p ON p.id=r.property_id
            WHERE t.id=? AND t.account_id=? AND t.status='ACTIVE'
            """, tenancyId, id);
    }

    public int insertTicket(
        UUID id, UUID requestKey, UUID residentId, UUID tenancyId, UUID propertyId, UUID roomId, String category,
        String description, boolean sharedArea, Object location, OffsetDateTime submittedAt,
        OffsetDateTime updatedAt
    ) {
        return db.update("""
            INSERT INTO maintenance_tickets(id,request_key,resident_id,tenancy_id,property_id,room_id,
                category,description,shared_area,location,priority,status,submitted_at,updated_at)
            VALUES(?,?,?,?,?,?,?,?,?,?,'ROUTINE','SUBMITTED',?,?)
            """, id, requestKey, residentId, tenancyId, propertyId, roomId, category, description, sharedArea, location, submittedAt, updatedAt);
    }

    public boolean isAssignedTechnician(UUID technician, UUID property) {
        return exists("SELECT EXISTS(SELECT 1 FROM maintenance_staff WHERE account_id=? AND property_id=? AND enabled=TRUE)", technician, property);
    }

    public int endAssignment(OffsetDateTime at, UUID ticket) {
        return db.update("UPDATE maintenance_assignments SET active_ticket=NULL,ended_at=? WHERE active_ticket=?", at, ticket);
    }

    public int updateStatus(String status, OffsetDateTime at, Object value, UUID ticket) {
        return db.update("""
            UPDATE maintenance_tickets SET status=?,version=version+1,updated_at=?,archived_at=?
            WHERE id=?
            """, status, at, value, ticket);
    }

    public Map<String,Object> lockTicket(UUID id) {
        return one("SELECT id FROM maintenance_tickets WHERE id=? FOR UPDATE", id);
    }

    public int startAssignment(OffsetDateTime at, UUID id) {
        return db.update("UPDATE maintenance_assignments SET started_at=? WHERE active_ticket=? AND started_at IS NULL", at, id);
    }

    public int insertCompletion(long activityId, UUID assignmentId, String materials) {
        return db.update("INSERT INTO maintenance_completions(activity_id,assignment_id,materials) VALUES(?,?,?)", activityId, assignmentId, materials);
    }

    public int updatePriority(String priority, UUID id) {
        return db.update("UPDATE maintenance_tickets SET priority=? WHERE id=?", priority, id);
    }

    public int insertAssignment(
        UUID id, UUID ticketId, UUID technicianId, UUID assignedBy, String reason, OffsetDateTime assignedAt,
        UUID activeTicket
    ) {
        return db.update("""
            INSERT INTO maintenance_assignments(id,ticket_id,technician_id,assigned_by,reason,assigned_at,active_ticket)
            VALUES(?,?,?,?,?,?,?)
            """, id, ticketId, technicianId, assignedBy, reason, assignedAt, activeTicket);
    }

    public Map<String,Object> findAccountName(UUID next) {
        return one("SELECT full_name FROM accounts WHERE id=?", next);
    }

    public int touchTicket(OffsetDateTime at, UUID id) {
        return db.update("UPDATE maintenance_tickets SET updated_at=? WHERE id=?", at, id);
    }

    public List<Map<String,Object>> listTechnicians(UUID property) {
        return rows("""
            SELECT a.id,a.full_name,a.email,s.enabled FROM maintenance_staff s JOIN accounts a ON a.id=s.account_id
            WHERE s.property_id=? ORDER BY a.full_name,a.id
            """, property);
    }

    public int insertTechnicianAccount(
        UUID id, String email, String passwordHash, String fullName, OffsetDateTime createdAt
    ) {
        return db.update("""
            INSERT INTO accounts(id,email,password_hash,full_name,contact,role,email_verified,created_at)
            VALUES(?,?,?,?,'','APPLICANT',TRUE,?)
            """, id, email, passwordHash, fullName, createdAt);
    }

    public int insertStaffAssignment(UUID accountId, UUID propertyId, UUID createdBy, OffsetDateTime createdAt) {
        return db.update("INSERT INTO maintenance_staff(account_id,property_id,created_by,created_at) VALUES(?,?,?,?)", accountId, propertyId, createdBy, createdAt);
    }

    public Map<String,Object> lockStaffAssignment(UUID staff, UUID property) {
        return one("SELECT enabled FROM maintenance_staff WHERE account_id=? AND property_id=? FOR UPDATE", staff, property);
    }

    public int updateStaffAssignment(boolean enabled, UUID staff, UUID property) {
        return db.update("UPDATE maintenance_staff SET enabled=? WHERE account_id=? AND property_id=?", enabled, staff, property);
    }

    public String findTechnicianName(UUID staff) {
        return db.queryForObject("SELECT full_name FROM accounts WHERE id=?", String.class, staff);
    }

    public List<Map<String,Object>> listNotifications(UUID id, MaintenanceRole role) {
        return rows("SELECT n.id,n.ticket_id,n.message,n.created_at,n.read_at "+NOTICES+noticeVisibility(role)
        +" ORDER BY n.created_at DESC,n.id LIMIT 100", id);
    }

    public int markAllNotificationsRead(OffsetDateTime timestamp, UUID id, MaintenanceRole role) {
        return db.update(notificationUpdate(role)+")", timestamp, id);
    }

    public int markNotificationRead(OffsetDateTime timestamp, UUID id, UUID notice, MaintenanceRole role) {
        return db.update(notificationUpdate(role)+" AND n.id=?)", timestamp, id, notice);
    }

    public Integer countPhotos(UUID ticketId) {
        return db.queryForObject("SELECT count(*) FROM maintenance_photos WHERE ticket_id=?", Integer.class, ticketId);
    }

    public int insertPhoto(
        UUID id, UUID ticketId, UUID uploadedBy, OffsetDateTime uploadedAt, String contentType, byte[] content
    ) {
        return db.update("INSERT INTO maintenance_photos(id,ticket_id,uploaded_by,uploaded_at,content_type,content) VALUES(?,?,?,?,?,?)", id, ticketId, uploadedBy, uploadedAt, contentType, content);
    }

    public <T> List<T> findPhoto(RowMapper<T> mapper, UUID photoId, UUID ticketId, UUID id, MaintenanceRole role) {
        return db.query("""
            SELECT f.content_type,f.content FROM maintenance_photos f JOIN maintenance_tickets t ON t.id=f.ticket_id
            JOIN properties p ON p.id=t.property_id
            LEFT JOIN maintenance_assignments x ON x.active_ticket=t.id
            LEFT JOIN maintenance_staff m ON m.account_id=x.technician_id AND m.property_id=t.property_id
            WHERE f.id=? AND t.id=? AND
            """+visible(role), mapper, photoId, ticketId, id);
    }

    private List<Map<String,Object>> rows(String sql, Object... args) {
        var result=db.queryForList(sql,args);
        result.forEach(row -> row.replaceAll((key,value) -> value instanceof Timestamp time ? time.toInstant().atOffset(ZoneOffset.UTC) : value));
        return result;
    }

    private Map<String,Object> one(String sql, Object... args) {
        return rows(sql,args).stream().findFirst().orElseThrow(() -> new FlowException(404,"MAINTENANCE_MISSING","Maintenance record not found."));
    }

    private boolean exists(String sql, Object... args) { return Boolean.TRUE.equals(db.queryForObject(sql,Boolean.class,args)); }

    private static String visible(MaintenanceRole role) {
        return switch (role) {
            case OWNER -> "p.owner_id=?";
            case RESIDENT -> "t.resident_id=?";
            case TECHNICIAN -> "x.technician_id=? AND m.enabled=TRUE";
        };
    }

    private static String noticeVisibility(MaintenanceRole role) {
        return switch (role) {
            case OWNER -> "p.owner_id=n.recipient_id";
            case RESIDENT -> """
                t.resident_id=n.recipient_id AND EXISTS(SELECT 1 FROM tenancies current_stay
                  WHERE current_stay.application_id=original.application_id
                    AND current_stay.account_id=n.recipient_id AND current_stay.status='ACTIVE')
                """;
            case TECHNICIAN -> """
                EXISTS(SELECT 1 FROM maintenance_assignments x JOIN maintenance_staff s ON s.account_id=x.technician_id
                    WHERE x.active_ticket=t.id AND x.technician_id=n.recipient_id AND s.enabled=TRUE)
                """;
        };
    }

    private static String notificationUpdate(MaintenanceRole role) {
        return "UPDATE maintenance_notifications SET read_at=? WHERE read_at IS NULL AND id IN ("
            +"SELECT n.id "+NOTICES+noticeVisibility(role);
    }
}
