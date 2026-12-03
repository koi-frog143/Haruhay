package com.haruhay.backend.Repository;

import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

@Repository
public class AuthenticationRepository {
    public record Credentials(UUID accountId, String email, String passwordHash, String role, long version) {
        @Override public String toString() { return "Credentials[redacted]"; }
    }

    private final JdbcTemplate db;

    public AuthenticationRepository(JdbcTemplate db) {
        this.db = db;
    }

    public Optional<Credentials> findCredentials(String email) {
        return db.query("SELECT id,email,password_hash,role,credential_version FROM accounts WHERE email=?",
            (row, index) -> new Credentials(row.getObject("id", UUID.class), row.getString("email"),
                row.getString("password_hash"), row.getString("role"), row.getLong("credential_version")), email)
            .stream().findFirst();
    }

    public boolean hasActiveStay(String email) {
        return db.queryForObject("""
            SELECT COUNT(*) FROM tenancies t JOIN accounts a ON a.id=t.account_id
            WHERE a.email=? AND t.status='ACTIVE'
            """, Integer.class, email) > 0;
    }

    public boolean canUseLogbook(String email) {
        return db.queryForObject("""
            SELECT count(*) FROM accounts a WHERE a.email=? AND (a.role='OWNER' OR
            EXISTS(SELECT 1 FROM property_guard_assignments g WHERE g.account_id=a.id AND g.enabled=TRUE) OR
            (EXISTS(SELECT 1 FROM tenancies t WHERE t.account_id=a.id AND t.status='ACTIVE')
              AND NOT EXISTS(SELECT 1 FROM property_guard_assignments g WHERE g.account_id=a.id)
              AND NOT EXISTS(SELECT 1 FROM maintenance_staff s WHERE s.account_id=a.id)))
            """, Integer.class, email) > 0;
    }

    public boolean sessionIsCurrent(UUID accountId, String email, long credentialVersion) {
        return db.queryForObject("SELECT COUNT(*) FROM accounts WHERE id=? AND email=? AND credential_version=?",
            Integer.class, accountId, email, credentialVersion) > 0;
    }

    public Long findCredentialVersion(String email) {
        return db.queryForObject("SELECT credential_version FROM accounts WHERE email=?", Long.class, email);
    }
}
