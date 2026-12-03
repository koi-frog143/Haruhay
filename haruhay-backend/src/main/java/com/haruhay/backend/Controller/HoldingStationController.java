package com.haruhay.backend.Controller;

import com.haruhay.backend.Entity.HoldingStationRequests.*;
import com.haruhay.backend.Service.HoldingStationService;
import jakarta.validation.Valid;
import java.security.Principal;
import java.util.List;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api")
public class HoldingStationController {
    private final HoldingStationService holding;

    public HoldingStationController(HoldingStationService holding) {
        this.holding = holding;
    }

    @GetMapping("/owner/holding-items")
    public List<HoldingStationService.Item> ownerItems(Principal user) {
        return holding.ownerItems(user.getName());
    }

    @GetMapping("/resident/holding-items")
    public List<HoldingStationService.Item> residentItems(Principal user) {
        return holding.residentItems(user.getName());
    }

    @PostMapping("/owner/holding-items")
    public HoldingStationService.Item create(Principal user, @Valid @RequestBody CreateItem request) {
        return holding.create(user.getName(), request);
    }

    @PostMapping("/owner/holding-items/{id}/edit")
    public HoldingStationService.Item edit(Principal user, @PathVariable long id, @Valid @RequestBody EditItem request) {
        return holding.edit(user.getName(), id, request);
    }

    @PostMapping("/owner/holding-items/{id}/release")
    public HoldingStationService.Item release(Principal user, @PathVariable long id, @Valid @RequestBody ReleaseItem request) {
        return holding.release(user.getName(), id, request);
    }

    @PostMapping("/owner/holding-items/{id}/delete")
    public ResponseEntity<Void> archive(Principal user, @PathVariable long id) {
        holding.archive(user.getName(), id);
        return ResponseEntity.noContent().build();
    }

    @GetMapping("/owner/holding-inquiries")
    public List<HoldingStationService.Inquiry> inquiries(Principal user) {
        return holding.inquiries(user.getName());
    }

    @PostMapping("/owner/holding-inquiries")
    public HoldingStationService.InquiryResult search(Principal user, @Valid @RequestBody SearchInquiry request) {
        return holding.search(user.getName(), request);
    }
}
