package com.haruhay.backend.Controller;

import com.haruhay.backend.Entity.NotificationPreferences;
import com.haruhay.backend.Entity.ResidentNotificationModels.*;
import com.haruhay.backend.Service.ResidentNotificationService;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import java.security.Principal;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api")
public class ResidentNotificationController {
    private final ResidentNotificationService notifications;

    public ResidentNotificationController(ResidentNotificationService notifications) {
        this.notifications = notifications;
    }

    @GetMapping({"/resident/notifications", "/logbook/notifications"})
    public List<Notice> list(Principal user, HttpServletRequest request) {
        return notifications.list(user.getName(), staffInbox(request));
    }

    @GetMapping({"/resident/notifications/unread-count", "/logbook/notifications/unread-count"})
    public Count count(Principal user, HttpServletRequest request) {
        return notifications.count(user.getName(), staffInbox(request));
    }

    @GetMapping("/resident/notifications/preferences")
    public NotificationPreferences preferences(Principal user) {
        return notifications.preferences(user.getName());
    }

    @PutMapping("/resident/notifications/preferences")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void savePreferences(Principal user, @Valid @RequestBody NotificationPreferences request) {
        notifications.savePreferences(user.getName(), request);
    }

    @PostMapping({"/resident/notifications/read", "/logbook/notifications/read"})
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void read(Principal user, HttpServletRequest route, @Valid @RequestBody Read request) {
        notifications.read(user.getName(), staffInbox(route), request);
    }

    @PostMapping({"/resident/notifications/read-all", "/logbook/notifications/read-all"})
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void readAll(Principal user, HttpServletRequest request) {
        notifications.readAll(user.getName(), staffInbox(request));
    }

    private boolean staffInbox(HttpServletRequest request) {
        return request.getRequestURI().contains("/logbook/notifications");
    }
}
