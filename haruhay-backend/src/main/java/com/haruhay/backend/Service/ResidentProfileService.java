package com.haruhay.backend.Service;

import com.haruhay.backend.error.FlowException;
import com.haruhay.backend.Entity.ResidentProfileModels.*;
import com.haruhay.backend.Repository.ResidentProfileRepository;
import com.haruhay.backend.storage.PrivateImage;
import java.security.SecureRandom;
import java.time.Clock;
import java.time.Duration;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.Base64;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class ResidentProfileService {    private record PendingEmail(String address,OffsetDateTime expiresAt) {}

    private final ResidentProfileRepository repository;
    private final RegistrationService accounts;
    private final PasswordEncoder passwords;
    private final VerificationDelivery delivery;
    private final Clock clock;
    private final Duration ttl;
    private final SecureRandom random=new SecureRandom();

    public ResidentProfileService(ResidentProfileRepository repository,RegistrationService accounts,PasswordEncoder passwords,
            VerificationDelivery delivery,Clock clock,@Value("${haruhay.verification-ttl:24h}") Duration ttl) {
        this.repository = repository;
        this.accounts=accounts;
        this.passwords=passwords;
        this.delivery=delivery;
        this.clock=clock;
        this.ttl=ttl;
    }

    @Transactional
    public java.util.Optional<PrivateImage.Image> photo(String email) {
        UUID accountId = (UUID) activeAccount(email).get("id");
        return repository.findPhoto((row, index) -> new PrivateImage.Image(row.getString(1), row.getBytes(2)), accountId)
            .stream().findFirst();
    }

    @Transactional
    public Map<String,Object> save(String email, Profile profile, PrivateImage.Image image, boolean removePhoto) {
        if (profile.mobile().replaceAll("[^0-9]","").length()<7)
            throw new FlowException(400,"MOBILE_INVALID","Enter a valid mobile number.");
        UUID account=(UUID)activeAccount(email).get("id");
        String nickname=profile.nickname()==null?null:profile.nickname().strip();
        if (nickname!=null && nickname.codePoints().anyMatch(Character::isISOControl))
            throw new FlowException(400,"NICKNAME_INVALID","Enter a nickname on one line.");
        repository.updateProfile(profile.fullName().strip(), profile.mobile().strip(), nickname!=null, nickname==null||nickname.isEmpty()?null:nickname, account);
        if (image!=null || removePhoto) repository.deletePhoto(account);
        if (image!=null) repository.insertPhoto(account, UUID.randomUUID(), image.type(), image.data());
        audit(account,"PROFILE_UPDATED",null);
        return accounts.account(email);
    }

    @Transactional
    public Map<String,String> requestEmail(String email,EmailRequest request) {
        var account=activeAccount(email);
        if (!passwords.matches(request.currentPassword(),account.get("password_hash").toString()))
            throw new FlowException(400,"PASSWORD_MISMATCH","Enter your current password.");
        String address=request.email().strip().toLowerCase(Locale.ROOT);
        requireAvailable(address);
        UUID id=(UUID)account.get("id");
        byte[] secret=new byte[32];
        random.nextBytes(secret);
        String token=Base64.getUrlEncoder().withoutPadding().encodeToString(secret);
        repository.deleteEmailChange(id);
        repository.insertEmailChange(id, address, RegistrationService.hash(token), now().plus(ttl));
        return Map.of("delivery",delivery.deliverEmailChange(id,address,token));
    }

    @Transactional
    public Map<String,String> verify(String email,EmailVerification request) {
        String hash=RegistrationService.hash(request.token());
        UUID account=repository.findAccountByEmailChangeHash(hash).stream().findFirst().orElseThrow(this::invalidLink);
        var identity=repository.lockAccountEmail(account);
        String current=identity.get("email").toString();
        if (email==null || !current.equals(email))
            throw new FlowException(403,"EMAIL_SIGN_IN","Sign in with your current email address, then open this link again.");
        var change=repository.findPendingEmailChange((row,index)->new PendingEmail(row.getString(1),row.getObject(2,OffsetDateTime.class)), account, hash)
            .stream().findFirst().orElseThrow(this::invalidLink);
        if (!change.expiresAt().isAfter(now())) throw invalidLink();
        String address=change.address();
        requireAvailable(address);
        try {
            repository.updateVerifiedEmail(address, account);
        } catch (DuplicateKeyException conflict) {
            throw emailInUse();
        }
        repository.deleteEmailChange(account);
        repository.deletePasswordReset(account);
        audit(account,"SIGN_IN_EMAIL_CHANGED",current+" → "+address);
        return Map.of("message","Email updated. Sign in with your new email address.");
    }

    private Map<String,Object> activeAccount(String email) {
        var account=repository.lockAccountByEmail(email)
            .stream().findFirst().orElseThrow(()->new FlowException(403,"ACTIVE_STAY_REQUIRED","An active tenancy is required."));
        if (repository.countActiveStays(account.get("id"))==0)
            throw new FlowException(403,"ACTIVE_STAY_REQUIRED","An active tenancy is required.");
        return account;
    }

    private void requireAvailable(String address) {
        if (repository.countAccountsByEmail(address)>0) throw emailInUse();
    }

    private FlowException emailInUse() {
        return new FlowException(409,"EMAIL_IN_USE","This email is already in use.");
    }

    private FlowException invalidLink() {
        return new FlowException(410,"EMAIL_CHANGE_EXPIRED","This email change link is invalid, expired, or already used. Request a new link from your profile.");
    }

    private OffsetDateTime now() {
        return OffsetDateTime.ofInstant(clock.instant(),ZoneOffset.UTC);
    }

    private void audit(UUID account,String event,String reason) {
        repository.insertProfileAudit(UUID.randomUUID(), account, event, account, now(), reason);
    }
}
