package com.haruhay.backend.Controller;

import com.haruhay.backend.Entity.NotificationPreferences;
import com.haruhay.backend.Service.MonthlyBillingService.ScheduleStatus;
import com.haruhay.backend.Entity.PropertySettingsModels.*;
import com.haruhay.backend.Service.PropertySettingsAudit.Entry;
import com.haruhay.backend.Service.PropertySettingsService;
import jakarta.validation.Valid;
import java.security.Principal;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/owner/properties/{property}/settings")
public class PropertySettingsController {
    private final PropertySettingsService settings;

    public PropertySettingsController(PropertySettingsService settings) {
        this.settings = settings;
    }

    @GetMapping
    public Settings get(Principal owner, @PathVariable UUID property) {
        return settings.get(owner.getName(), property);
    }

    @PutMapping("/details")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void details(Principal owner, @PathVariable UUID property, @Valid @RequestBody Details request) {
        settings.details(owner.getName(), property, request);
    }

    @PutMapping("/billing")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void billing(Principal owner, @PathVariable UUID property, @Valid @RequestBody Billing request) {
        settings.billing(owner.getName(), property, request);
    }

    @GetMapping("/billing/runs")
    public ScheduleStatus billingRuns(Principal owner, @PathVariable UUID property) {
        return settings.billingRuns(owner.getName(), property);
    }

    @PutMapping("/notifications")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void notifications(Principal owner, @PathVariable UUID property,
            @Valid @RequestBody NotificationPreferences request) {
        settings.notifications(owner.getName(), property, request);
    }

    @PutMapping("/records")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void records(Principal owner, @PathVariable UUID property, @Valid @RequestBody Records request) {
        settings.records(owner.getName(), property, request);
    }

    @GetMapping("/history")
    public List<Entry> history(Principal owner, @PathVariable UUID property) {
        return settings.history(owner.getName(), property);
    }
}
