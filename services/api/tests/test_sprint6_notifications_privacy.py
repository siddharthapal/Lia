from datetime import datetime, timezone

from app.main import app
from app.services.notifications import compute_reminder_candidates


def test_compute_reminder_candidates_respects_offsets_and_dedup():
    now = datetime(2026, 12, 9, 15, 0, tzinfo=timezone.utc)  # 10:00 AM Toronto
    obs = [
        {
            "id": "ob-bill-1",
            "type": "bill",
            "title": "Rogers Wireless",
            "due_date": "2026-12-10",
            "status": "pending",
            "provider_name": "Rogers",
            "amount": 95.5,
            "currency": "CAD",
        },
        {
            "id": "ob-done-1",
            "type": "bill",
            "title": "Already Paid",
            "due_date": "2026-12-10",
            "status": "paid",
        },
        {
            "id": "ob-past-event",
            "type": "event",
            "title": "Odell Park Field Trip",
            "due_date": "2026-12-05",
            "status": "pending",
        },
    ]
    prefs = {
        "push_enabled": True,
        "in_app_enabled": True,
        "default_reminders": ["1d_before", "on_due_date"],
    }

    rows = compute_reminder_candidates(
        user_id="user-1",
        obligations=obs,
        prefs=prefs,
        tz_name="America/Toronto",
        now_utc=now,
    )

    # Only ob-bill-1 qualifies: 2 offsets x 2 channels = 4 rows
    assert len(rows) == 4
    assert all(r["obligation_id"] == "ob-bill-1" for r in rows)
    assert all(r["deep_link"] == "lia://obligation/ob-bill-1" for r in rows)
    assert all(r["type"] == "upcoming_bill" for r in rows)
    assert len({r["dedup_key"] for r in rows}) == 4


def test_compute_reminder_candidates_respects_channel_toggles():
    now = datetime(2026, 12, 9, 15, 0, tzinfo=timezone.utc)
    obs = [
        {
            "id": "ob-task-1",
            "type": "task",
            "title": "Sign school form",
            "due_date": "2026-12-09",
            "status": "pending",
        }
    ]
    prefs = {
        "push_enabled": False,
        "in_app_enabled": True,
        "default_reminders": ["on_due_date"],
    }
    rows = compute_reminder_candidates(
        user_id="user-1",
        obligations=obs,
        prefs=prefs,
        tz_name="America/Toronto",
        now_utc=now,
    )
    assert len(rows) == 1
    assert rows[0]["channel"] == "in_app"
    assert rows[0]["type"] == "task_deadline"


def test_compute_reminder_candidates_handles_overdue_task():
    now = datetime(2026, 12, 9, 15, 0, tzinfo=timezone.utc)
    obs = [
        {
            "id": "ob-overdue-1",
            "type": "task",
            "title": "Submit insurance receipt",
            "due_date": "2026-12-07",
            "status": "pending",
        }
    ]
    rows = compute_reminder_candidates(
        user_id="user-1",
        obligations=obs,
        prefs={"push_enabled": False, "in_app_enabled": True},
        tz_name="America/Toronto",
        now_utc=now,
    )
    assert len(rows) == 1
    assert rows[0]["type"] == "overdue_task"
    assert "Overdue by 2 days" in rows[0]["body"]


def test_sprint6_routes_registered():
    paths = set(app.openapi()["paths"].keys())
    assert "/v1/notifications" in paths
    assert "/v1/notifications/devices" in paths
    assert "/v1/notifications/read-all" in paths
    assert "/v1/notifications/dispatch" in paths
    assert "/v1/privacy/export" in paths
    assert "/v1/account" in paths
