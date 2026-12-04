package com.haruhay.backend.Service;

import com.haruhay.backend.error.FlowException;
import com.haruhay.backend.Repository.AuthenticationRepository;
import com.haruhay.backend.Repository.VisitorUpdateRepository;
import jakarta.servlet.http.HttpSession;
import java.io.IOException;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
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
    private final VisitorUpdateRepository repository;
    private final AuthenticationRepository authentication;
    private final VisitorService visits;

    public VisitorUpdates(VisitorUpdateRepository repository, AuthenticationRepository authentication, VisitorService visits) {
        this.repository = repository;
        this.authentication = authentication;
        this.visits=visits;
    }

    public synchronized SseEmitter stream(String email,HttpSession session) {
        if(streams.size()>=256 || streams.values().stream().filter(s->s.session().getId().equals(session.getId())).count()>=8)
            throw new FlowException(503,"VISITOR_STREAM_BUSY","Live updates are temporarily busy.");
        UUID id=UUID.randomUUID();
        var emitter=new SseEmitter(55_000L);
        long credentials=authentication.findCredentialVersion(email);
        streams.put(id,new Stream(email,credentials,session,emitter));
        emitter.onCompletion(()->streams.remove(id));
        emitter.onTimeout(()->streams.remove(id));
        emitter.onError(error->streams.remove(id));
        try { emitter.send(SseEmitter.event().name("ready").data("ready")); }
        catch(IOException error) { streams.remove(id); emitter.completeWithError(error); }
        return emitter;
    }

    public synchronized DeferredResult<ResponseEntity<VisitorService.GuestPass>> guest(VisitorService.Scan link,String knownStatus) {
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
    public void tenancyChanged(TenancyService.AccessChanged change) {
        if (!guests.isEmpty()) {
            var affected = Set.copyOf(repository.requestsForTenancy(change.tenancyId()));
            guests.forEach((id,guest)->{if(affected.contains(guest.request()))complete(id,guest);});
        }
        streams.forEach((id,stream)->{
            try {
                stream.session().getCreationTime();
                if (authentication.sessionIsCurrent(change.accountId(), stream.email(), stream.credentials()))
                    stream.emitter().send(SseEmitter.event().name("tenancy").data("changed"));
                else if (repository.countVisitRecipients(stream.email(), stream.credentials(), change.propertyId(), change.accountId())>0)
                    stream.emitter().send(SseEmitter.event().name("visitors").data("changed"));
            } catch(IOException | IllegalStateException closed) {
                streams.remove(id);
                stream.emitter().complete();
            }
        });
    }

    @TransactionalEventListener
    public void holdingChanged(HoldingStationService.Changed change) {
        streams.forEach((id,stream)->{
            try {
                stream.session().getCreationTime();
                if (repository.countHoldingRecipients(stream.email(), stream.credentials(), change.owner(), change.itemId())>0)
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
                if(repository.countVisitRecipients(stream.email(), stream.credentials(), change.property(), change.host())>0)
                    stream.emitter().send(SseEmitter.event().name("visitors").data("changed"));
            } catch(IOException | IllegalStateException closed) {
                streams.remove(id);
                stream.emitter().complete();
            }
        });
    }
}
