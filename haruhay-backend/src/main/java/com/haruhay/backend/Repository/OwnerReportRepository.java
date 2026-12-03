package com.haruhay.backend.Repository;

import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.stereotype.Repository;

@Repository
public class OwnerReportRepository {
    private final JdbcTemplate db;

    public OwnerReportRepository(JdbcTemplate db) {
        this.db = db;
    }

    public List<String> findOwnedPropertyName(UUID propertyId, String email) {
        return db.query("""
            SELECT p.name FROM properties p JOIN accounts a ON a.id=p.owner_id
            WHERE p.id=? AND a.email=? AND a.role='OWNER' AND p.sample=FALSE
            """, (row,index)->row.getString(1), propertyId, email);
    }

    public <T> List<T> listCollectionEntries(
        RowMapper<T> mapper, UUID property, OffsetDateTime start, OffsetDateTime endExclusive
    ) {
        return db.query("""
            SELECT l.recorded_at,b.period,l.kind,l.amount,r.number
            FROM bill_payment_ledger l JOIN bill_payment_submissions s ON s.id=l.payment_id
            JOIN monthly_bills b ON b.id=s.bill_id LEFT JOIN bill_payment_receipts r ON r.payment_id=s.id
            WHERE b.property_id=? AND s.property_id=b.property_id AND l.recorded_at>=? AND l.recorded_at<?
            ORDER BY l.recorded_at,l.id
            """, mapper, property, start, endExclusive);
    }

    public BigDecimal sumOutstandingBalance(UUID property) {
        return db.queryForObject("SELECT COALESCE(SUM(balance),0) FROM billing_balances WHERE property_id=?", BigDecimal.class, property);
    }

    public <T> List<T> listTenancies(
        RowMapper<T> mapper, UUID property, OffsetDateTime start, OffsetDateTime endExclusive
    ) {
        return db.query("""
            SELECT a.full_name,r.label,t.started_at,t.ended_at,t.status
            FROM tenancies t JOIN accounts a ON a.id=t.account_id JOIN rooms r ON r.id=t.room_id
            WHERE r.property_id=? AND t.started_at>=? AND t.started_at<?
            ORDER BY t.started_at,t.id
            """, mapper, property, start, endExclusive);
    }

    public <T> List<T> listVisitorMovements(
        RowMapper<T> mapper, UUID property, OffsetDateTime start, OffsetDateTime endExclusive
    ) {
        return db.query("""
            SELECT m.occurred_at,m.movement,vp.full_name AS visitor,a.full_name AS host,r.label
            FROM visitor_movements m JOIN visitor_visits v ON v.id=m.visit_id
            JOIN visitor_requests q ON q.id=v.request_id JOIN visitor_profiles vp ON vp.id=q.visitor_id
            JOIN tenancies t ON t.id=q.tenancy_id JOIN accounts a ON a.id=t.account_id JOIN rooms r ON r.id=t.room_id
            WHERE q.property_id=? AND r.property_id=q.property_id AND v.voided=FALSE AND m.occurred_at>=? AND m.occurred_at<?
            ORDER BY m.occurred_at,m.id
            """, mapper, property, start, endExclusive);
    }

    public <T> List<T> listMaintenanceTickets(
        RowMapper<T> mapper, UUID property, OffsetDateTime start, OffsetDateTime endExclusive
    ) {
        return db.query("""
            SELECT t.number,c.label,t.location,t.submitted_at,t.priority,t.status
            FROM maintenance_tickets t JOIN maintenance_categories c ON c.code=t.category
            WHERE t.property_id=? AND t.submitted_at>=? AND t.submitted_at<? ORDER BY t.submitted_at,t.id
            """, mapper, property, start, endExclusive);
    }

    public <T> List<T> listHoldingItems(
        RowMapper<T> mapper, UUID property, OffsetDateTime start, OffsetDateTime endExclusive
    ) {
        return db.query("""
            SELECT id,category,slot,received_at,claimed_at,status FROM holding_items
            WHERE property_id=? AND status IN ('READY','CLAIMED') AND received_at>=? AND received_at<? ORDER BY received_at,id
            """, mapper, property, start, endExclusive);
    }
}
