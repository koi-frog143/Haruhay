package com.haruhay.backend.Entity;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import java.time.OffsetDateTime;
import java.util.UUID;

public final class ResidentNotificationModels {
    private ResidentNotificationModels() {}

    public record Notice(String id,String type,UUID targetId,String title,String context,
                         OffsetDateTime createdAt,OffsetDateTime readAt) {}
    public record Count(long unread) {}
    public record Read(@NotBlank @Size(max=64) String id) {}
}
