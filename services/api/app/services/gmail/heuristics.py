from email.utils import parseaddr
import re

# 12 PRD §3.2 Administration Categories
PRD_CATEGORIES = [
    "Appointments and healthcare",
    "School and children's activities",
    "Bills and utilities",
    "Insurance and renewals",
    "Subscriptions and memberships",
    "Banking and financial notifications",
    "Government and official correspondence",
    "Travel and bookings",
    "Home maintenance and services",
    "Shopping, deliveries and returns",
    "Work and personal commitments",
    "Other important administrative responsibilities",
]

# Heuristic rules on sender email/domain/display name ONLY (never email body)
_DOMAIN_RULES: list[tuple[tuple[str, ...], str, float]] = [
    (
        ("classdojo", "remind.com", "parentsquare", "seesaw", "bloomz", "daycare", "school", "tdsb", "yrdsb", "peelschools"),
        "School and children's activities",
        0.90,
    ),
    (
        ("hydro", "enbridge", "rogers", "bell.ca", "telus", "fido", "koodo", "virginplus", "torontohydro", "bchydro", "utility", "waterbill"),
        "Bills and utilities",
        0.90,
    ),
    (
        ("zocdoc", "mychart", "clinic", "dental", "dentist", "optometry", "pharmacy", "lifelabs", "dynacare", "health", "medical"),
        "Appointments and healthcare",
        0.85,
    ),
    (
        ("intact", "aviva", "belairdirect", "sonnet", "sunlife", "manulife", "canadalife", "desjardins", "insurance"),
        "Insurance and renewals",
        0.85,
    ),
    (
        ("netflix", "spotify", "apple.com", "youtube", "disney", "primevideo", "patreon", "substack", "adobe"),
        "Subscriptions and memberships",
        0.80,
    ),
    (
        ("rbc", "td.com", "bmo", "scotiabank", "cibc", "tangerine", "simplii", "eqbank", "wealthsimple", "questrade", "interac"),
        "Banking and financial notifications",
        0.85,
    ),
    (
        ("canada.ca", "cra-arc", "servicecanada", "ontario.ca", "gov.bc.ca", "quebec.ca", "toronto.ca", "serviceontario"),
        "Government and official correspondence",
        0.90,
    ),
    (
        ("aircanada", "westjet", "porter", "expedia", "booking.com", "airbnb", "viarail", "uber", "lyft"),
        "Travel and bookings",
        0.85,
    ),
    (
        ("amazon", "canadapost", "ups.com", "fedex", "purolator", "dhl", "shopify", "bestbuy", "walmart"),
        "Shopping, deliveries and returns",
        0.75,
    ),
]


def parse_sender_header(from_header: str) -> tuple[str, str, str]:
    """Return (normalized_email, display_name, domain) from a From header."""
    display_name, email_addr = parseaddr(from_header or "")
    normalized = email_addr.strip().lower()
    if not normalized and "@" in (from_header or ""):
        match = re.search(r"[\w.+-]+@[\w.-]+\.[a-zA-Z]{2,}", from_header)
        if match:
            normalized = match.group(0).lower()
    domain = normalized.split("@", 1)[1] if "@" in normalized else ""
    return normalized, display_name.strip().strip('"'), domain


def suggest_sender_category(
    email_address: str,
    display_name: str = "",
) -> tuple[str | None, float | None]:
    """Suggest a PRD category from metadata only (no email body inspected)."""
    haystack = f"{email_address} {display_name}".lower()
    for keywords, category, confidence in _DOMAIN_RULES:
        if any(kw in haystack for kw in keywords):
            return category, confidence
    return None, None


_NOISE_SUBJECT_PATTERNS = (
    "you earned a dividend",
    "your order has been filled",
    "this week's savings",
    "weekly savings",
    "weekly flyer",
    "deals of the week",
    "flash sale",
    "% off",
    "exclusive offer",
    "limited time offer",
    "new sign-in",
    "security alert",
)


def is_obvious_non_obligation(subject: str | None, snippet: str | None = None) -> bool:
    """
    Conservative pre-AI filter for high-volume non-obligations (e.g. stock dividends,
    trade fills, retail promo flyers) so they never waste Gemini calls or crowd out bills.
    """
    subj = (subject or "").lower().strip()
    if not subj:
        return False
    # Never filter out anything explicitly mentioning a bill, invoice, payment, appointment, or renewal
    keep_keywords = ("bill", "invoice", "payment", "statement", "due", "appointment", "renewal", "school", "daycare", "booking", "reservation")
    if any(k in subj for k in keep_keywords):
        return False
    return any(p in subj for p in _NOISE_SUBJECT_PATTERNS)
