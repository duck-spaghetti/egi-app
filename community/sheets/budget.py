"""Private monthly ledger, in nanodollars. No outbound transport or credentials."""

from datetime import datetime, timezone
from hashlib import sha256
import json

LIMIT = 10_000_000_000
# Standard short-context text, USD per billionth of a dollar per token, 24 Dec 2026.
RATES = {"gpt-6-luna": (100, 500), "gpt-6.1-terra": (1000, 5000)}


def month():
    """Use a single UTC month boundary."""
    return datetime.now(timezone.utc).strftime("%Y-%m")


def summary(db):
    """Count uncertain charges as reserved until settlement."""
    rows = db.execute(
        """select prep,operation,model,state,sum(reserved),sum(actual),sum(tokens)
        from ledger where month=%s group by prep,operation,model,state""",
        (month(),),
    ).fetchall()
    return dict(
        limit=LIMIT,
        spent=sum(r[5] or 0 for r in rows),
        pending=sum(r[4] for r in rows if r[3] != "settled"),
        rows=rows,
    )
