package com.haruhay.backend.Service;

import com.haruhay.backend.error.FlowException;
import com.haruhay.backend.Repository.PostedBillRepository;
import java.time.LocalDate;
import java.time.YearMonth;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.stereotype.Service;

@Service
public class PostedBillService {
    private final PostedBillRepository bills;
    private final MonthlyBillingService billing;

    public PostedBillService(PostedBillRepository bills, MonthlyBillingService billing) {
        this.bills = bills;
        this.billing = billing;
    }

    public List<Map<String,Object>> ownerBills(String email) {
        return bills.listOwnerBills(email);
    }

    public List<Map<String,Object>> residentBills(String email) {
        return bills.listResidentBills(email);
    }

    public Map<String,Object> post(String email, UUID applicationId, String period, LocalDate dueDate) {
        if (period == null || !period.matches("\\d{4}-(0[1-9]|1[0-2])"))
            throw new FlowException(400, "BILL_DATE", "Choose a valid billing month.");
        YearMonth month = YearMonth.parse(period);
        if (dueDate != null && !YearMonth.from(dueDate).equals(month))
            throw new FlowException(400, "BILL_DATE", "The due date must belong to the billing month.");
        UUID id = billing.manual(email, applicationId, month, dueDate);
        return bills.findPostedBill(id).getFirst();
    }
}
