package com.haruhay.backend.Service;

import com.haruhay.backend.error.FlowException;
import com.haruhay.backend.Repository.TenancyRepository;
import java.math.BigDecimal;
import java.time.Clock;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class TenancyService {
    public record AccessChanged(UUID accountId, UUID tenancyId, UUID propertyId) {}

    private final TenancyRepository repository;
    private final RoomAgreementService agreements;
    private final Clock clock;
    private final ApplicationEventPublisher events;

    public TenancyService(TenancyRepository repository, RoomAgreementService agreements, Clock clock, ApplicationEventPublisher events) {
        this.repository = repository;
        this.agreements=agreements;
        this.clock=clock;
        this.events=events;
    }

    public Map<String,Object> summary(String email, UUID tenancy) {
        var stay=ownerStay(email,tenancy);
        UUID application=id(stay,"application_id");
        stay.put("open_bills",repository.countUnpaidBills(application));
        stay.put("outstanding_balance",repository.sumOutstandingBalance(application));
        stay.put("unclaimed_packages",repository.countUnclaimedPackages(application));
        stay.put("open_repairs",repository.countOpenRepairs(application));
        stay.put("pending_visits",repository.countPendingVisits(tenancy));
        stay.put("ready_passes",repository.countReadyPasses(tenancy, now()));
        stay.put("guests_inside",repository.countGuestsInside(application));
        return stay;
    }

    @Transactional
    public Map<String,Object> moveOut(String email, UUID tenancy, String reason) {
        var stay=ownerStay(email,tenancy);
        lockRoom(id(stay,"room_id"));
        var locked=lockStay(tenancy);
        if ("MOVE_OUT".equals(locked.get("end_kind"))) return summary(email,tenancy);
        requireActive(locked);
        UUID owner=id(stay,"owner_id");
        OffsetDateTime effective=now();
        end(locked,owner,"MOVE_OUT",reason,effective);
        cancelProposals(tenancy,owner,"Tenancy ended");
        audit(tenancy,"TENANCY_ENDED",owner,effective,reason);
        events.publishEvent(new AccessChanged(id(locked,"account_id"),tenancy,id(stay,"property_id")));
        return summary(email,tenancy);
    }

    public List<Map<String,Object>> ownerTransfers(String email, UUID tenancy) {
        var stay=ownerStay(email,tenancy);
        return repository.listOwnerTransfers(id(stay,"application_id")).stream().map(this::withOffer).toList();
    }

    public List<Map<String,Object>> residentTransfers(String email) {
        return repository.listResidentTransfers(email).stream().map(this::withOffer).toList();
    }

    @Transactional
    public Map<String,Object> propose(String email, UUID source, UUID destination, long version, BigDecimal monthlyRent) {
        var stay=ownerStay(email,source);
        var room=lockRoom(destination);
        var locked=lockStay(source);
        requireActive(locked);
        if (destination.equals(id(stay,"room_id")) || !id(stay,"property_id").equals(id(room,"property_id")))
            throw new FlowException(400,"ROOM_MISMATCH","Choose a different room in the same property.");
        checkTermsVersion(room,version);
        checkCapacity(room);
        UUID owner=id(stay,"owner_id");
        cancelProposals(source,owner,"A newer transfer was proposed");
        UUID offer=agreements.transferOffer(id(stay,"application_id"),destination,owner,monthlyRent);
        UUID transfer=UUID.randomUUID();
        repository.insertTransfer(transfer, source, offer);
        audit(transfer,"ROOM_TRANSFER_PROPOSED",owner,now(),null);
        return transfer(transfer);
    }

    @Transactional
    public Map<String,Object> accept(String email, UUID transfer) {
        var proposal=transferPointer(transfer);
        UUID source=id(proposal,"source_tenancy_id");
        UUID resident=id(repository.findVerifiedAccount(email),"id");
        if (!resident.equals(id(repository.findStay(source),"account_id"))) throw missing();
        var room=lockRoom(id(proposal,"destination_room_id"));
        var stay=lockStay(source);
        var latest=transferPointer(transfer);
        if ("COMPLETED".equals(latest.get("status"))) return transfer(transfer);
        requireActive(stay);
        requireOpen(latest);
        checkTermsVersion(room,((Number)latest.get("room_version")).longValue());
        if ("PROPOSED".equals(latest.get("status"))) {
            OffsetDateTime accepted=now();
            repository.acceptOffer(resident, accepted, id(latest,"offer_id"));
            repository.acceptTransfer(transfer);
            audit(transfer,"ROOM_TRANSFER_ACCEPTED",resident,accepted,null);
        }
        return transfer(transfer);
    }

    @Transactional
    public Map<String,Object> complete(String email, UUID source, UUID transfer) {
        var stay=ownerStay(email,source);
        var pointer=transferPointer(transfer);
        if (!source.equals(id(pointer,"source_tenancy_id"))) throw missing();
        UUID oldRoom=id(stay,"room_id"), destination=id(pointer,"destination_room_id");
        // Both rooms use the same capacity locks as invitations and approvals.
        boolean oldFirst=oldRoom.compareTo(destination)<0;
        if (oldFirst) lockRoom(oldRoom);
        var newRoom=lockRoom(destination);
        if (!oldFirst) lockRoom(oldRoom);
        var locked=lockStay(source);
        var proposal=transferPointer(transfer);
        if ("COMPLETED".equals(proposal.get("status"))) return transfer(transfer);
        requireActive(locked);
        if (!"ACCEPTED".equals(proposal.get("status")))
            throw new FlowException(409,"TRANSFER_NOT_ACCEPTED","The resident must accept the latest transfer terms first.");
        checkTermsVersion(newRoom,((Number)proposal.get("room_version")).longValue());
        checkCapacity(newRoom);
        UUID owner=id(stay,"owner_id"), reservation=UUID.randomUUID(), next=UUID.randomUUID();
        OffsetDateTime effective=now();
        end(locked,owner,"TRANSFER","Moved to "+newRoom.get("label"),effective);
        repository.insertTransferReservation(reservation, destination, owner, effective, owner, effective);
        repository.insertDestinationTenancy(next, reservation, id(stay,"application_id"), id(stay,"account_id"), destination, effective, owner, id(proposal,"offer_id"));
        repository.completeTransfer(next, effective, owner, transfer);
        audit(transfer,"ROOM_TRANSFER_COMPLETED",owner,effective,stay.get("room_label")+" → "+newRoom.get("label"));
        events.publishEvent(new AccessChanged(id(locked,"account_id"),source,id(stay,"property_id")));
        return transfer(transfer);
    }

    private void end(Map<String,Object> stay, UUID owner, String kind, String reason, OffsetDateTime effective) {
        repository.endStay(effective, owner, kind, reason, id(stay,"id"));
        repository.releaseReservation(effective, owner, reason, id(stay,"reservation_id"));
    }

    private void cancelProposals(UUID tenancy, UUID owner, String reason) {
        var ids=repository.findOpenTransferIds(tenancy);
        for (UUID id : ids) {
            repository.cancelTransfer(id);
            audit(id,"ROOM_TRANSFER_CANCELLED",owner,now(),reason);
        }
    }

    private Map<String,Object> ownerStay(String email, UUID tenancy) {
        return repository.findOwnerStay(tenancy, email);
    }

    private Map<String,Object> lockRoom(UUID room) {
        return repository.lockRoom(room);
    }

    private Map<String,Object> lockStay(UUID stay) {
        return repository.lockStay(stay);
    }

    private Map<String,Object> transferPointer(UUID transfer) {
        return repository.findTransfer(transfer);
    }

    private Map<String,Object> transfer(UUID transfer) {
        return withOffer(transferPointer(transfer));
    }

    private Map<String,Object> withOffer(Map<String,Object> transfer) {
        transfer.put("offer",agreements.offer(id(transfer,"offer_id")));
        return transfer;
    }

    private void requireActive(Map<String,Object> stay) {
        if (!"ACTIVE".equals(stay.get("status")))
            throw new FlowException(409,"TENANCY_ENDED","This tenancy has ended. Refresh the resident record.");
    }

    private void requireOpen(Map<String,Object> proposal) {
        if (!List.of("PROPOSED","ACCEPTED").contains(proposal.get("status")))
            throw new FlowException(409,"TRANSFER_CLOSED","This proposal is closed. Review the latest transfer.");
    }

    private void checkTermsVersion(Map<String,Object> room, long version) {
        if (((Number)room.get("terms_version")).longValue()!=version)
            throw new FlowException(409,"ROOM_CHANGED","Room terms changed. The owner needs to propose the updated terms.");
    }

    private void checkCapacity(Map<String,Object> room) {
        UUID id=id(room,"id");
        int occupied=repository.countActiveStays(id);
        int held=repository.countHeldReservations(id);
        if (occupied+held>=((Number)room.get("capacity")).intValue())
            throw new FlowException(409,"ROOM_FULL","This room has no available place. Choose another room.");
    }

    private void audit(UUID id,String event,UUID actor,OffsetDateTime time,String reason) {
        repository.insertAudit(UUID.randomUUID(), id, event, actor, time, reason);
    }

    private FlowException missing() {
        return new FlowException(404,"NOT_FOUND","Tenancy or transfer not found.");
    }

    private UUID id(Map<String,Object> row,String column) {
        return UUID.fromString(row.get(column).toString());
    }

    private OffsetDateTime now() {
        return OffsetDateTime.ofInstant(clock.instant(),ZoneOffset.UTC);
    }
}
