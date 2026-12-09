import asyncio
import json
from typing import Any

import httpx

from app.core.config import settings
from app.services.gmail.heuristics import PRD_CATEGORIES

GEMINI_MODEL = "gemini-flash-lite-latest"
GEMINI_FALLBACK_MODELS = ["gemini-flash-lite-latest", "gemini-3.1-flash-lite", "gemini-3.5-flash-lite"]
GEMINI_BASE_URL = "https://generativelanguage.googleapis.com/v1beta/models"

SYSTEM_PROMPT = f"""You are LifeAdmin's household administration AI for Canadian families.
Extract actionable household obligations from approved emails into strict JSON.

Allowed categories (pick the single best match):
{json.dumps(PRD_CATEGORIES)}

Rules:
1. Return ONLY valid JSON matching the exact schema below.
2. One email may contain 0, 1, or multiple obligations (e.g. a school email with both a field trip event AND a permission form task).
3. A bill is its own financial obligation (type="bill") — do NOT also create a duplicate "task" to pay the bill.
4. A scheduled appointment/event (type="event") is NOT also a duplicate "task".
5. Resolve relative dates (like "next Friday") using the email's received_at date. Output ISO dates YYYY-MM-DD and ISO datetimes YYYY-MM-DDTHH:MM:SS.
6. Default currency to "CAD" unless another currency (e.g. USD) is explicitly stated.
7. Classify action_type accurately:
   - "new": brand new obligation or unpaid bill with an upcoming due date
   - "update": reschedules or modifies an existing booking/bill/renewal
   - "cancel": cancels an existing booking/event/subscription
   - "complete": payment confirmation, receipt, "you made a payment", or completed obligation (NEVER classify a receipt/payment confirmation as "new")
   - "duplicate": reminder/re-confirmation of an already scheduled item
   - "info_only": useful notice with no required deadline/action
   - "none": promotional, spam, marketing upsells, credit card promotional rate/balance-transfer/pre-approval offers, optional webinars, or irrelevant emails (MUST return `extractions: []`)
8. Never invent dates, amounts, or references not present in the email.
9. Only extract REAL household responsibilities (bills owed, renewals, scheduled appointments, required school/government/return actions). Optional bank/retailer promotional offers (e.g. "activate 4.99% promotional interest rate") are NEVER obligations.

Required JSON schema:
{{
  "ai_summary": "1-2 sentence plain-English summary of this email",
  "detected_category": "one of the 12 allowed categories",
  "action_type": "new | update | cancel | complete | duplicate | info_only | none",
  "extractions": [
    {{
      "extraction_type": "task | event | bill | renewal | info",
      "category": "one of the 12 allowed categories",
      "title": "concise human-readable title",
      "description": "optional short details",
      "provider_name": "company, clinic, school, or service name (or null)",
      "due_date": "YYYY-MM-DD or null",
      "start_at": "YYYY-MM-DDTHH:MM:SS or null (for events)",
      "end_at": "YYYY-MM-DDTHH:MM:SS or null (for events)",
      "location": "address or location or null",
      "amount": 123.45 or null,
      "currency": "CAD",
      "account_ref": "masked ref / last 4 digits or null",
      "booking_ref": "confirmation/booking code or null",
      "recurrence_rule": "monthly | quarterly | annual | null (for renewals)",
      "priority": "low | medium | high | urgent",
      "llm_confidence": 0.0 to 1.0
    }}
  ]
}}
"""


async def extract_from_email_with_gemini(
    *,
    from_address: str,
    from_name: str | None,
    subject: str | None,
    received_at: str,
    body_text: str,
    api_key: str | None = None,
) -> tuple[dict[str, Any], dict[str, Any]]:
    """Call Gemini Flash in strict JSON mode. Returns (parsed_json, token_usage)."""
    key = api_key or settings.gemini_api_key
    if not key:
        raise RuntimeError("GEMINI_API_KEY is not configured")

    user_prompt = (
        f"From: {from_name or ''} <{from_address}>\n"
        f"Subject: {subject or '(no subject)'}\n"
        f"Received At (UTC): {received_at}\n\n"
        f"Email Content:\n{body_text}"
    )

    payload = {
        "systemInstruction": {"parts": [{"text": SYSTEM_PROMPT}]},
        "contents": [{"role": "user", "parts": [{"text": user_prompt}]}],
        "generationConfig": {
            "temperature": 0.1,
            "responseMimeType": "application/json",
        },
    }

    last_exc: Exception | None = None
    data: dict[str, Any] | None = None
    async with httpx.AsyncClient(timeout=35) as client:
        for attempt, model_name in enumerate(GEMINI_FALLBACK_MODELS):
            url = f"{GEMINI_BASE_URL}/{model_name}:generateContent"
            try:
                resp = await client.post(
                    url,
                    headers={"x-goog-api-key": key},
                    json=payload,
                )
                if resp.status_code in (429, 500, 502, 503, 504):
                    last_exc = httpx.HTTPStatusError(
                        f"Transient HTTP {resp.status_code} from {model_name}",
                        request=resp.request,
                        response=resp,
                    )
                    await asyncio.sleep(0.6 * (attempt + 1))
                    continue
                resp.raise_for_status()
                data = resp.json()
                break
            except (httpx.TimeoutException, httpx.TransportError) as exc:
                last_exc = exc
                await asyncio.sleep(0.6 * (attempt + 1))

    if data is None:
        raise last_exc or RuntimeError("All Gemini extraction attempts failed")

    text_out = (
        data.get("candidates", [{}])[0]
        .get("content", {})
        .get("parts", [{}])[0]
        .get("text", "{}")
    )
    usage = data.get("usageMetadata") or {}
    parsed = json.loads(text_out)
    return parsed, usage
