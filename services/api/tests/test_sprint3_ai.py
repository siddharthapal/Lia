import asyncio
import base64
from types import SimpleNamespace

from app.services.ai.parser import extract_clean_body_from_gmail_payload, strip_html_to_text
from app.services.ai.pipeline import process_queued_approved_emails
from app.services.ai.validator import validate_and_score_extraction


class FakeTableV3:
    def __init__(self, rows: list[dict], name: str):
        self.rows = rows
        self.name = name
        self._filters: list[tuple[str, str, object]] = []
        self._op = "select"
        self._payload = None

    def select(self, *_args, **_kwargs):
        self._op = "select"
        return self

    def eq(self, key: str, val: object):
        self._filters.append(("eq", key, val))
        return self

    def neq(self, key: str, val: object):
        self._filters.append(("neq", key, val))
        return self

    def in_(self, key: str, vals: list):
        self._filters.append(("in", key, vals))
        return self

    def lt(self, key: str, val: object):
        self._filters.append(("lt", key, val))
        return self

    def limit(self, _n: int):
        return self

    def insert(self, payload: dict):
        self._op = "insert"
        self._payload = payload
        return self

    def upsert(self, payload: dict, on_conflict: str = ""):
        self._op = "upsert"
        self._payload = payload
        return self

    def update(self, payload: dict):
        self._op = "update"
        self._payload = payload
        return self

    def _matches(self, row: dict) -> bool:
        for op, k, v in self._filters:
            if op == "eq" and row.get(k) != v:
                return False
            if op == "neq" and row.get(k) == v:
                return False
            if op == "in" and row.get(k) not in v:
                return False
            if op == "lt" and not (row.get(k, 0) < v):
                return False
        return True

    def execute(self):
        if self._op in ("insert", "upsert"):
            row = {"id": f"{self.name}-{len(self.rows) + 1}", **self._payload}
            self.rows.append(row)
            return SimpleNamespace(data=[row])
        if self._op == "update":
            updated = []
            for r in self.rows:
                if self._matches(r):
                    r.update(self._payload)
                    updated.append(r)
            return SimpleNamespace(data=updated)
        return SimpleNamespace(data=[r for r in self.rows if self._matches(r)])


class FakeSupabaseV3:
    def __init__(self, initial: dict[str, list[dict]]):
        self.db = initial

    def table(self, name: str) -> FakeTableV3:
        return FakeTableV3(self.db.setdefault(name, []), name)


def test_html_to_clean_text_and_mime_parser():
    raw_html = "<html><head><style>body{color:red}</style></head><body><p>Hello!</p><script>alert(1)</script><div>Your Hydro One bill of $142.50 CAD is due Dec 20.</div></body></html>"
    cleaned = strip_html_to_text(raw_html)
    assert "alert(1)" not in cleaned
    assert "color:red" not in cleaned
    assert "Hydro One bill of $142.50 CAD" in cleaned

    encoded = base64.urlsafe_b64encode(raw_html.encode()).decode()
    gmail_payload = {
        "payload": {
            "mimeType": "multipart/alternative",
            "parts": [{"mimeType": "text/html", "body": {"data": encoded}}],
        }
    }
    extracted = extract_clean_body_from_gmail_payload(gmail_payload)
    assert "Hydro One bill" in extracted


def test_hybrid_confidence_does_not_blindly_trust_llm():
    # Complete Hydro bill -> high confidence
    sanitized, flags, score, tier = validate_and_score_extraction(
        {
            "extraction_type": "bill",
            "category": "Bills and utilities",
            "title": "Hydro One Electricity Bill",
            "provider_name": "Hydro One",
            "due_date": "2026-12-20",
            "amount": 142.50,
            "currency": "CAD",
            "llm_confidence": 0.92,
        }
    )
    assert tier == "high"
    assert score >= 0.80
    assert flags == []
    assert sanitized["currency"] == "CAD"

    # Missing due date & amount even with llm_confidence=0.95 -> downgraded to medium (needs_review)
    _, flags2, score2, tier2 = validate_and_score_extraction(
        {
            "extraction_type": "bill",
            "category": "Bills and utilities",
            "title": "Possible Hydro Notice",
            "provider_name": "Hydro One",
            "due_date": None,
            "amount": None,
            "llm_confidence": 0.95,
        }
    )
    assert "missing_bill_due_date" in flags2
    assert "missing_bill_amount" in flags2
    assert tier2 == "medium"
    assert score2 < 0.80


