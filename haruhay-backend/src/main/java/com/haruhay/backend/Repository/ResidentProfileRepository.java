package com.haruhay.backend.Repository;

import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.stereotype.Repository;

@Repository
public class ResidentProfileRepository {
    private final JdbcTemplate db;

    public ResidentProfileRepository(JdbcTemplate db) {
        this.db = db;
    }

    public <T> List<T> findPhoto(RowMapper<T> mapper, Object id) {
        return db.query("SELECT content_type,image_data FROM resident_profile_photos WHERE account_id=?", mapper, id);
    }

    public int updateProfile(String fullName, String mobile, boolean updateNickname, String nickname, UUID accountId) {
        return db.update("UPDATE accounts SET full_name=?,contact=?,nickname=CASE WHEN ? THEN ? ELSE nickname END WHERE id=?", fullName, mobile, updateNickname, nickname, accountId);
    }

    public int deletePhoto(UUID account) {
        return db.update("DELETE FROM resident_profile_photos WHERE account_id=?", account);
    }

    public int insertPhoto(UUID accountId, UUID version, String contentType, byte[] imageData) {
        return db.update("INSERT INTO resident_profile_photos(account_id,version,content_type,image_data) VALUES(?,?,?,?)", accountId, version, contentType, imageData);
    }

    public int deleteEmailChange(UUID id) {
        return db.update("DELETE FROM account_email_changes WHERE account_id=?", id);
    }

    public int insertEmailChange(UUID accountId, String newEmail, String tokenHash, OffsetDateTime expiresAt) {
        return db.update("INSERT INTO account_email_changes(account_id,new_email,token_hash,expires_at) VALUES(?,?,?,?)", accountId, newEmail, tokenHash, expiresAt);
    }

    public List<UUID> findAccountByEmailChangeHash(String hash) {
        return db.query("SELECT account_id FROM account_email_changes WHERE token_hash=?", (r,n)->r.getObject(1,UUID.class), hash);
    }

    public Map<String,Object> lockAccountEmail(UUID account) {
        return db.queryForMap("SELECT email FROM accounts WHERE id=? FOR UPDATE", account);
    }

    public <T> List<T> findPendingEmailChange(RowMapper<T> mapper, UUID account, String hash) {
        return db.query("SELECT new_email,expires_at FROM account_email_changes WHERE account_id=? AND token_hash=?", mapper, account, hash);
    }

    public int updateVerifiedEmail(String address, UUID account) {
        return db.update("UPDATE accounts SET email=?,email_verified=TRUE WHERE id=?", address, account);
    }

    public int deletePasswordReset(UUID account) {
        return db.update("DELETE FROM account_password_resets WHERE account_id=?", account);
    }

    public List<Map<String,Object>> lockAccountByEmail(String email) {
        return db.queryForList("SELECT id,password_hash FROM accounts WHERE email=? FOR UPDATE", email);
    }

    public Integer countActiveStays(Object id) {
        return db.queryForObject("SELECT COUNT(*) FROM tenancies WHERE account_id=? AND status='ACTIVE'", Integer.class, id);
    }

    public Integer countAccountsByEmail(String address) {
        return db.queryForObject("SELECT COUNT(*) FROM accounts WHERE email=?", Integer.class, address);
    }

    public int insertProfileAudit(
        UUID id, UUID entityId, String event, UUID actorId, OffsetDateTime occurredAt, String reason
    ) {
        return db.update("INSERT INTO registration_audit(id,entity_id,event,actor_id,occurred_at,reason) VALUES(?,?,?,?,?,?)", id, entityId, event, actorId, occurredAt, reason);
    }
}
