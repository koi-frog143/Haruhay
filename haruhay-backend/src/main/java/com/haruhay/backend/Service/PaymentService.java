package com.haruhay.backend.Service;

import static com.haruhay.backend.Repository.ResidentBillScope.ACCESSIBLE_TENANCY;

import com.haruhay.backend.Repository.PaymentRepository;
import com.haruhay.backend.error.FlowException;
import com.haruhay.backend.storage.PrivateImage;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Clock;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.YearMonth;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.TreeMap;
import java.util.UUID;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class PaymentService {
    private static final ZoneId MANILA = ZoneId.of("Asia/Manila");

    private final PaymentRepository repository;
    private final Clock clock;

    public PaymentService(PaymentRepository repository, Clock clock) {
        this.repository = repository;
        this.clock=clock;
    }

    public record Report(UUID billId, UUID requestKey, UUID correctsId, BigDecimal amount, String method, LocalDate paymentDate, String reference) {
        @Override public String toString() { return "PaymentReport[REDACTED]"; }
    }
    public record Review(boolean verified, String reason, BigDecimal expectedBalance) {
        @Override public String toString() { return "PaymentReview[REDACTED]"; }
    }
    private OffsetDateTime now() { return clock.instant().atOffset(ZoneOffset.UTC); }
    private FlowException missing() { return new FlowException(404,"PAYMENT_NOT_FOUND","This bill or payment is unavailable."); }
    private FlowException conflict(String code,String message) { return new FlowException(409,code,message); }
    private FlowException invalid(String message) { return new FlowException(400,"PAYMENT_INPUT",message); }
    private String scope(boolean owner) { return owner ? "owner.email=?" : "resident.email=? AND "+ACCESSIBLE_TENANCY; }
    private UUID id(Map<String,Object> row,String field) { return (UUID)row.get(field); }
    private BigDecimal money(Map<String,Object> row,String field) { return (BigDecimal)row.get(field); }

    private Map<String,Object> bill(String email, UUID id) {
        return repository.findResidentBill(id, email);
    }
    private void lockBill(UUID bill) { repository.lockBill(bill); }
    private void lockResidentStay(String email, UUID bill) {
        // Serialize resident writes with move-out, including bills from an earlier room in this stay.
        repository.lockResidentStay(email, bill);
    }
    private String required(String value,int max,String message) {
        if (value==null || value.isBlank() || value.trim().length()>max) throw invalid(message);
        return value.trim();
    }
    private BigDecimal amount(BigDecimal value) {
        if (value==null || value.signum()<=0 || value.compareTo(new BigDecimal("9999999999.99"))>0)
            throw invalid("Enter a positive amount in pesos.");
        try { return value.setScale(2,RoundingMode.UNNECESSARY); }
        catch (ArithmeticException e) { throw invalid("Enter an amount with up to two decimal places."); }
    }

    public List<Map<String,Object>> list(String email,boolean owner) {
        return repository.listPayments(email, owner);
    }
    public Map<String,Object> payment(String email,boolean owner,UUID payment) {
        return repository.findPayment(payment, email, owner);
    }

    @Transactional
    public UUID report(String email,Report request) {
        if (request.billId()==null || request.requestKey()==null) throw invalid("Open a posted bill before reporting a payment.");
        BigDecimal amount=amount(request.amount());
        String method=required(request.method(),20,"Choose a payment method.");
        if (!Set.of("GCASH","BANK_TRANSFER","FRONT_DESK").contains(method)) throw invalid("Choose a payment method.");
        String reference=required(request.reference(),120,"Enter a transaction or front desk reference of up to 120 characters.");
        String referenceKey=reference.toUpperCase(Locale.ROOT);
        if (referenceKey.length()>120) throw invalid("Enter a shorter transaction reference.");
        if (request.paymentDate()==null || request.paymentDate().isAfter(LocalDate.now(clock.withZone(MANILA))))
            throw invalid("Enter a payment date on or before today in Philippine time.");

        UUID billId=request.billId();
        bill(email,billId);
        lockResidentStay(email,billId);
        lockBill(billId);
        var balance=bill(email,billId);
        var earlier=repository.findSubmissionByRequest(billId, request.requestKey());
        if (!earlier.isEmpty()) {
            var saved=earlier.getFirst();
            if (amount.compareTo(money(saved,"amount"))!=0 || !method.equals(saved.get("method")) ||
                !reference.equals(saved.get("reference")) || !request.paymentDate().equals(saved.get("payment_date")) ||
                !Objects.equals(request.correctsId(),saved.get("corrects_id")))
                throw conflict("PAYMENT_REQUEST_USED","This submission was already saved with different details. Open your payment history.");
            return id(saved,"id");
        }
        if (amount.compareTo(money(balance,"balance"))>0)
            throw conflict("PAYMENT_BALANCE","The reported amount exceeds the bill’s current balance. Refresh billing to see the remaining amount.");
        if (request.correctsId()!=null) {
            repository.findDeclinedSubmission(request.correctsId(), billId);
            if (!repository.findCorrections(request.correctsId()).isEmpty())
                throw conflict("PAYMENT_ALREADY_CORRECTED","Corrected details were already submitted. Open payment history.");
        }
        UUID id=UUID.randomUUID();
        repository.insertSubmission(id, billId, balance.get("property_id"), request.requestKey(), request.correctsId(), amount, method, request.paymentDate(), reference, referenceKey, now());
        return id;
    }

    @Transactional
    public void review(String email,UUID paymentId,String decision,Review review) {
        var initial=payment(email,true,paymentId);
        UUID propertyId=id(initial,"property_id");
        // Every approval and reversal locks property, then bill. Duplicate references can span bills.
        repository.lockProperty(propertyId);
        lockBill(id(initial,"bill_id"));
        var payment=payment(email,true,paymentId);
        String status=(String)payment.get("status");
        if (decision.equals(status)) return;
        var at=now();
        String note=null;
        switch (decision) {
            case "APPROVED" -> {
                if (!status.equals("PENDING")) throw alreadyReviewed();
                if (!review.verified()) throw invalid("Confirm you checked this payment against your own records.");
                if (review.expectedBalance()==null || review.expectedBalance().compareTo(money(payment,"balance"))!=0)
                    throw conflict("PAYMENT_BALANCE_CHANGED","The bill balance changed. Reopen this payment to review the latest balance.");
                if (money(payment,"amount").compareTo(money(payment,"balance"))>0)
                    throw conflict("PAYMENT_OVER_BALANCE","The payment exceeds the remaining balance. Verify the amount before deciding.");
                var duplicate=repository.findDuplicateReferences(paymentId);
                if (!duplicate.isEmpty())
                    throw conflict("PAYMENT_DUPLICATE","An approved payment in this property already uses that method and reference.");
                repository.approveSubmission(paymentId);
                ledger(paymentId,"PAYMENT",money(payment,"amount"),at);
                repository.insertReceipt(paymentId, payment.get("property_name"), payment.get("resident_name"), payment.get("room_label"), at);
            }
            case "DECLINED" -> {
                if (!status.equals("PENDING")) throw alreadyReviewed();
                note=required(review.reason(),1000,"Enter a decline reason of up to 1000 characters.");
                repository.declineSubmission(paymentId);
            }
            case "REVERSED" -> {
                if (!status.equals("APPROVED")) throw alreadyReviewed();
                note=required(review.reason(),1000,"Enter a reversal reason of up to 1000 characters.");
                repository.reverseSubmission(paymentId);
                ledger(paymentId,"REVERSAL",money(payment,"amount").negate(),at);
            }
            default -> throw invalid("Choose an available payment action.");
        }
        repository.insertReview(paymentId, email, decision, note, at);
    }
    private FlowException alreadyReviewed() {
        return conflict("PAYMENT_ALREADY_REVIEWED","The payment has already changed. Reopen it to see the current status.");
    }
    private void ledger(UUID payment,String kind,BigDecimal amount,OffsetDateTime at) {
        repository.insertLedgerEntry(UUID.randomUUID(), payment, kind, amount, at);
    }

    public Map<String,Object> receipt(String email,boolean owner,UUID payment) {
        return repository.findReceipt(payment, email, owner);
    }
    public void checkUpload(String email,UUID payment) {
        if (!"PENDING".equals(payment(email,false,payment).get("status"))) throw alreadyReviewed();
    }
    @Transactional
    public void attach(String email,UUID paymentId,PrivateImage.Image image) {
        var payment=payment(email,false,paymentId);
        lockResidentStay(email,id(payment,"bill_id"));
        lockBill(id(payment,"bill_id"));
        payment=payment(email,false,paymentId);
        if (Boolean.TRUE.equals(payment.get("has_proof"))) return;
        if (!"PENDING".equals(payment.get("status"))) throw alreadyReviewed();
        repository.insertProof(paymentId, image.type(), image.data(), now());
    }
    public PrivateImage.Image proof(String email,boolean owner,UUID payment) {
        return repository.findProof((row,index)->new PrivateImage.Image(row.getString(1),row.getBytes(2)), payment, email, owner)
            .stream().findFirst().orElseThrow(this::missing);
    }

    public Map<String,Object> collections(String email) {
        int year=LocalDate.now(clock.withZone(MANILA)).getYear();
        var start=LocalDate.of(year,1,1).atStartOfDay(MANILA).toOffsetDateTime();
        var records=repository.listCollectionEntries(email, start, start.plusYears(1));
        var months=new TreeMap<String,BigDecimal>();
        for (var row:records) {
            var eventTime=(OffsetDateTime)row.get("recorded_at");
            String period=YearMonth.from(eventTime.atZoneSameInstant(MANILA)).toString();
            months.merge(period,money(row,"amount"),BigDecimal::add);
        }
        BigDecimal outstanding=repository.sumOutstandingBalance(email);
        return Map.of("outstanding",outstanding,"months",months,"period",YearMonth.now(clock.withZone(MANILA)).toString());
    }
}
