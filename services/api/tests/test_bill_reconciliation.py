from app.services.ai.pipeline import (
    is_payment_confirmation_extraction,
    match_unpaid_bill_for_payment,
)


def test_reconciles_rogers_payment_within_30_days_from_bank_notice():
    candidates = [
        {
            "id": "ob-rogers-nov",
            "type": "bill",
            "status": "pending",
            "title": "Rogers Monthly Bill",
            "provider_name": "Rogers",
            "due_date": "2026-11-15",
            "bill_details": [{"amount": 80.0}],
        }
    ]
    payment_payload = {
        "extraction_type": "bill",
        "title": "Bill payment to Rogers Communications",
        "provider_name": "TD Canada Trust",
        "description": "Your bill payment of $80.00 to Rogers Communications was processed.",
        "amount": 80.0,
        "due_date": "2026-12-08",
    }

    assert is_payment_confirmation_extraction(payment_payload, "create") is True
    matched = match_unpaid_bill_for_payment(candidates, payment_payload, "2026-12-08")
    assert matched is not None
    assert matched["id"] == "ob-rogers-nov"


def test_does_not_reconcile_different_vendor_with_same_amount():
    candidates = [
        {
            "id": "ob-rogers-nov",
            "type": "bill",
            "status": "pending",
            "title": "Rogers Monthly Bill",
            "provider_name": "Rogers",
            "due_date": "2026-11-15",
            "bill_details": [{"amount": 80.0}],
        }
    ]
    payment_payload = {
        "extraction_type": "bill",
        "title": "Payment received — Bell Mobility",
        "provider_name": "Bell",
        "amount": 80.0,
        "due_date": "2026-11-25",
    }

    matched = match_unpaid_bill_for_payment(candidates, payment_payload, "2026-11-25")
    assert matched is None


def test_fifo_oldest_unpaid_bill_reconciled_first():
    candidates = [
        {
            "id": "ob-nb-nov",
            "type": "bill",
            "status": "pending",
            "title": "NB Power Bill",
            "provider_name": "NB Power",
            "due_date": "2026-11-10",
            "bill_details": [{"amount": 348.0}],
        },
        {
            "id": "ob-nb-oct",
            "type": "bill",
            "status": "pending",
            "title": "NB Power Electricity Bill",
            "provider_name": "NB Power",
            "due_date": "2026-10-15",
            "bill_details": [{"amount": 348.0}],
        },
    ]
    payment_payload = {
        "extraction_type": "bill",
        "title": "Thank you for your payment — NB Power",
        "provider_name": "NB Power",
        "amount": 348.0,
    }

    matched = match_unpaid_bill_for_payment(candidates, payment_payload, "2026-11-12")
    assert matched is not None
    assert matched["id"] == "ob-nb-oct"


def test_ignores_payment_outside_35_day_window():
    candidates = [
        {
            "id": "ob-rogers-sep",
            "type": "bill",
            "status": "pending",
            "title": "Rogers Monthly Bill",
            "provider_name": "Rogers",
            "due_date": "2026-09-01",
            "bill_details": [{"amount": 80.0}],
        }
    ]
    payment_payload = {
        "extraction_type": "bill",
        "title": "Payment confirmed — Rogers",
        "provider_name": "Rogers",
        "amount": 80.0,
    }

    matched = match_unpaid_bill_for_payment(candidates, payment_payload, "2026-11-15")
    assert matched is None
