package com.haruhay.backend.Service;

import com.haruhay.backend.Entity.NotificationPreferences;
import com.haruhay.backend.Entity.ResidentNotificationModels.*;
import com.haruhay.backend.Repository.ResidentNotificationRepository;
import com.haruhay.backend.error.FlowException;
import java.time.Clock;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.UUID;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class ResidentNotificationService {
    private final ResidentNotificationRepository repository;
    private final Clock clock;

    public ResidentNotificationService(ResidentNotificationRepository repository,Clock clock) {
        this.repository = repository;
        this.clock=clock;
    }

    public List<Notice> list(String email,boolean staff) {
        return repository.listInbox(accountId(email, staff, false), staff);
    }

    public Count count(String email,boolean staff) {
        return new Count(repository.countUnread(accountId(email, staff, false), staff));
    }

    public NotificationPreferences preferences(String email) {
        return repository.findPreferences(resident(email, false));
    }

    @Transactional
    public void savePreferences(String email,NotificationPreferences request) {
        UUID resident=resident(email,true);
        repository.updatePreferences(request.announcements(), request.maintenance(), request.payments(), resident);
    }

    @Transactional
    public void read(String email,boolean staff,Read request) {
        UUID recipient = accountId(email, staff, true);
        var notice = repository.findInboxNotice(recipient, staff, request.id())
            .orElseThrow(() -> new FlowException(404, "NOTIFICATION_NOT_FOUND", "This notification is unavailable."));
        if (notice.readAt()==null) mark(recipient,List.of(notice));
    }

    @Transactional
    public void readAll(String email,boolean staff) {
        UUID recipient = accountId(email, staff, true);
        mark(recipient, repository.listUnread(recipient, staff));
    }

    private UUID accountId(String email, boolean staff, boolean lock) {
        if (!staff) return resident(email, lock);
        return repository.findStaffAccount(email, lock)
            .orElseThrow(() -> new FlowException(403, "STAFF_REQUIRED", "Property staff access is required."));
    }

    private UUID resident(String email,boolean lock) {
        // Serialize updates to this account's read state across devices.
        return repository.findResidentAccount(email, lock)
            .orElseThrow(() -> new FlowException(403, "ACTIVE_STAY_REQUIRED", "An active resident stay is required."));
    }

    private void mark(UUID resident,List<Notice> notices) {
        OffsetDateTime at=clock.instant().atOffset(ZoneOffset.UTC);
        var maintenance=notices.stream().filter(notice->"MAINTENANCE".equals(notice.type()))
            .map(notice->new Object[]{at,resident,UUID.fromString(notice.id().substring("maintenance:".length()))}).toList();
        var other=notices.stream().filter(notice->!"MAINTENANCE".equals(notice.type()))
            .map(notice->new Object[]{resident,notice.id(),at}).toList();
        if (!maintenance.isEmpty()) repository.markMaintenanceRead(maintenance);
        if (!other.isEmpty()) repository.insertNoticeReads(other);
    }
}
