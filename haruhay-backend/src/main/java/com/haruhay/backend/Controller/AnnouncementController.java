package com.haruhay.backend.Controller;

import com.haruhay.backend.Entity.AnnouncementModels.*;
import com.haruhay.backend.Service.AnnouncementService;
import jakarta.validation.Valid;
import java.security.Principal;
import java.util.List;
import java.util.UUID;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api")
public class AnnouncementController {
    private final AnnouncementService announcements;

    public AnnouncementController(AnnouncementService announcements) {
        this.announcements = announcements;
    }

    @GetMapping("/owner/announcements")
    public List<OwnerNotice> ownerList(Principal user) {
        return announcements.ownerList(user.getName());
    }

    @GetMapping("/owner/announcements/{id}")
    public OwnerNotice ownerDetail(Principal user, @PathVariable UUID id) {
        return announcements.ownerDetail(user.getName(), id);
    }

    @PostMapping("/owner/announcements")
    public OwnerNotice create(Principal user, @Valid @RequestBody Create request) {
        return announcements.create(user.getName(), request);
    }

    @PutMapping("/owner/announcements/{id}")
    public OwnerNotice edit(Principal user, @PathVariable UUID id, @Valid @RequestBody Edit request) {
        return announcements.edit(user.getName(), id, request);
    }

    @PostMapping("/owner/announcements/{id}/archive")
    public OwnerNotice archive(Principal user, @PathVariable UUID id, @Valid @RequestBody Archive request) {
        return announcements.archive(user.getName(), id, request);
    }

    @GetMapping("/resident/announcements")
    public List<ResidentSummary> residentList(Principal user) {
        return announcements.residentList(user.getName());
    }

    @GetMapping("/resident/announcements/{id}")
    public ResidentDetail residentDetail(Principal user, @PathVariable UUID id) {
        return announcements.residentDetail(user.getName(), id);
    }
}
