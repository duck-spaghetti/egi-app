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
    parser.add_argument("--samples", action="store_true", help="Prepare reviewed CSV and JSON fixtures and Roma")
    parser.add_argument("--layers", action="store_true", help="Read selected local map files with synthetic timetables")
    args = parser.parse_args()
    if not 1024 <= args.port <= 65535:
        parser.error("Choose an unprivileged loopback port")
    password = getpass.getpass(f"Password temporanea per debug (minimo {MIN_PASSWORD} caratteri): ")
    if len(password) < MIN_PASSWORD:
        parser.error("Password troppo breve")
    print("Preparazione del database temporaneo. Alla chiusura i dati di prova verranno eliminati.")
    with installation(password=password) as site:
        overrides = {}
        if args.example or args.samples:
            site.example()
            print("Catalogo di prova Roma pronto in Community. Nessun servizio pubblicato.")
        partner = None
        if args.layers:
            from checks.roma_layers import enable
            partner = enable(site)
            print("Cartografia locale di Roma. Orari e dati di prova sintetici.")
        if args.samples:
            from checks.worksheet_fixture import originals, stores
            overrides["preparation_storage"] = stores(site.fixture.path)
            originals(site, partner=partner)
            print("Tre originali di prova disponibili in Preparazioni. Apri Roma-demo.csv e associa le colonne.")
        app = create_app(site.configuration(), overrides)
        uvicorn.run(app, host="127.0.0.1", port=args.port, access_log=False, proxy_headers=False)


if __name__ == "__main__":
    main()
