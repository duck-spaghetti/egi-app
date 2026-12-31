"""Replay the private 2026-11-27 timetable in the disposable HTTP child only."""
from contextlib import contextmanager
from datetime import datetime
import sys
from unittest.mock import patch

import uvicorn

from app.backend.api.transport import departures, network, service


class PilotClock(datetime):
    """Keep schedule queries on a covered service day regardless of the runner date."""

    @classmethod
    def now(cls, tz=None):
        """Return the same instant in the caller's requested timezone."""
        noon = cls(2026, 11, 27, 12, tzinfo=departures.ROME)
        return noon.astimezone(tz) if tz is not None else noon.astimezone().replace(tzinfo=None)


@contextmanager
def replay_transport():
    """Freeze only the transport readers, leaving resource and server deadlines live."""
    with (patch.object(network, 'datetime', PilotClock),
          patch.object(departures, 'datetime', PilotClock),
          patch.object(service, 'datetime', PilotClock)):
        yield


if __name__ == '__main__':
    with replay_transport():
        uvicorn.run('app.backend.main:app', fd=int(sys.argv[1]), access_log=False)
