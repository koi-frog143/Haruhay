package com.haruhay.backend.Service;

import com.haruhay.backend.Entity.HoldingStationRequests;
import com.haruhay.backend.Repository.HoldingStationRepository;
import com.haruhay.backend.error.FlowException;
import java.security.SecureRandom;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Clock;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class HoldingStationService {
    public record Changed(UUID owner, Long itemId) {}
    public record Item(
        long id, String code, String residentId, String propertyId, String residentName, String room,
        String category, String description, String sender, String depositor, String tracking,
        String slot, String received, String pin, String status, String claimed, List<String> history
    ) {}
    public record Inquiry(
        String id, String time, String name, String identity,
        String lookingFor, String purpose, String result
    ) {}
    public record InquiryResult(List<Item> matches, Inquiry inquiry) {}

    private static final ZoneId DISPLAY_ZONE = ZoneId.of("Asia/Manila");
    private static final DateTimeFormatter DATE_TIME = DateTimeFormatter.ofPattern("MMM d, yyyy '•' h:mm a", Locale.US).withZone(DISPLAY_ZONE);
    private static final DateTimeFormatter DATE = DateTimeFormatter.ofPattern("MMM d", Locale.US).withZone(DISPLAY_ZONE);

    private final HoldingStationRepository repository;
    private final Clock clock;
    private final ApplicationEventPublisher events;
    private final SecureRandom random = new SecureRandom();

    public HoldingStationService(HoldingStationRepository repository, Clock clock, ApplicationEventPublisher events) {
        this.repository = repository;
        this.clock = clock;
        this.events = events;
    }

    public List<Item> ownerItems(String email) {
        UUID ownerId = ownerId(email);
        return repository.listOwnerItems((row, index) -> item(row, false), ownerId);
    }

    public List<Item> residentItems(String email) {
        return repository.listResidentItems((row, index) -> item(row, true), email);
    }

    @Transactional
    public Item create(String email, HoldingStationRequests.CreateItem request) {
        UUID ownerId = ownerId(email);
        Map<String, Object> tenancy = activeTenancy(ownerId, request.applicationId());
        UUID tenancyId = (UUID) tenancy.get("tenancy_id");
        if (!repository.lockActiveTenancy(tenancyId)) {
            throw new FlowException(409, "HOLDING_STAY_CHANGED", "The resident's tenancy changed. Refresh the resident list before recording the package.");
        }
        lockOwner(ownerId);
        UUID propertyId = (UUID) tenancy.get("property_id");
        ensureSlotAvailable(propertyId, request.slot(), null);
        OffsetDateTime now = OffsetDateTime.now(clock);
        String pin = String.format(Locale.ROOT, "%06d", random.nextInt(1_000_000));
        long id = repository.insertItem(ownerId, propertyId, request.applicationId(), tenancyId,
            request.category().trim(), request.description().trim(), clean(request.sender()), request.depositor(),
            clean(request.tracking()), request.slot(), pin, now);
        transaction(id, ownerId, "RECEIVED", now, "Received for " + tenancy.get("full_name") + " • Shelf " + request.slot());
        return ownerItem(id, ownerId);
    }

    @Transactional
    public Item edit(String email, long id, HoldingStationRequests.EditItem request) {
        UUID ownerId = ownerId(email);
        lockOwner(ownerId);
        Map<String, Object> row = lockOwnedItem(ownerId, id);
        if ("DELETED".equals(row.get("status"))) throw notFound();
        if ("READY".equals(row.get("status"))) ensureSlotAvailable((UUID) row.get("property_id"), request.slot(), id);
        String oldDescription = (String) row.get("description");
        String oldSlot = (String) row.get("slot");
        String newDescription = request.description().trim();
        String newSlot = request.slot();
        if (!oldDescription.equals(newDescription) || !oldSlot.equals(newSlot)) {
            repository.updateItem(newDescription, newSlot, id, ownerId);
            String details = oldDescription.equals(newDescription) ? "" : "Description updated";
            if (!oldSlot.equals(newSlot)) details += (details.isEmpty() ? "" : "; ") + "Shelf changed from " + oldSlot + " to " + newSlot;
            transaction(id, ownerId, "UPDATED", OffsetDateTime.now(clock), details);
        }
        return ownerItem(id, ownerId);
    }

    @Transactional
    public Item release(String email, long id, HoldingStationRequests.ReleaseItem request) {
        UUID ownerId = ownerId(email);
        Map<String, Object> item = lockOwnedItem(ownerId, id);
        if ("DELETED".equals(item.get("status"))) throw notFound();
        if (!"READY".equals(item.get("status"))) throw new FlowException(409, "ITEM_NOT_READY", "This package has already been collected. Open Collection history to see the release.");
        if (request.pickupCode() != null && !request.pickupCode().isEmpty() && !request.pickupCode().equals(item.get("pickup_pin"))) {
            throw new FlowException(400, "INVALID_PICKUP_CODE", "The pickup code does not match this package.");
        }
        if (!request.verifiedId()) throw new FlowException(400, "ID_NOT_VERIFIED", "Confirm that the presented ID was checked before release.");
        if (!request.signed()) throw new FlowException(400, "RECEIPT_REQUIRED", "The claimant must confirm receipt.");
        if ("Authorized representative".equals(request.relationship()) && !request.authorized()) {
            throw new FlowException(400, "AUTHORIZATION_REQUIRED", "Confirm the resident's authorization before releasing to a representative.");
        }
        String claimant = request.claimedBy().trim();
        OffsetDateTime now = OffsetDateTime.now(clock);
        repository.releaseItem(now, claimant, request.relationship(), request.idType().trim(), request.idLastFour().toUpperCase(Locale.ROOT), id, ownerId);
        transaction(id, ownerId, "RELEASED", now,
            "Released to " + claimant + " (" + request.relationship() + "); " +
            request.idType().trim() + " ending " + request.idLastFour().toUpperCase(Locale.ROOT) + "; receipt confirmed");
        return ownerItem(id, ownerId);
    }

    @Transactional
    public void archive(String email, long id) {
        UUID ownerId = ownerId(email);
        Map<String, Object> item = lockOwnedItem(ownerId, id);
        if ("DELETED".equals(item.get("status"))) throw notFound();
        OffsetDateTime now = OffsetDateTime.now(clock);
        repository.archiveItem(id, ownerId);
        transaction(id, ownerId, "ARCHIVED", now, "Record archived; transaction history retained");
    }

    @Transactional
    public InquiryResult search(String email, HoldingStationRequests.SearchInquiry request) {
        UUID ownerId = ownerId(email);
        UUID applicationId = request.applicationId();
        String tracking = clean(request.tracking());
        if (applicationId == null && tracking.isEmpty()) throw new FlowException(400, "SEARCH_REQUIRED", "Enter a resident or tracking number.");
        List<Item> matches = repository.searchReadyItems(ownerId, applicationId, tracking,
            (row, index) -> item(row, false));
        String lookingFor = applicationId == null ? tracking : repository.findResidentNames(applicationId, ownerId).stream().findFirst().orElseThrow(
                ()->new FlowException(404,"RESIDENT_NOT_FOUND","Choose a resident record in a property you own."));
        if (!tracking.isEmpty() && applicationId != null) lookingFor += " • " + tracking;
        String result = matches.size() + " match" + (matches.size() == 1 ? "" : "es");
        OffsetDateTime now = OffsetDateTime.now(clock);
        UUID inquiryId = UUID.randomUUID();
        repository.insertInquiry(inquiryId, ownerId, ownerId, request.visitorName().trim(), request.idType().trim(), request.idLastFour().toUpperCase(Locale.ROOT), lookingFor, request.purpose().trim(), result, now);
        events.publishEvent(new Changed(ownerId, null));
        return new InquiryResult(matches, inquiry(inquiryId, now, request.visitorName().trim(),
            request.idType().trim(), request.idLastFour(), lookingFor, request.purpose().trim(), result));
    }

    public List<Inquiry> inquiries(String email) {
        UUID ownerId = ownerId(email);
        return repository.listInquiries((rs, row) -> inquiry(rs), ownerId);
    }

    private Item item(ResultSet rs, boolean includePin) throws SQLException {
        long id = rs.getLong("id");
        String status = rs.getString("status");
        OffsetDateTime received = rs.getObject("received_at", OffsetDateTime.class);
        OffsetDateTime claimedAt = rs.getObject("claimed_at", OffsetDateTime.class);
        return new Item(id, code(id), rs.getObject("application_id").toString(), rs.getObject("property_id").toString(),
            rs.getString("resident_name"), rs.getString("room"), rs.getString("category"),
            rs.getString("description"), rs.getString("sender"), rs.getString("depositor"),
            rs.getString("tracking"), rs.getString("slot"), DATE_TIME.format(received),
            includePin && "READY".equals(status) ? rs.getString("pickup_pin") : null,
            "READY".equals(status) ? "Ready" : "Claimed",
            claimedAt == null ? null : DATE.format(claimedAt), history(id));
    }

    private Item ownerItem(long id, UUID ownerId) {
        return repository.findOwnerItem((row, index) -> item(row, false), id, ownerId).stream().findFirst().orElseThrow(this::notFound);
    }

    private Map<String, Object> lockOwnedItem(UUID ownerId, long id) {
        return repository.lockOwnedItem(id, ownerId).orElseThrow(this::notFound);
    }

    private Map<String, Object> activeTenancy(UUID ownerId, UUID applicationId) {
        return repository.findActiveTenancy((rs, row) -> Map.<String, Object>of( "tenancy_id", rs.getObject("tenancy_id", UUID.class), "account_id", rs.getObject("account_id", UUID.class), "property_id", rs.getObject("property_id", UUID.class), "application_id", rs.getObject("application_id", UUID.class), "full_name", rs.getString("full_name") ), applicationId, ownerId).stream().findFirst()
            .orElseThrow(() -> new FlowException(404, "RESIDENT_NOT_FOUND", "Choose an active resident in a property you own."));
    }

    private void ensureSlotAvailable(UUID propertyId, String slot, Long exceptId) {
        int occupied = exceptId == null
            ? repository.countOccupiedSlots(propertyId, slot)
            : repository.countOtherOccupiedSlots(propertyId, slot, exceptId);
        if (occupied > 0) throw new FlowException(409, "SLOT_OCCUPIED", "Choose an available storage slot.");
    }

    private void lockOwner(UUID ownerId) {
        repository.lockOwner(ownerId);
    }

    private UUID ownerId(String email) {
        return repository.findOwnerId(email);
    }

    private void transaction(long itemId, UUID actorId, String event, OffsetDateTime at, String details) {
        repository.insertItemTransaction(itemId, actorId, event, at, details);
        events.publishEvent(new Changed(actorId, itemId));
    }

    private List<String> history(long id) {
        return repository.listItemTransactions((rs, row) -> { String event = switch (rs.getString("event_type")) { case "RECEIVED" -> "Received"; case "UPDATED" -> "Record updated"; case "RELEASED" -> "Collected"; case "ARCHIVED" -> "Record archived"; default -> rs.getString("event_type"); }; OffsetDateTime at = rs.getObject("occurred_at", OffsetDateTime.class); String details = rs.getString("details"); return event + " • " + DATE_TIME.format(at) + (details.isEmpty() ? "" : " • " + details); }, id);
    }

    private Inquiry inquiry(ResultSet rs) throws SQLException {
        return inquiry(UUID.fromString(rs.getObject("id").toString()), rs.getObject("occurred_at", OffsetDateTime.class),
            rs.getString("visitor_name"), rs.getString("id_type"), rs.getString("id_last_four"),
            rs.getString("looking_for"), rs.getString("purpose"), rs.getString("result"));
    }

    private Inquiry inquiry(UUID id, OffsetDateTime at, String name, String idType, String lastFour,
                            String lookingFor, String purpose, String result) {
        return new Inquiry(id.toString(), DATE_TIME.format(at), name,
            idType + " ••••" + lastFour.toUpperCase(Locale.ROOT), lookingFor, purpose, result);
    }

    private static String code(long id) { return "HS-" + String.format(Locale.ROOT, "%04d", id); }
    private static String clean(String value) { return value == null ? "" : value.trim(); }
    private FlowException notFound() { return new FlowException(404, "NOT_FOUND", "Holding station record not found."); }
}
