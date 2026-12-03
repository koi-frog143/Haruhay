package com.haruhay.backend.Repository;

import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

@Repository
public class PasswordRecoveryRepository {
    private final JdbcTemplate db;

    public PasswordRecoveryRepository(JdbcTemplate db) {
        this.db = db;
    }

    public List<UUID> lockAccountByEmail(String email) {
        return db.queryForList("SELECT id FROM accounts WHERE email=? FOR UPDATE", UUID.class, email);
    }

    public int deleteReset(UUID id) {
        return db.update("DELETE FROM account_password_resets WHERE account_id=?", id);
    }

    public int insertReset(UUID accountId, String tokenHash, OffsetDateTime expiresAt) {
        return db.update("INSERT INTO account_password_resets(account_id,token_hash,expires_at) VALUES(?,?,?)", accountId, tokenHash, expiresAt);
    }

    public List<UUID> findAccountByResetHash(String hash) {
        return db.queryForList("SELECT account_id FROM account_password_resets WHERE token_hash=?", UUID.class, hash);
    }

    public List<UUID> lockAccount(UUID account) {
        return db.queryForList("SELECT id FROM accounts WHERE id=? FOR UPDATE", UUID.class, account);
    }

    public List<OffsetDateTime> findResetExpiry(UUID account, String hash) {
        return db.query("SELECT expires_at FROM account_password_resets WHERE account_id=? AND token_hash=?", (row,index)->row.getObject(1,OffsetDateTime.class), account, hash);
    }

    public int updateCredentials(String passwordHash, UUID account) {
        return db.update("UPDATE accounts SET password_hash=?,credential_version=credential_version+1 WHERE id=?", passwordHash, account);
    }

    public int deletePendingEmailChange(UUID account) {
        return db.update("DELETE FROM account_email_changes WHERE account_id=?", account);
    }

    public int insertPasswordResetAudit(UUID id, UUID entityId, UUID actorId, OffsetDateTime occurredAt) {
        return db.update("INSERT INTO registration_audit(id,entity_id,event,actor_id,occurred_at) VALUES(?,?,'PASSWORD_RESET',?,?)", id, entityId, actorId, occurredAt);
    }
}
