package com.haruhay.backend.Controller;

import com.haruhay.backend.Service.PostedBillService;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.security.Principal;
import java.time.*;
import java.util.*;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api")
public class MonthlyBillController {
    private final PostedBillService bills;

    public MonthlyBillController(PostedBillService bills) {
        this.bills = bills;
    }
    public record PostBill(@NotNull UUID applicationId,@NotNull @Pattern(regexp="\\d{4}-(0[1-9]|1[0-2])") String period,LocalDate dueDate){}

    @GetMapping("/owner/bills") public List<Map<String,Object>> owner(Principal u){return bills.ownerBills(u.getName());}
    @GetMapping("/resident/bills") public List<Map<String,Object>> resident(Principal u){
        return bills.residentBills(u.getName());
    }
    @PostMapping("/owner/bills") public Map<String,Object> post(Principal user,@Valid @RequestBody PostBill request){
        return bills.post(user.getName(), request.applicationId(), request.period(), request.dueDate());
    }
}
