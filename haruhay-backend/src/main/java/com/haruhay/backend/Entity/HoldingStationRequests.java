package com.haruhay.backend.Entity;

import jakarta.validation.constraints.*;
import java.util.UUID;

public final class HoldingStationRequests {
    private HoldingStationRequests() {}

    public record CreateItem(
        @NotNull UUID applicationId,
        @NotBlank @Size(max=50) String category,
        @NotBlank @Size(max=150) String description,
        @Size(max=100) String sender,
        @NotBlank @Pattern(regexp="Courier / sender|Visitor|Resident") String depositor,
        @Size(max=100) String tracking,
        @NotBlank @Pattern(regexp="A-[1-4]|B-[1-2]") String slot
    ) {}
    public record EditItem(
        @NotBlank @Size(max=150) String description,
        @NotBlank @Pattern(regexp="A-[1-4]|B-[1-2]") String slot
    ) {}
    public record ReleaseItem(
        @NotBlank @Size(max=100) String claimedBy,
        @NotBlank @Pattern(regexp="Owner|Authorized representative") String relationship,
        @NotBlank @Size(max=60) String idType,
        @NotBlank @Pattern(regexp="[A-Za-z0-9]{4}") String idLastFour,
        boolean verifiedId,
        boolean authorized,
        boolean signed,
        @Size(max=6) String pickupCode
    ) {
        @Override
        public String toString() {
            return "ReleaseItem[details redacted]";
        }
    }
    public record SearchInquiry(
        @NotBlank @Size(max=100) String visitorName,
        @NotBlank @Size(max=60) String idType,
        @NotBlank @Pattern(regexp="[A-Za-z0-9]{4}") String idLastFour,
        UUID applicationId,
        @Size(max=100) String tracking,
        @NotBlank @Size(max=100) String purpose
    ) {}
}
