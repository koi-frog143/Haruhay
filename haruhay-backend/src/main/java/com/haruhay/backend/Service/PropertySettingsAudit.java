package com.haruhay.backend.Service;

import com.haruhay.backend.Repository.PropertySettingsAuditRepository;
import java.time.Clock;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.UUID;
import org.springframework.stereotype.Component;

@Component
public class PropertySettingsAudit {
    public enum Action {
        PROPERTY_DETAILS("Property details updated"),
        BILLING_RULES("Billing defaults updated"),
        NOTIFICATIONS("Notification preferences updated"),
        RETENTION("Retention policy updated"),
        GUARD_CREATED("Guard account created"),
        GUARD_UPDATED("Guard access updated"),
        VISITOR_POLICY("Visitor approval updated"),
        TECHNICIAN_CREATED("Technician account created"),
        TECHNICIAN_UPDATED("Technician access updated");

        final String label;
        Action(String label) { this.label=label; }
    }

    public record Entry(UUID id,String action,String actor,OffsetDateTime occurredAt,String details) {}

    private static final String PREFIX="PROPERTY-SETTINGS-";
    private final PropertySettingsAuditRepository repository;
    private final Clock clock;

    public PropertySettingsAudit(PropertySettingsAuditRepository repository,Clock clock) {
        this.repository = repository;
        this.clock=clock;
    }

    public void record(UUID property,UUID actor,Action action,String details) {
        repository.insertAudit(UUID.randomUUID(), property, PREFIX+action.name(), actor, clock.instant().atOffset(ZoneOffset.UTC), details);
    }

    List<Entry> history(UUID property) {
        return repository.listAuditHistory((row,index)->new Entry(row.getObject("id",UUID.class), Action.valueOf(row.getString("event").substring(PREFIX.length())).label,row.getString("actor"), row.getObject("occurred_at",OffsetDateTime.class),row.getString("reason")), property, PREFIX+"%");
    }
}
