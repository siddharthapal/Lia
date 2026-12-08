from app.api.v1.obligations import _load_accessible_obligations
from tests.test_sprint3_ai import FakeSupabaseV3


def test_household_tenant_isolation_private_vs_shared():
    """
    PRD Page 7 & Beta Criterion #8:
    Partner B in the same household must ONLY see Partner A's explicitly shared obligations,
    NEVER Partner A's private obligations.
    """
    fake_sb = FakeSupabaseV3(
        {
            "household_members": [
                {"household_id": "hh-1", "user_id": "alice", "role": "owner"},
                {"household_id": "hh-1", "user_id": "bob", "role": "member"},
            ],
            "obligations": [
                {
                    "id": "ob-alice-private",
                    "owner_user_id": "alice",
                    "household_id": "hh-1",
                    "type": "event",
                    "title": "Alice Private Doctor Visit",
                    "status": "pending",
                    "visibility": "private",
                },
                {
                    "id": "ob-alice-shared",
                    "owner_user_id": "alice",
                    "household_id": "hh-1",
                    "type": "bill",
                    "title": "NB Power Household Bill",
                    "status": "pending",
                    "visibility": "shared",
                },
                {
                    "id": "ob-bob-private",
                    "owner_user_id": "bob",
                    "household_id": "hh-1",
                    "type": "task",
                    "title": "Bob Personal Errand",
                    "status": "pending",
                    "visibility": "private",
                },
            ],
            "sharing_permissions": [
                {
                    "obligation_id": "ob-alice-shared",
                    "household_id": "hh-1",
                    "shared_by": "alice",
                    "shared_with_user_id": None,
                    "access_level": "edit",
                }
            ],
        }
    )

    # Bob asking for 'all' sees his own private task + Alice's SHARED bill, NEVER Alice's private doctor visit
    bob_all = {o["id"] for o in _load_accessible_obligations(fake_sb, "bob", scope="all")}
    assert "ob-bob-private" in bob_all
    assert "ob-alice-shared" in bob_all
    assert "ob-alice-private" not in bob_all

    # Bob asking for 'shared' sees ONLY Alice's shared bill
    bob_shared = {o["id"] for o in _load_accessible_obligations(fake_sb, "bob", scope="shared")}
    assert bob_shared == {"ob-alice-shared"}

    # Bob asking for 'mine' sees ONLY his own private task
    bob_mine = {o["id"] for o in _load_accessible_obligations(fake_sb, "bob", scope="mine")}
    assert bob_mine == {"ob-bob-private"}

    # Alice asking for 'all' sees both of her own items, NEVER Bob's private errand
    alice_all = {o["id"] for o in _load_accessible_obligations(fake_sb, "alice", scope="all")}
    assert alice_all == {"ob-alice-private", "ob-alice-shared"}
    assert "ob-bob-private" not in alice_all
