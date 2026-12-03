package com.haruhay.backend.Repository;

/** Both billing queries use t for the tenancy that originally received the bill. */
public final class ResidentBillScope {
    private ResidentBillScope() {}

    public static final String ACCESSIBLE_TENANCY = """
        (t.status='ACTIVE' OR (t.end_kind='TRANSFER' AND EXISTS (
            SELECT 1 FROM tenancies active_stay
            WHERE active_stay.application_id=t.application_id
              AND active_stay.account_id=t.account_id AND active_stay.status='ACTIVE'
        )))
        """;
}
