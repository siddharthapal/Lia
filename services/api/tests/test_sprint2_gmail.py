import asyncio
from types import SimpleNamespace
from unittest.mock import patch

from app.services.gmail.client import create_oauth_state, verify_oauth_state
from app.services.gmail.heuristics import parse_sender_header, suggest_sender_category
from app.services.gmail.sync import discover_senders_for_connection, sync_connection_messages


class FakeTable:
    def __init__(self, rows: list[dict], name: str):
        self.rows = rows
        self.name = name
        self._filters: list[tuple[str, object]] = []
        self._op = "select"
        self._payload = None
        self._single = False

    def select(self, *_args, **_kwargs):
        self._op = "select"
        return self

    def eq(self, key: str, val: object):
        self._filters.append((key, val))
        return self

    def maybe_single(self):
        self._single = True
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

    def execute(self):
        if self._op == "insert":
            row = {"id": f"{self.name}-{len(self.rows) + 1}", **self._payload}
            self.rows.append(row)
            return SimpleNamespace(data=[row])
        if self._op == "upsert":
            row = {"id": f"{self.name}-{len(self.rows) + 1}", **self._payload}
            self.rows.append(row)
            return SimpleNamespace(data=[row])
        if self._op == "update":
            return SimpleNamespace(data=self.rows)

        matched = [
            r for r in self.rows
            if all(r.get(k) == v for k, v in self._filters)
        ]
        if self._single:
            return SimpleNamespace(data=matched[0] if matched else None)
        return SimpleNamespace(data=matched)


class FakeSupabase:
    def __init__(self, initial: dict[str, list[dict]] | None = None):
        self.db: dict[str, list[dict]] = initial or {
            "senders": [],
            "sender_permissions": [],
            "email_messages": [],
            "email_processing_records": [],
            "email_connections": [],
            "audit_logs": [],
        }

    def table(self, name: str) -> FakeTable:
        return FakeTable(self.db.setdefault(name, []), name)


class FakeGmailAPI:
    def __init__(self, metadata_by_id: dict[str, dict]):
        self.metadata_by_id = metadata_by_id
        self.body_fetches = 0

    async def get_valid_access_token(self, _conn, _sb):
        return "fake-access-token"

    async def list_message_ids(self, _token, **_kwargs):
        return list(self.metadata_by_id.keys())

    async def fetch_message_metadata(self, _token, msg_id: str):
        return self.metadata_by_id[msg_id]

    async def fetch_gmail_profile(self, _token):
        return {"historyId": "99999"}


def test_oauth_state_roundtrip():
    state = create_oauth_state("user-abc-123")
    assert verify_oauth_state(state) == "user-abc-123"


def test_sender_header_and_canadian_heuristics():
    email_addr, name, domain = parse_sender_header('"Hydro One Billing" <billing@hydroone.com>')
    assert email_addr == "billing@hydroone.com"
    assert name == "Hydro One Billing"
    assert domain == "hydroone.com"
    cat, conf = suggest_sender_category(email_addr, name)
    assert cat == "Bills and utilities"
    assert conf and conf >= 0.85

    school_cat, _ = suggest_sender_category("no-reply@classdojo.com", "ClassDojo")
    assert school_cat == "School and children's activities"


def test_stage1_sender_discovery_metadata_only():
    fake_sb = FakeSupabase()
    fake_gmail = FakeGmailAPI(
        {
            "m1": {
                "threadId": "t1",
                "internalDate": "1765200000000",
                "payload": {"headers": [{"name": "From", "value": "ClassDojo <no-reply@classdojo.com>"}]},
            },
            "m2": {
                "threadId": "t2",
                "internalDate": "1765203600000",
                "payload": {"headers": [{"name": "From", "value": "Hydro One <bills@hydroone.com>"}]},
            },
        }
    )

    with patch("app.services.gmail.sync.write_audit_log"):
        discovered = asyncio.run(
            discover_senders_for_connection(
                user_id="user-1",
                connection={"id": "conn-1"},
                supabase_client=fake_sb,
                gmail_api=fake_gmail,
            )
        )

    assert len(discovered) == 2
    assert len(fake_sb.db["sender_permissions"]) == 2
    assert all(p["status"] == "pending" for p in fake_sb.db["sender_permissions"])


def test_stage2_backend_sender_gate_blocks_unapproved_senders():
    fake_sb = FakeSupabase(
        {
            "senders": [
                {"id": "s-approved", "email_address": "bills@hydroone.com"},
                {"id": "s-excluded", "email_address": "promo@store.com"},
            ],
            "sender_permissions": [
                {
                    "id": "p1",
                    "user_id": "user-1",
                    "status": "approved",
                    "senders": {"id": "s-approved", "email_address": "bills@hydroone.com"},
                },
                {
                    "id": "p2",
                    "user_id": "user-1",
                    "status": "excluded",
                    "senders": {"id": "s-excluded", "email_address": "promo@store.com"},
                },
            ],
            "email_messages": [],
            "email_processing_records": [],
            "email_connections": [{"id": "conn-1"}],
            "audit_logs": [],
        }
    )
    fake_gmail = FakeGmailAPI(
        {
            "msg-approved": {
                "threadId": "t-1",
                "snippet": "Your Hydro bill is $142.50 CAD",
                "payload": {
                    "headers": [
                        {"name": "From", "value": "Hydro One <bills@hydroone.com>"},
                        {"name": "Subject", "value": "Your monthly bill"},
                    ]
                },
            },
            "msg-excluded": {
                "threadId": "t-2",
                "snippet": "50% off sale!",
                "payload": {
                    "headers": [
                        {"name": "From", "value": "Store Promo <promo@store.com>"},
                        {"name": "Subject", "value": "Big Sale"},
                    ]
                },
            },
            "msg-unregistered": {
                "threadId": "t-3",
                "snippet": "Random newsletter",
                "payload": {
                    "headers": [
                        {"name": "From", "value": "unknown@news.io"},
                        {"name": "Subject", "value": "Weekly digest"},
                    ]
                },
            },
        }
    )

    counts = asyncio.run(
        sync_connection_messages(
            user_id="user-1",
            connection={"id": "conn-1", "sync_status": "connected"},
            supabase_client=fake_sb,
            gmail_api=fake_gmail,
        )
    )

    assert counts["queued"] == 1
    assert counts["skipped_unapproved"] == 2
    statuses = {r["sender_permission_snapshot"]: r["status"] for r in fake_sb.db["email_processing_records"]}
    assert statuses["approved"] == "queued"
    assert statuses["excluded"] == "skipped_unapproved"
    assert statuses["unregistered"] == "skipped_unapproved"
