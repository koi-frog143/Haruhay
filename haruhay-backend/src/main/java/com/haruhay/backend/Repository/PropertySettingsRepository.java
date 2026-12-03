package com.haruhay.backend.Repository;

import java.util.List;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.stereotype.Repository;

@Repository
public class PropertySettingsRepository {
    private final JdbcTemplate db;

    public PropertySettingsRepository(JdbcTemplate db) {
        this.db = db;
    }

    public int updateDetails(String name, String contact, String amenities, String houseRules, UUID property) {
        return db.update("UPDATE properties SET name=?,contact_details=?,amenities=?,property_house_rules=? WHERE id=?", name, contact, amenities, houseRules, property);
    }

    public int updateBilling(
        Integer dueDay, Integer graceDays, Boolean automaticEnabled, Integer postingDay, boolean scheduleChanged,
        String firstPostingPeriod, UUID property
    ) {
        return db.update("""
            UPDATE properties SET billing_due_day=?,billing_grace_days=?,auto_billing_enabled=?,auto_billing_posting_day=?,
              auto_billing_first_period=CASE WHEN ? THEN ? ELSE auto_billing_first_period END WHERE id=?
            """, dueDay, graceDays, automaticEnabled, postingDay, scheduleChanged, firstPostingPeriod, property);
    }

    public int updateNotifications(Boolean announcements, Boolean maintenance, Boolean payments, UUID property) {
        return db.update("UPDATE properties SET notify_announcements=?,notify_maintenance=?,notify_payments=? WHERE id=?", announcements, maintenance, payments, property);
    }

    public int updateRetention(Integer retentionDays, UUID property) {
        return db.update("UPDATE properties SET retention_days=? WHERE id=?", retentionDays, property);
    }

    public <T> List<T> findOwnedSettings(RowMapper<T> mapper, UUID property, String email, boolean lock) {
        return db.query("""
            SELECT p.* FROM properties p WHERE p.id=? AND p.sample=FALSE AND p.owner_id=(
              SELECT id FROM accounts WHERE email=? AND role='OWNER')
            """+(lock?" FOR UPDATE":""), mapper, property, email);
    }
}
