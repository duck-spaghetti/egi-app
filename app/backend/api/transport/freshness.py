"""Check acquisition and publisher times independently for each realtime component."""

MAX_AGE_SECONDS = 180


def recent(clock, now, *, publisher=True):
    """Exclude future, missing and out-of-range observations without numeric coercion."""
    keys = ("fetched_epoch", "feed_timestamp") if publisher else ("fetched_epoch",)
    return isinstance(clock, dict) and all(
        type(clock.get(key)) in (int, float) and now - MAX_AGE_SECONDS <= clock[key] <= now
        for key in keys
    )
