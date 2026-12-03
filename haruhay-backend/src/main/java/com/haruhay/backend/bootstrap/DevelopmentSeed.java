package com.haruhay.backend.bootstrap;

import com.haruhay.backend.Repository.DevelopmentSeedRepository;
import java.nio.charset.StandardCharsets;
import java.time.OffsetDateTime;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.CommandLineRunner;
import org.springframework.context.annotation.Profile;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

/** Explicit local owner bootstrap; sample inventory is opt-in and never creates residents. */
@Component
@Profile("dev")
public class DevelopmentSeed implements CommandLineRunner {
    private final DevelopmentSeedRepository repository;
    private final PasswordEncoder passwords;
    private final String email,password,name;
    private final boolean sample;
    public DevelopmentSeed(DevelopmentSeedRepository repository,PasswordEncoder passwords,
            @Value("${haruhay.dev-owner-email}") String email,@Value("${haruhay.dev-owner-password}") String password,
            @Value("${haruhay.dev-owner-name:Property owner}") String name,@Value("${haruhay.dev-sample-data:false}") boolean sample) {
        this.repository = repository; this.passwords=passwords; this.email=email.trim().toLowerCase(java.util.Locale.ROOT); this.password=password; this.name=name; this.sample=sample;
    }
    @Override @Transactional public void run(String... args) {
        if(email.isBlank() && password.isBlank()) return;
        if(!email.matches("[^\\s@]+@[^\\s@]+\\.[^\\s@]+")) throw new IllegalStateException("Set DEV_OWNER_EMAIL to your own valid email address.");
        if (password.length()<12 || password.getBytes(StandardCharsets.UTF_8).length>72)
            throw new IllegalStateException("DEV_OWNER_PASSWORD must have at least 12 characters, at most 72 UTF-8 bytes.");
        if (repository.countAccountsByEmail(email)>0) return;
        UUID owner=UUID.randomUUID(), property=UUID.randomUUID();
        repository.insertOwner(owner, email, passwords.encode(password), name.trim(), "", OffsetDateTime.now());
        repository.insertBootstrapAudit(UUID.randomUUID(), owner, owner, OffsetDateTime.now(), "Explicit local owner credentials");
        if(!sample) return;
        repository.insertSampleProperty(property, owner, "LOCAL SAMPLE — Haruhay House");
        repository.insertPrivateRoom(UUID.randomUUID(), property, "101 (private)");
        repository.insertSharedRoom(UUID.randomUUID(), property, "102 (shared)");
        repository.insertSampleAudit(UUID.randomUUID(), property, owner, OffsetDateTime.now(), "Explicit dev profile; isolated sample records");
    }
}
