package com.haruhay.backend.Entity;

import jakarta.validation.constraints.*;

public final class PropertySettingsModels {
    private PropertySettingsModels() {}

    public record Details(@NotBlank @Size(max=160) String name,@NotNull @Size(max=200) String contact,
                          @NotNull @Size(max=1000) String amenities,@NotNull @Size(max=2000) String houseRules) {
        public Details normalized() { return new Details(name.strip(),contact.strip(),amenities.strip(),houseRules.strip()); }
    }
    public record Billing(@NotNull @Min(1) @Max(28) Integer dueDay,@NotNull @Min(0) @Max(30) Integer graceDays,
                          Boolean automaticEnabled,@Min(1) @Max(28) Integer postingDay) {}
    public record Records(@Min(1) @Max(3650) Integer retentionDays) {}
    public record Settings(Details details,Billing billing,NotificationPreferences notifications,Records records) {}
}
