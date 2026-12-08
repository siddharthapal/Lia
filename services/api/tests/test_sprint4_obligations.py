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


def test_pre_ai_noise_filter():
    from app.services.gmail.heuristics import is_obvious_non_obligation

    assert is_obvious_non_obligation("You earned a dividend") is True
    assert is_obvious_non_obligation("Your order has been filled") is True
    assert is_obvious_non_obligation("Check out This Week's Savings on Costco.ca!") is True
    assert is_obvious_non_obligation("Siddhartha, your bill is ready") is False
    assert is_obvious_non_obligation("You made a credit card payment") is False


def test_project_recurring_calendar_items_requires_proven_cadence():
    from app.services.obligations import project_recurring_calendar_items

    empty_details = {"event_details": [], "task_details": [], "renewal_details": []}

    # 1. Single ad-hoc credit card payment ($780 on Dec 8) -> MUST NOT project into Jan!
    ad_hoc_cc = [
        normalize_obligation(
            {
                "id": "ob-ws-780",
                "type": "bill",
                "category": "Banking and financial notifications",
                "title": "Wealthsimple credit card payment",
                "status": "paid",
                "due_date": "2026-12-08",
                "bill_details": [{"provider_name": "Wealthsimple", "amount": 780.0, "currency": "CAD"}],
                **empty_details,
            },
            TODAY,
        )
    ]
    assert project_recurring_calendar_items(ad_hoc_cc, date(2027, 1, 1), date(2027, 3, 31), TODAY) == []

    # 2. Single utility bill (no second cycle yet) -> MUST NOT project yet
    single_bill = [
        normalize_obligation(
            {
                "id": "ob-rogers-1",
                "type": "bill",
                "category": "Bills and utilities",
                "title": "Rogers Wireless Bill",
                "status": "paid",
                "due_date": "2026-11-23",
                "bill_details": [{"provider_name": "Rogers", "amount": 85.0, "currency": "CAD"}],
                **empty_details,
            },
            TODAY,
        )
    ]
    assert project_recurring_calendar_items(single_bill, date(2026, 12, 1), date(2027, 3, 31), TODAY) == []

    # 3. Proven monthly cadence (Oct 23 + Nov 23, consistent $85) -> projects Dec 23, Jan 23, Feb 23, Mar 23
    two_monthly_bills = single_bill + [
        normalize_obligation(
            {
                "id": "ob-rogers-0",
                "type": "bill",
                "category": "Bills and utilities",
                "title": "Rogers Wireless Bill",
                "status": "paid",
                "due_date": "2026-10-23",
                "bill_details": [{"provider_name": "Rogers", "amount": 85.0, "currency": "CAD"}],
                **empty_details,
            },
            TODAY,
        )
    ]
    projected = project_recurring_calendar_items(two_monthly_bills, date(2026, 12, 1), date(2027, 3, 31), TODAY)
    dates = [p["date"] for p in projected]
    assert dates == ["2026-12-23", "2027-01-23", "2027-02-23", "2027-03-23"]
    assert all(p["amount"] == 85.0 for p in projected)

    # 4. Proven monthly cadence with variable amounts ($90 vs $140 Hydro) -> projects date with amount=None
    variable_bills = [
        normalize_obligation(
            {
                "id": "ob-hydro-1",
                "type": "bill",
                "category": "Bills and utilities",
                "title": "Hydro One",
                "status": "paid",
                "due_date": "2026-10-15",
                "bill_details": [{"provider_name": "Hydro One", "amount": 90.0, "currency": "CAD"}],
                **empty_details,
            },
            TODAY,
        ),
        normalize_obligation(
            {
                "id": "ob-hydro-2",
                "type": "bill",
                "category": "Bills and utilities",
                "title": "Hydro One",
                "status": "paid",
                "due_date": "2026-11-15",
                "bill_details": [{"provider_name": "Hydro One", "amount": 140.0, "currency": "CAD"}],
                **empty_details,
            },
            TODAY,
        ),
    ]
    var_proj = project_recurring_calendar_items(variable_bills, date(2027, 1, 1), date(2027, 1, 31), TODAY)
    assert len(var_proj) == 1
    assert var_proj[0]["date"] == "2027-01-15"
    assert var_proj[0]["amount"] is None
