from typing import Any
from app.core.supabase import get_supabase_admin


def write_audit_log(
    *,
    actor_user_id: str,
    action: str,
    resource_type: str,
    resource_id: str | None = None,
    household_id: str | None = None,
    metadata: dict[str, Any] | None = None,
) -> None:
    """Record an auditable security/privacy/household event (never store tokens or email bodies)."""
    client = get_supabase_admin()
    client.table("audit_logs").insert(
        {
            "actor_user_id": actor_user_id,
            "household_id": household_id,
            "action": action,
            "resource_type": resource_type,
            "resource_id": resource_id,
            "metadata": metadata or {},
        }
    ).execute()
