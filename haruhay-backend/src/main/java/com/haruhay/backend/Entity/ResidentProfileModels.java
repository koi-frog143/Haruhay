package com.haruhay.backend.Entity;

import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

public final class ResidentProfileModels {
    private ResidentProfileModels() {}

    public record Profile(@NotBlank @Size(max=100) String fullName,
                          @NotBlank @Pattern(regexp="[+()0-9 .-]{7,25}") String mobile,
                          @Size(max=40) String nickname) {}
    public record EmailRequest(@NotBlank @Email @Size(max=254) String email,
                               @NotBlank @Size(max=72) String currentPassword) {
        @Override public String toString() { return "EmailRequest[redacted]"; }
    }
    public record EmailVerification(@NotBlank @Pattern(regexp="[A-Za-z0-9_-]{43}") String token) {
        @Override public String toString() { return "EmailVerification[redacted]"; }
    }
}
