package com.haruhay.backend.Service;

import com.haruhay.backend.Entity.NotificationPreferences;
import com.haruhay.backend.error.FlowException;
import com.haruhay.backend.Entity.PropertySettingsModels.*;
import com.haruhay.backend.Repository.PropertySettingsRepository;
import com.haruhay.backend.Service.PropertySettingsAudit.Action;
import java.util.List;
import java.util.UUID;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class PropertySettingsService {    private record Owned(UUID owner,Settings settings) {}

    private final PropertySettingsRepository repository;
    private final PropertySettingsAudit audit;
    private final MonthlyBillingService monthlyBilling;

    public PropertySettingsService(PropertySettingsRepository repository,PropertySettingsAudit audit,MonthlyBillingService monthlyBilling) {
        this.repository = repository;
        this.audit=audit;
        this.monthlyBilling=monthlyBilling;
    }

    public Settings get(String email,UUID property) {
        return owned(email,property,false).settings();
    }

    @Transactional
    public void details(String email,UUID property,Details request) {
        var current=owned(email,property,true);
        var details=request.normalized();
        if (current.settings().details().equals(details)) return;
        repository.updateDetails(details.name(), details.contact(), details.amenities(), details.houseRules(), property);
        audit.record(property,current.owner(),Action.PROPERTY_DETAILS,"Saved property name, contact, amenities and house rules.");
    }

    @Transactional
    public void billing(String email,UUID property,Billing request) {
        var current=owned(email,property,true);
        var before=current.settings().billing();
        var updated=new Billing(request.dueDay(),request.graceDays(),request.automaticEnabled()==null?before.automaticEnabled():request.automaticEnabled(),
            request.postingDay()==null?before.postingDay():request.postingDay());
        if (before.equals(updated)) return;
        boolean scheduleChanged=!before.automaticEnabled().equals(updated.automaticEnabled()) || !before.postingDay().equals(updated.postingDay());
        repository.updateBilling(updated.dueDay(), updated.graceDays(), updated.automaticEnabled(), updated.postingDay(), scheduleChanged, scheduleChanged && updated.automaticEnabled()?monthlyBilling.firstPeriod(updated.postingDay()):null, property);
        audit.record(property,current.owner(),Action.BILLING_RULES,
            "Default due day "+updated.dueDay()+" · Grace period "+updated.graceDays()+" days · "+
                (updated.automaticEnabled()?"Automatic posting on day "+updated.postingDay():"Automatic posting off"));
    }

    public MonthlyBillingService.ScheduleStatus billingRuns(String email,UUID property) {
        return monthlyBilling.status(email,property);
    }

    @Transactional
    public void notifications(String email,UUID property,NotificationPreferences request) {
        var current=owned(email,property,true);
        if (current.settings().notifications().equals(request)) return;
        repository.updateNotifications(request.announcements(), request.maintenance(), request.payments(), property);
        audit.record(property,current.owner(),Action.NOTIFICATIONS,"Announcements "+state(request.announcements())+
            " · Maintenance "+state(request.maintenance())+" · Payment decisions "+state(request.payments()));
    }

    @Transactional
    public void records(String email,UUID property,Records request) {
        var current=owned(email,property,true);
        if (current.settings().records().equals(request)) return;
        repository.updateRetention(request.retentionDays(), property);
        audit.record(property,current.owner(),Action.RETENTION,request.retentionDays()==null?"Retention policy cleared."
            :"Recorded a "+request.retentionDays()+"-day retention policy.");
    }

    public List<PropertySettingsAudit.Entry> history(String email,UUID property) {
        owned(email,property,false);
        return audit.history(property);
    }

    private Owned owned(String email,UUID property,boolean lock) {
        return repository.findOwnedSettings((row,index)->new Owned(row.getObject("owner_id",UUID.class), new Settings(new Details(row.getString("name"),row.getString("contact_details"),row.getString("amenities"), row.getString("property_house_rules")),new Billing(row.getInt("billing_due_day"),row.getInt("billing_grace_days"), row.getBoolean("auto_billing_enabled"),row.getInt("auto_billing_posting_day")), NotificationPreferences.read(row),new Records(row.getObject("retention_days",Integer.class)))), property, email, lock).stream().findFirst()
            .orElseThrow(()->new FlowException(404,"SETTINGS_PROPERTY_NOT_FOUND","Choose a property you manage."));
    }

    private String state(boolean enabled) { return enabled?"on":"off"; }
}
