from datetime import date

from app.services.obligations import (
    build_summary,
    compute_is_overdue,
    is_valid_transition,
    normalize_obligation,
)

TODAY = date(2026, 12, 8)


def test_overdue_is_system_calculated_not_stored():
    pending_past = {"status": "pending", "due_date": "2026-12-06"}
    pending_future = {"status": "pending", "due_date": "2026-12-20"}
    paid_past = {"status": "paid", "due_date": "2026-12-06"}
    no_due = {"status": "pending", "due_date": None}

    assert compute_is_overdue(pending_past, TODAY) is True
    assert compute_is_overdue(pending_future, TODAY) is False
    assert compute_is_overdue(paid_past, TODAY) is False  # completed items are never overdue
    assert compute_is_overdue(no_due, TODAY) is False
    # A past scheduled event is not "overdue" — it is simply in the past
    assert compute_is_overdue({"type": "event", "status": "pending", "due_date": "2026-12-01"}, TODAY) is False
    assert compute_is_overdue({"type": "bill", "status": "pending", "due_date": "2026-12-01"}, TODAY) is True


def test_status_transition_rules():
    assert is_valid_transition("pending", "paid", "bill") is True
    assert is_valid_transition("pending", "paid", "task") is False  # only bills can be 'paid'
    assert is_valid_transition("pending", "completed", "task") is True
    assert is_valid_transition("paid", "pending", "bill") is True  # undo
    assert is_valid_transition("cancelled", "paid", "bill") is False


def test_normalize_flattens_details_and_computes_amount():
    raw = {
        "id": "ob-1",
        "type": "bill",
        "title": "Hydro One",
        "status": "pending",
        "due_date": "2026-12-06",
        "bill_details": [{"provider_name": "Hydro One", "amount": 142.5, "currency": "CAD"}],
        "event_details": [],
        "task_details": [],
        "renewal_details": [],
    }
    ob = normalize_obligation(raw, TODAY)
    assert ob["is_overdue"] is True
    assert ob["days_until_due"] == -2
    assert ob["priority"] == "urgent"  # dynamically escalated from overdue bill
    assert ob["amount"] == 142.5
    assert ob["currency"] == "CAD"
    assert ob["provider_name"] == "Hydro One"


def test_summary_only_counts_active_cad_bills_this_month():
    base = {"event_details": [], "task_details": [], "renewal_details": []}
    obligations = [
        normalize_obligation(
            {
                "id": "1", "type": "bill", "status": "pending", "title": "Hydro", "due_date": "2026-12-20",
                "bill_details": [{"provider_name": "Hydro", "amount": 100.0, "currency": "CAD"}], **base,
            },
            TODAY,
        ),
        normalize_obligation(
            {
                "id": "2", "type": "bill", "status": "paid", "title": "Rogers", "due_date": "2026-12-10",
                "bill_details": [{"provider_name": "Rogers", "amount": 90.0, "currency": "CAD"}], **base,
            },
            TODAY,
        ),
        normalize_obligation(
            {
                "id": "3", "type": "bill", "status": "pending", "title": "Old", "due_date": "2026-12-01",
                "bill_details": [{"provider_name": "Old", "amount": 50.0, "currency": "CAD"}], **base,
            },
            TODAY,
        ),
    ]
    summary = build_summary(obligations, TODAY)
    assert summary["due_this_month_cad"] == 150.0  # paid bill excluded
    assert summary["overdue_count"] == 1
    assert summary["active_count"] == 2
