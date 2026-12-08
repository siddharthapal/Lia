import base64
import html
import re
from typing import Any

MAX_BODY_CHARS = 30_000

_SCRIPT_STYLE_RE = re.compile(r"<(script|style|head)[^>]*>.*?</\1>", re.IGNORECASE | re.DOTALL)
_TAG_RE = re.compile(r"<[^>]+>")
_MULTI_NEWLINE_RE = re.compile(r"\n{3,}")
_MULTI_SPACE_RE = re.compile(r"[ \t]{2,}")


def _decode_b64url(data: str) -> str:
    if not data:
        return ""
    padding = "=" * (-len(data) % 4)
    try:
        return base64.urlsafe_b64decode(data + padding).decode("utf-8", errors="replace")
    except Exception:
        return ""


def strip_html_to_text(raw_html: str) -> str:
    """Convert HTML email body into clean plain text without storing raw HTML."""
    text = _SCRIPT_STYLE_RE.sub(" ", raw_html)
    text = re.sub(r"<(br|p|div|tr|li|h[1-6])[^>]*>", "\n", text, flags=re.IGNORECASE)
    text = _TAG_RE.sub(" ", text)
    text = html.unescape(text)
    text = _MULTI_SPACE_RE.sub(" ", text)
    lines = [line.strip() for line in text.splitlines()]
    cleaned = "\n".join(line for line in lines if line)
    return _MULTI_NEWLINE_RE.sub("\n\n", cleaned).strip()


def extract_clean_body_from_gmail_payload(gmail_message: dict[str, Any]) -> str:
    """
    Walk Gmail MIME payload in-memory; prefer text/plain, fall back to stripped text/html.
    Truncates at MAX_BODY_CHARS to control token usage.
    """
    plain_parts: list[str] = []
    html_parts: list[str] = []

    def _walk(part: dict[str, Any]) -> None:
        mime = (part.get("mimeType") or "").lower()
        body_data = part.get("body", {}).get("data")
        if mime == "text/plain" and body_data:
            plain_parts.append(_decode_b64url(body_data))
        elif mime == "text/html" and body_data:
            html_parts.append(_decode_b64url(body_data))
        for child in part.get("parts") or []:
            _walk(child)

    payload = gmail_message.get("payload") or {}
    _walk(payload)

    if plain_parts:
        raw = "\n\n".join(plain_parts).strip()
        cleaned = _MULTI_NEWLINE_RE.sub("\n\n", raw)
    elif html_parts:
        cleaned = strip_html_to_text("\n\n".join(html_parts))
    else:
        cleaned = (gmail_message.get("snippet") or "").strip()

    if len(cleaned) > MAX_BODY_CHARS:
        cleaned = cleaned[:MAX_BODY_CHARS]
    return cleaned
