package com.haruhay.backend.visitor;

import com.haruhay.backend.holding.HoldingStationService;
import com.haruhay.backend.registration.FlowException;
import jakarta.servlet.http.HttpSession;
import java.io.IOException;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.transaction.event.TransactionalEventListener;
import org.springframework.web.context.request.async.DeferredResult;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

@Component
public class VisitorUpdates {
    private record Stream(String email,long credentials,HttpSession session,SseEmitter emitter) {}
    private record Guest(UUID request, VisitorService.Scan link, DeferredResult<ResponseEntity<VisitorService.GuestPass>> result) {}
    private final Map<UUID,Stream> streams=new ConcurrentHashMap<>();
    private final Map<UUID,Guest> guests=new ConcurrentHashMap<>();
    private final JdbcTemplate db;
    private final VisitorService visits;

    public VisitorUpdates(JdbcTemplate db,VisitorService visits) {
        this.db=db;
        this.visits=visits;
    }

    synchronized SseEmitter stream(String email,HttpSession session) {
        if(streams.size()>=256 || streams.values().stream().filter(s->s.session().getId().equals(session.getId())).count()>=8)
            throw new FlowException(503,"VISITOR_STREAM_BUSY","Live updates are temporarily busy.");
        UUID id=UUID.randomUUID();
        var emitter=new SseEmitter(55_000L);
        long credentials=db.queryForObject("SELECT credential_version FROM accounts WHERE email=?",Long.class,email);
        streams.put(id,new Stream(email,credentials,session,emitter));
        emitter.onCompletion(()->streams.remove(id));
        emitter.onTimeout(()->streams.remove(id));
        emitter.onError(error->streams.remove(id));
        try { emitter.send(SseEmitter.event().name("ready").data("ready")); }
        catch(IOException error) { streams.remove(id); emitter.completeWithError(error); }
        return emitter;
    }

    synchronized DeferredResult<ResponseEntity<VisitorService.GuestPass>> guest(VisitorService.Scan link,String knownStatus) {
        var current=visits.guestPass(link);
        var result=new DeferredResult<ResponseEntity<VisitorService.GuestPass>>(22_000L);
        if(!current.status().equals(knownStatus) || !java.util.Set.of("PENDING","EXPECTED","CHECKED_IN").contains(current.status())) {
            result.setResult(response(current));
            return result;
        }
        UUID request=visits.guestRequest(link);
        if(guests.size()>=256 || guests.values().stream().filter(g->g.request().equals(request)).count()>=8)
            throw new FlowException(503,"GUEST_UPDATES_BUSY","Live updates are temporarily busy.");
        UUID id=UUID.randomUUID();
        var guest=new Guest(request,link,result);
        guests.put(id,guest);
        result.onCompletion(()->guests.remove(id));
        result.onTimeout(()->complete(id,guest));
        // Close the gap between the initial read and registration for a commit.
        try {
            var latest=visits.guestPass(link);
            if(!latest.equals(current))complete(id,guest);
        } catch(FlowException unavailable) {
            guests.remove(id);
            result.setErrorResult(unavailable);
        }
        return result;
    }

    private ResponseEntity<VisitorService.GuestPass> response(VisitorService.GuestPass pass) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(pass);
    }

    private void complete(UUID id,Guest guest) {
        if(!guests.remove(id,guest))return;
        try { guest.result().setResult(response(visits.guestPass(guest.link()))); }
        catch(FlowException unavailable) { guest.result().setErrorResult(unavailable); }
    }

    @TransactionalEventListener
    public void holdingChanged(HoldingStationService.Changed change) {
        streams.forEach((id,stream)->{
            try {
                stream.session().getCreationTime();
                if (db.queryForObject("""
                    SELECT COUNT(*) FROM accounts a WHERE a.email=? AND a.credential_version=? AND (
                        (a.role='OWNER' AND a.id=?)
                        OR (a.role='APPLICANT' AND EXISTS (
                            SELECT 1 FROM holding_items i JOIN tenancies t ON t.id=i.tenancy_id
                            WHERE i.id=? AND t.account_id=a.id AND (
                                t.status='ACTIVE' OR (t.end_kind='TRANSFER' AND EXISTS (
                                    SELECT 1 FROM tenancies next WHERE next.application_id=t.application_id AND next.status='ACTIVE'
                                ))
                            )
                        ))
                    )
                    """,Integer.class,stream.email(),stream.credentials(),change.owner(),change.itemId())>0)
                    stream.emitter().send(SseEmitter.event().name("holding").data("changed"));
            } catch(IOException | IllegalStateException closed) {
                streams.remove(id);
                stream.emitter().complete();
            }
        });
    }

    @TransactionalEventListener
    public void changed(VisitorService.Changed change) {
        guests.forEach((id,guest)->{if(guest.request().equals(change.request()))complete(id,guest);});
        streams.forEach((id,stream)->{
            try {
                stream.session().getCreationTime();
                if(db.queryForObject("""
                    SELECT COUNT(*) FROM accounts a WHERE a.email=? AND a.credential_version=? AND (
                        EXISTS(SELECT 1 FROM properties p WHERE p.id=? AND p.owner_id=a.id)
                        OR EXISTS(SELECT 1 FROM property_guard_assignments g WHERE g.property_id=? AND g.account_id=a.id AND g.enabled=TRUE)
                        OR (a.id=? AND EXISTS(SELECT 1 FROM tenancies t WHERE t.account_id=a.id AND t.status='ACTIVE'))
                    )
                    """,Integer.class,stream.email(),stream.credentials(),change.property(),change.property(),change.host())>0)
                    stream.emitter().send(SseEmitter.event().name("visitors").data("changed"));
            } catch(IOException | IllegalStateException closed) {
                streams.remove(id);
                stream.emitter().complete();
            }
        });
    }
}
