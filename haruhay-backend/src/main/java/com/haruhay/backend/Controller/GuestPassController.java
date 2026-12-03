package com.haruhay.backend.Controller;

import com.haruhay.backend.Service.VisitorService;
import com.haruhay.backend.Service.VisitorUpdates;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class GuestPassController {
    private final VisitorService service;
    private final VisitorUpdates updates;

    public GuestPassController(VisitorService service,VisitorUpdates updates) { this.service = service; this.updates=updates; }

    @PostMapping("/api/public/visitor-pass")
    public ResponseEntity<VisitorService.GuestPass> pass(@RequestBody VisitorService.Scan link) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(service.guestPass(link));
    }
    @PostMapping("/api/public/visitor-pass/updates")
    public org.springframework.web.context.request.async.DeferredResult<ResponseEntity<VisitorService.GuestPass>> updates(
            @RequestBody VisitorService.Scan link,@org.springframework.web.bind.annotation.RequestParam String status) {
        return updates.guest(link,status);
    }
}
