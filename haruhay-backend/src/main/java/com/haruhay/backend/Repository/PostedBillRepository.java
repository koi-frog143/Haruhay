package com.haruhay.backend.Repository;

import static com.haruhay.backend.Repository.ResidentBillScope.ACCESSIBLE_TENANCY;

import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

@Repository
public class PostedBillRepository {
    private static final String VIEW="""
        SELECT b.*,m.grace_days AS billing_grace_days,u.full_name,u.email,r.label AS room_label,p.name AS property_name,
            SUM(b.balance) OVER(PARTITION BY b.application_id) AS application_balance,
            SUM(b.total) OVER(PARTITION BY b.application_id) AS application_total,
            SUM(b.paid) OVER(PARTITION BY b.application_id) AS application_paid,
            SUM(b.balance) OVER(PARTITION BY t.account_id) AS account_balance,
            SUM(b.total) OVER(PARTITION BY t.account_id) AS account_total,
            SUM(b.paid) OVER(PARTITION BY t.account_id) AS account_paid
        FROM billing_balances b JOIN monthly_bills m ON m.id=b.id
        JOIN tenancies t ON t.id=b.tenancy_id JOIN accounts u ON u.id=t.account_id
        JOIN rooms r ON r.id=t.room_id JOIN properties p ON p.id=b.property_id
        """;

    private final JdbcTemplate db;

    public PostedBillRepository(JdbcTemplate db) {
        this.db = db;
    }

    public List<Map<String,Object>> listOwnerBills(String email) {
        return rows(VIEW+" WHERE p.owner_id=(SELECT id FROM accounts WHERE email=?) ORDER BY b.due_date,b.id", email);
    }

    public List<Map<String,Object>> listResidentBills(String email) {
        return rows(VIEW+" WHERE u.email=? AND "+ACCESSIBLE_TENANCY+" ORDER BY b.due_date,b.id", email);
    }

    public List<Map<String,Object>> findPostedBill(UUID id) {
        return rows(VIEW+" WHERE b.id=?", id);
    }

    private List<Map<String,Object>> rows(String sql,Object...args){
        var result=db.queryForList(sql,args);
        result.forEach(row->{
            row.replaceAll((k,v)->v instanceof java.sql.Date d?d.toLocalDate():v instanceof java.sql.Timestamp t?t.toInstant().atOffset(ZoneOffset.UTC):v);
            int graceDays=((Number)row.get("billing_grace_days")).intValue();
            if(graceDays>0 && row.get("due_date") instanceof LocalDate due) row.put("billing_grace_through",due.plusDays(graceDays));
        });
        return result;
    }
}