def test_pipeline_creates_bill_updates_reschedule_and_blocks_revoked_sender():
    fake_sb = FakeSupabaseV3(
        {
            "email_connections": [{"id": "conn-1", "user_id": "u1", "sync_status": "connected"}],
            "sender_permissions": [
                {
                    "user_id": "u1",
                    "status": "approved",
                    "senders": {"email_address": "bills@hydroone.com"},
                },
                {
                    "user_id": "u1",
                    "status": "approved",
                    "senders": {"email_address": "frontdesk@torontodental.ca"},
                },
            ],
            "email_messages": [
                {"id": "em-1", "user_id": "u1", "gmail_thread_id": "th-bill"},
                {"id": "em-2", "user_id": "u1", "gmail_thread_id": "th-dentist"},
                {"id": "em-3", "user_id": "u1", "gmail_thread_id": "th-dentist"},
            ],
            "email_processing_records": [
                {
                    "id": "rec-1",
                    "user_id": "u1",
                    "status": "queued",
                    "email_messages": {
                        "id": "em-1",
                        "gmail_message_id": "gm-1",
                        "gmail_thread_id": "th-bill",
                        "from_address": "bills@hydroone.com",
                        "subject": "Hydro One Bill Ready",
                        "received_at": "2026-12-08T12:00:00Z",
                    },
                },
                {
                    "id": "rec-2",
                    "user_id": "u1",
                    "status": "queued",
                    "email_messages": {
                        "id": "em-2",
                        "gmail_message_id": "gm-2",
                        "gmail_thread_id": "th-dentist",
                        "from_address": "frontdesk@torontodental.ca",
                        "subject": "Dentist Appointment Confirmed",
                        "received_at": "2026-12-08T13:00:00Z",
                    },
                },
                {
                    "id": "rec-3",
                    "user_id": "u1",
                    "status": "queued",
                    "email_messages": {
                        "id": "em-3",
                        "gmail_message_id": "gm-3",
                        "gmail_thread_id": "th-dentist",
                        "from_address": "frontdesk@torontodental.ca",
                        "subject": "Rescheduled: Dentist Appointment",
                        "received_at": "2026-12-08T14:00:00Z",
                    },
                },
                {
                    "id": "rec-revoked",
                    "user_id": "u1",
                    "status": "queued",
                    "email_messages": {
                        "id": "em-4",
                        "gmail_message_id": "gm-4",
                        "gmail_thread_id": "th-revoked",
                        "from_address": "revoked@promo.com",
                        "subject": "Sale",
                        "received_at": "2026-12-08T15:00:00Z",
                    },
                },
            ],
            "obligations": [],
            "bill_details": [],
            "event_details": [],
            "task_details": [],
            "renewal_details": [],
            "obligation_sources": [],
            "extracted_information": [],
            "notifications": [],
        }
    )

    fetched_full_ids: list[str] = []

    class FakeGmail:
        async def get_valid_access_token(self, _c, _sb):
            return "tok"

        async def fetch_message_full(self, _tok, mid):
            fetched_full_ids.append(mid)
            return {"snippet": f"Body for {mid}", "payload": {}}

    async def fake_extractor(*, subject, **_kwargs):
        if "Hydro" in (subject or ""):
            return (
                {
                    "ai_summary": "Hydro One bill of $142.50 CAD due Dec 20.",
                    "detected_category": "Bills and utilities",
                    "action_type": "new",
                    "extractions": [
                        {
                            "extraction_type": "bill",
                            "category": "Bills and utilities",
                            "title": "Hydro One Electricity Bill",
                            "provider_name": "Hydro One",
                            "due_date": "2026-12-20",
                            "amount": 142.50,
                            "currency": "CAD",
                            "llm_confidence": 0.95,
                        }
                    ],
                },
                {"totalTokenCount": 500},
            )
        if "Rescheduled" in (subject or ""):
            return (
                {
                    "ai_summary": "Dentist appointment moved to Dec 18 at 2pm.",
                    "detected_category": "Appointments and healthcare",
                    "action_type": "update",
                    "extractions": [
                        {
                            "extraction_type": "event",
                            "category": "Appointments and healthcare",
                            "title": "Toronto Dental Checkup",
                            "provider_name": "Toronto Dental",
                            "start_at": "2026-12-18T14:00:00-05:00",
                            "due_date": "2026-12-18",
                            "llm_confidence": 0.94,
                        }
                    ],
                },
                {"totalTokenCount": 420},
            )
        return (
            {
                "ai_summary": "Dentist appointment scheduled for Dec 15 at 10am.",
                "detected_category": "Appointments and healthcare",
                "action_type": "new",
                "extractions": [
                    {
                        "extraction_type": "event",
                        "category": "Appointments and healthcare",
                        "title": "Toronto Dental Checkup",
                        "provider_name": "Toronto Dental",
                        "start_at": "2026-12-15T10:00:00-05:00",
                        "due_date": "2026-12-15",
                        "llm_confidence": 0.93,
                    }
                ],
            },
            {"totalTokenCount": 410},
        )

    summary = asyncio.run(
        process_queued_approved_emails(
            user_id="u1",
            supabase_client=fake_sb,
            gmail_api=FakeGmail(),
            extractor_fn=fake_extractor,
        )
    )

    # Revoked sender NEVER had its body fetched
    assert "gm-4" not in fetched_full_ids
    assert summary["skipped_unapproved"] == 1
    assert summary["processed"] == 3
    # 1 bill + 1 dentist event created; reschedule updated the existing dentist event (NO duplicate!)
    assert summary["obligations_created"] == 2
    assert summary["obligations_updated"] == 1
    assert len(fake_sb.db["obligations"]) == 2
    assert len(fake_sb.db["task_details"]) == 0  # PRD §8.4: bills/events do NOT create duplicate tasks
    dentist_event = fake_sb.db["event_details"][0]
    assert dentist_event["event_status"] == "rescheduled"
    assert dentist_event["start_at"].startswith("2026-12-18")


