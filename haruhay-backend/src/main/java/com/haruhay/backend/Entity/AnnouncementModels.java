package com.haruhay.backend.Entity;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Positive;
import jakarta.validation.constraints.Size;
import java.time.OffsetDateTime;
import java.util.UUID;

public final class AnnouncementModels {
    private AnnouncementModels() {}

    public enum Category { GENERAL, MAINTENANCE, COMMUNITY }
    public record Content(@NotBlank @Size(max=150) String title, @NotNull Category category,
                          @NotBlank @Size(max=1000) String summary, @NotBlank @Size(max=2000) String message) {
        public Content trimmed() {
            return new Content(title.strip(),category,summary.strip(),message.strip());
        }
    }
    public record Create(@NotNull UUID requestId,@NotNull UUID propertyId,@NotNull @Valid Content content,boolean publish) {}
    public record Edit(@Positive long version,@NotNull @Valid Content content,boolean publish) {}
    public record Archive(@Positive long version) {}
    public record OwnerNotice(UUID id,UUID propertyId,String propertyName,String author,Content content,String status,
                              OffsetDateTime createdAt,OffsetDateTime updatedAt,OffsetDateTime publishedAt,
                              OffsetDateTime archivedAt,long version) {}
    public record ResidentSummary(UUID id,String propertyName,String title,Category category,String summary,OffsetDateTime publishedAt) {}
    public record ResidentDetail(ResidentSummary announcement,String message) {}
}
