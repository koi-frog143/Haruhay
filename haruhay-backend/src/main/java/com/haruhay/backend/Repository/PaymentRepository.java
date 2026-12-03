package com.haruhay.backend.Repository;

import static com.haruhay.backend.Repository.ResidentBillScope.ACCESSIBLE_TENANCY;

import com.haruhay.backend.error.FlowException;
import java.math.BigDecimal;
import java.sql.Timestamp;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.stereotype.Repository;

@Repository
public class PaymentRepository {
    private static final String BILL_JOINS = """
        JOIN tenancies t ON t.id=b.tenancy_id
        JOIN properties p ON p.id=b.property_id
        JOIN accounts resident ON resident.id=t.account_id
        JOIN accounts owner ON owner.id=p.owner_id
        JOIN rooms room ON room.id=t.room_id
        """;

    private static final String PAYMENT_VIEW = """
        SELECT s.id,s.bill_id,s.corrects_id,s.property_id,s.amount,s.method,s.payment_date,s.reference,s.status,s.submitted_at,
               b.period,b.due_date,b.total,b.balance,b.application_id,b.bill_status,p.name AS property_name,
               resident.full_name AS resident_name,room.label AS room_label,
               review.reason AS decline_reason,reverse.reason AS reversal_reason,receipt.number AS receipt_number,
               receipt.issued_at AS verified_at,
               EXISTS(SELECT 1 FROM bill_payment_proofs proof WHERE proof.payment_id=s.id) AS has_proof,
               EXISTS(SELECT 1 FROM bill_payment_submissions x WHERE x.id<>s.id AND x.property_id=s.property_id
                   AND x.method=s.method AND x.reference_key=s.reference_key AND x.status IN ('PENDING','APPROVED')) AS duplicate_reference,
               EXISTS(SELECT 1 FROM bill_payment_submissions x WHERE x.corrects_id=s.id) AS has_correction
        FROM bill_payment_submissions s JOIN billing_balances b ON b.id=s.bill_id
        """ + BILL_JOINS + """
    LEFT JOIN bill_payment_reviews review ON review.payment_id=s.id AND review.action='DECLINED'
    LEFT JOIN bill_payment_reviews reverse ON reverse.payment_id=s.id AND reverse.action='REVERSED'
    LEFT JOIN bill_payment_receipts receipt ON receipt.payment_id=s.id
    """;

    private final JdbcTemplate db;

    public PaymentRepository(JdbcTemplate db) {
        this.db = db;
    }

    public Map<String,Object> findResidentBill(UUID id, String email) {
        return one("SELECT b.id,b.property_id,b.balance FROM billing_balances b "+BILL_JOINS+" WHERE b.id=? AND "+scope(false), id, email);
    }

    public Map<String,Object> lockBill(UUID bill) {
        return one("SELECT id FROM monthly_bills WHERE id=? FOR UPDATE", bill);
    }

    public Map<String,Object> lockResidentStay(String email, UUID bill) {
        return one("""
            SELECT id FROM tenancies WHERE status='ACTIVE'
              AND account_id=(SELECT id FROM accounts WHERE email=?)
              AND application_id=(SELECT application_id FROM monthly_bills WHERE id=?)
            ORDER BY id FOR UPDATE
            """, email, bill);
    }

    public List<Map<String,Object>> listPayments(String email, boolean owner) {
        return rows(PAYMENT_VIEW+"WHERE "+scope(owner)+" ORDER BY s.submitted_at DESC,s.id", email);
    }

    public Map<String,Object> findPayment(UUID payment, String email, boolean owner) {
        return one(PAYMENT_VIEW+"WHERE s.id=? AND "+scope(owner), payment, email);
    }

    public List<Map<String,Object>> findSubmissionByRequest(UUID billId, UUID requestKey) {
        return rows("SELECT * FROM bill_payment_submissions WHERE bill_id=? AND request_key=?", billId, requestKey);
    }

    public Map<String,Object> findDeclinedSubmission(UUID correctsId, UUID billId) {
        return one("SELECT id FROM bill_payment_submissions WHERE id=? AND bill_id=? AND status='DECLINED'", correctsId, billId);
    }

    public List<Map<String,Object>> findCorrections(UUID correctsId) {
        return rows("SELECT id FROM bill_payment_submissions WHERE corrects_id=?", correctsId);
    }

    public int insertSubmission(
        UUID id, UUID billId, Object propertyId, UUID requestKey, UUID correctsId, BigDecimal amount,
        String method, LocalDate paymentDate, String reference, String referenceKey, OffsetDateTime submittedAt
    ) {
        return db.update("""
            INSERT INTO bill_payment_submissions(id,bill_id,property_id,request_key,corrects_id,amount,method,payment_date,
                reference,reference_key,status,submitted_at) VALUES(?,?,?,?,?,?,?,?,?,?,'PENDING',?)
            """, id, billId, propertyId, requestKey, correctsId, amount, method, paymentDate, reference, referenceKey, submittedAt);
    }

    public Map<String,Object> lockProperty(UUID propertyId) {
        return one("SELECT id FROM properties WHERE id=? FOR UPDATE", propertyId);
    }

