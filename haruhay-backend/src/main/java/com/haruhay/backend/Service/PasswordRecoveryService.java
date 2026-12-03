package com.haruhay.backend.Service;

import com.haruhay.backend.error.FlowException;
import com.haruhay.backend.Repository.PasswordRecoveryRepository;
import java.security.SecureRandom;
import java.time.Clock;
import java.time.Duration;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.Base64;
import java.util.UUID;
import java.util.regex.Pattern;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class PasswordRecoveryService {
    private static final Pattern TOKEN_FORMAT=Pattern.compile("[A-Za-z0-9_-]{43}");
    private final SecureRandom random=new SecureRandom();
    private final PasswordRecoveryRepository repository;
    private final PasswordEncoder passwords;
    private final VerificationDelivery delivery;
    private final Clock clock;
    private final Duration ttl;

    public PasswordRecoveryService(PasswordRecoveryRepository repository,PasswordEncoder passwords,VerificationDelivery delivery,Clock clock,
            @Value("${haruhay.password-reset-ttl:30m}") Duration ttl) {
        this.repository = repository;
        this.passwords=passwords;
        this.delivery=delivery;
        this.clock=clock;
        this.ttl=ttl;
        if (ttl.isNegative() || ttl.isZero()) throw new IllegalArgumentException("Password reset lifetime must be positive.");
    }

    @Transactional
    public void issue(String email) {
        var account=repository.lockAccountByEmail(email)
            .stream().findFirst();
        if (account.isEmpty()) return;
        UUID id=account.get();
        byte[] secret=new byte[32];
        random.nextBytes(secret);
        String token=Base64.getUrlEncoder().withoutPadding().encodeToString(secret);
        repository.deleteReset(id);
        repository.insertReset(id, RegistrationService.hash(token), now().plus(ttl));
        // Delivery failure rolls back replacement, leaving any existing link available.
        delivery.deliverPasswordReset(id,email,token);
    }

    @Transactional
    public void complete(String token,String password,String confirmation) {
        if (token==null || !TOKEN_FORMAT.matcher(token).matches()) throw unusableLink();
        RegistrationService.requirePassword(password);
        if (!password.equals(confirmation))
            throw new FlowException(400,"PASSWORD_CONFIRMATION","Enter the same password in both fields.");
        String hash=RegistrationService.hash(token);
        UUID account=repository.findAccountByResetHash(hash)
            .stream().findFirst().orElseThrow(this::unusableLink);

        // Issuance, email changes, and redemption use the same account lock.
        if (repository.lockAccount(account).isEmpty())
            throw unusableLink();
        OffsetDateTime expires=repository.findResetExpiry(account, hash).stream().findFirst().orElseThrow(this::unusableLink);
        if (!expires.isAfter(now())) throw unusableLink();

        repository.updateCredentials(passwords.encode(password), account);
        repository.deleteReset(account);
        repository.deletePendingEmailChange(account);
        repository.insertPasswordResetAudit(UUID.randomUUID(), account, account, now());
    }

    private OffsetDateTime now() { return clock.instant().atOffset(ZoneOffset.UTC); }

    private FlowException unusableLink() {
        return new FlowException(410,"PASSWORD_RESET_UNAVAILABLE","This reset link is invalid, expired, or already used. Request a new link.");
    }
}
