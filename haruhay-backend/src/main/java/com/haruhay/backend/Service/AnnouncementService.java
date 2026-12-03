package com.haruhay.backend.Service;

import com.haruhay.backend.Entity.AnnouncementModels.*;
import com.haruhay.backend.Repository.AnnouncementRepository;
import com.haruhay.backend.error.FlowException;
import java.time.Clock;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.UUID;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class AnnouncementService {    private final AnnouncementRepository repository;
    private final Clock clock;

    public AnnouncementService(AnnouncementRepository repository,Clock clock) {
        this.repository = repository;
        this.clock=clock;
    }

    public List<OwnerNotice> ownerList(String email) {
        return repository.listOwnerNotices(email);
    }

    public OwnerNotice ownerDetail(String email,UUID id) {
        return ownerNotice(email,id);
    }

    @Transactional
    public OwnerNotice create(String email,Create request) {

        // The owner lock serializes retries that use the same client-generated ID.
        UUID author=repository.lockOwner(email).orElseThrow(this::missing);
        if (!repository.ownsProperty(request.propertyId(), author))
            throw new FlowException(404,"PROPERTY_NOT_FOUND","Choose a property you manage.");
        Content content=request.content().trimmed();
        var existing=repository.findOwnerNotice(email, request.requestId());
        if (existing.isPresent()) {
            var saved=existing.get();
            if (!saved.propertyId().equals(request.propertyId()) || !saved.content().equals(content) ||
                    (saved.publishedAt()!=null)!=request.publish())
                throw new FlowException(409,"ANNOUNCEMENT_ALREADY_SAVED","This form already saved an announcement. Refresh the list to edit it.");
            return saved;
        }
        OffsetDateTime now=now();
        repository.insertNotice(request.requestId(), request.propertyId(), author, content.title(), content.category().name(), content.summary(), content.message(), request.publish()?"PUBLISHED":"DRAFT", now, now, request.publish()?now:null);
        return ownerNotice(email,request.requestId());
    }

    @Transactional
    public OwnerNotice edit(String email,UUID id,Edit request) {

        var notice=ownerNotice(email,id);
        if ("ARCHIVED".equals(notice.status()))
            throw new FlowException(409,"ANNOUNCEMENT_ARCHIVED","This announcement is archived.");
        var content=request.content().trimmed();
        OffsetDateTime now=now();
        OffsetDateTime published=notice.publishedAt()==null && request.publish()?now:notice.publishedAt();
        requireUpdated(repository.updateNotice(content.title(), content.category().name(), content.summary(), content.message(), published==null?"DRAFT":"PUBLISHED", published, now, id, request.version(), email));
        return ownerNotice(email,id);
    }

    @Transactional
    public OwnerNotice archive(String email,UUID id,Archive request) {

        var notice=ownerNotice(email,id);
        if ("ARCHIVED".equals(notice.status())) return notice;
        OffsetDateTime now=now();
        int changed=repository.archiveNotice(now, now, id, request.version(), email);
        var current=ownerNotice(email,id);
        if (!"ARCHIVED".equals(current.status())) requireUpdated(changed);
        return current;
    }

    public List<ResidentSummary> residentList(String email) {
        return repository.listPublishedNotices(email);
    }

    public ResidentDetail residentDetail(String email,UUID id) {
        return repository.findPublishedNotice(email, id).orElseThrow(this::missing);
    }

    private OwnerNotice ownerNotice(String email,UUID id) {
        return repository.findOwnerNotice(email, id).orElseThrow(this::missing);
    }

    private void requireUpdated(int count) {
        if (count!=1) throw new FlowException(409,"ANNOUNCEMENT_CHANGED","This announcement changed. Refresh the list and reopen it.");
    }

    private FlowException missing() {
        return new FlowException(404,"ANNOUNCEMENT_NOT_FOUND","This announcement is unavailable.");
    }

    private OffsetDateTime now() {
        return clock.instant().atOffset(ZoneOffset.UTC);
    }
}