    public List<Map<String,Object>> findDuplicateReferences(UUID paymentId) {
        return rows("""
            SELECT x.id FROM bill_payment_submissions x JOIN bill_payment_submissions target ON target.id=?
            WHERE x.property_id=target.property_id AND x.method=target.method AND x.active_reference=target.reference_key
            """, paymentId);
    }

    public int approveSubmission(UUID paymentId) {
        return db.update("UPDATE bill_payment_submissions SET status='APPROVED',active_reference=reference_key WHERE id=?", paymentId);
    }

    public int insertReceipt(
        UUID paymentId, Object propertyName, Object residentName, Object roomLabel, OffsetDateTime issuedAt
    ) {
        return db.update("""
            INSERT INTO bill_payment_receipts(payment_id,property_name,resident_name,room_label,issued_at)
            VALUES(?,?,?,?,?)
            """, paymentId, propertyName, residentName, roomLabel, issuedAt);
    }

    public int declineSubmission(UUID paymentId) {
        return db.update("UPDATE bill_payment_submissions SET status='DECLINED' WHERE id=?", paymentId);
    }

    public int reverseSubmission(UUID paymentId) {
        return db.update("UPDATE bill_payment_submissions SET status='REVERSED',active_reference=NULL WHERE id=?", paymentId);
    }

    public int insertReview(UUID paymentId, String actorId, String action, String reason, OffsetDateTime reviewedAt) {
        return db.update("""
            INSERT INTO bill_payment_reviews(payment_id,actor_id,action,reason,reviewed_at)
            VALUES(?,(SELECT id FROM accounts WHERE email=?),?,?,?)
            """, paymentId, actorId, action, reason, reviewedAt);
    }

    public int insertLedgerEntry(UUID id, UUID paymentId, String kind, BigDecimal amount, OffsetDateTime recordedAt) {
        return db.update("INSERT INTO bill_payment_ledger(id,payment_id,kind,amount,recorded_at) VALUES(?,?,?,?,?)", id, paymentId, kind, amount, recordedAt);
    }

    public Map<String,Object> findReceipt(UUID payment, String email, boolean owner) {
        return one("""
            SELECT r.number,r.property_name,r.resident_name,r.room_label,r.issued_at,s.amount,s.method,s.reference,
                   s.payment_date,s.status,b.period,b.due_date,rev.reason AS reversal_reason,rev.reviewed_at AS reversed_at
            FROM bill_payment_receipts r JOIN bill_payment_submissions s ON s.id=r.payment_id
            JOIN monthly_bills b ON b.id=s.bill_id
            """+BILL_JOINS+"""
        LEFT JOIN bill_payment_reviews rev ON rev.payment_id=s.id AND rev.action='REVERSED'
        WHERE s.id=? AND
        """+scope(owner), payment, email);
    }

    public int insertProof(UUID paymentId, String contentType, byte[] content, OffsetDateTime uploadedAt) {
        return db.update("INSERT INTO bill_payment_proofs(payment_id,content_type,content,uploaded_at) VALUES(?,?,?,?)", paymentId, contentType, content, uploadedAt);
    }

    public <T> List<T> findProof(RowMapper<T> mapper, UUID payment, String email, boolean owner) {
        return db.query("""
            SELECT f.content_type,f.content FROM bill_payment_proofs f
            JOIN bill_payment_submissions s ON s.id=f.payment_id JOIN monthly_bills b ON b.id=s.bill_id
            """+BILL_JOINS+"WHERE s.id=? AND "+scope(owner), mapper, payment, email);
    }

    public List<Map<String,Object>> listCollectionEntries(String email, OffsetDateTime from, OffsetDateTime toExclusive) {
        return rows("""
            SELECT l.amount,l.recorded_at FROM bill_payment_ledger l JOIN bill_payment_submissions s ON s.id=l.payment_id
            JOIN properties p ON p.id=s.property_id JOIN accounts owner ON owner.id=p.owner_id
            WHERE owner.email=? AND l.recorded_at>=? AND l.recorded_at<?
            """, email, from, toExclusive);
    }

    public BigDecimal sumOutstandingBalance(String email) {
        return db.queryForObject("""
            SELECT COALESCE(SUM(b.balance),0) FROM billing_balances b JOIN properties p ON p.id=b.property_id
            JOIN accounts owner ON owner.id=p.owner_id WHERE owner.email=?
            """, BigDecimal.class, email);
    }

    private List<Map<String,Object>> rows(String sql,Object... args) {
        var result=db.queryForList(sql,args);
        result.forEach(row -> row.replaceAll((key,value) ->
            value instanceof Timestamp time ? time.toInstant().atOffset(ZoneOffset.UTC)
                : value instanceof java.sql.Date date ? date.toLocalDate() : value));
        return result;
    }

    private Map<String,Object> one(String sql,Object... args) {
        return rows(sql,args).stream().findFirst().orElseThrow(() -> new FlowException(404,"PAYMENT_NOT_FOUND","This bill or payment is unavailable."));
    }

    private static String scope(boolean owner) {
        return owner ? "owner.email=?" : "resident.email=? AND "+ACCESSIBLE_TENANCY;
    }
}
