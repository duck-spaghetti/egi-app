"""Start a disposable local editor using only the pinned synthetic rehearsal cluster."""

import argparse
import getpass

import uvicorn

from app.backend.api.moderation.auth import MIN_PASSWORD
from app.backend.main import create_app
from checks.unified_fixture import installation


def main():
    """Prompt privately and bind the test application only to loopback."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=55149)
    parser.add_argument("--example", action="store_true", help="Create an unpublished synthetic Roma catalogue")
    args = parser.parse_args()
    if not 1024 <= args.port <= 65535:
        parser.error("Choose an unprivileged loopback port")
    password = getpass.getpass(f"Password temporanea per debug (minimo {MIN_PASSWORD} caratteri): ")
    if len(password) < MIN_PASSWORD:
        parser.error("Password troppo breve")
    print("Preparazione del database temporaneo. Alla chiusura i dati di prova verranno eliminati.")
    with installation(password=password) as site:
        if args.example:
            site.example()
            print("Catalogo di prova Roma pronto in Community. Nessun servizio pubblicato.")
        app = create_app(site.configuration())
        uvicorn.run(app, host="127.0.0.1", port=args.port, access_log=False, proxy_headers=False)


if __name__ == "__main__":
    main()