def test_paid_bills_same_amount_different_days_stay_separate():
    from app.services.ai.pipeline import find_matching_obligation

    fake_sb = FakeSupabaseV3(
        {
            "email_messages": [],
            "obligation_sources": [],
            "obligations": [
                {
                    "id": "ob-paid-1",
                    "owner_user_id": "u1",
                    "type": "bill",
                    "title": "Wealthsimple credit card payment",
                    "status": "paid",
                    "due_date": "2026-12-06",
                    "bill_details": [{"amount": 110.0}],
                }
            ],
        }
    )

    # Same amount ($110) on a different day (Dec 8) -> must NOT match Dec 6 paid bill
    match_diff_day = find_matching_obligation(
        user_id="u1",
        gmail_thread_id=None,
        payload={
            "extraction_type": "bill",
            "title": "Wealthsimple credit card payment",
            "provider_name": "Wealthsimple",
            "due_date": "2026-12-08",
            "amount": 110.0,
        },
        supabase_client=fake_sb,
    )
    assert match_diff_day is None

    # Same amount ($110) on the SAME day (Dec 6) -> duplicate
    match_same_day = find_matching_obligation(
        user_id="u1",
        gmail_thread_id=None,
        payload={
            "extraction_type": "bill",
            "title": "Wealthsimple credit card payment",
            "provider_name": "Wealthsimple",
            "due_date": "2026-12-06",
            "amount": 110.0,
        },
        supabase_client=fake_sb,
    )
    assert match_same_day is not None
