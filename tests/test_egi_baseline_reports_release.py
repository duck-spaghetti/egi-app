"""Exercise file-free visitor intake over HTTP against the pinned private catalogue."""

import secrets
import unittest
from uuid import uuid4

from app.backend.api.community.catalogue_reports import Reports
from app.backend.api.community.visitors import SUBMIT
from checks.catalogue_samples import publish_sample
from checks.unified_fixture import installation
from checks.unified_native import ORIGIN


def suggestion(cid, kind="general", **kwargs):
    """Allocate independent private intent and status secrets for a synthetic visitor."""
    return dict(catalogue_id=str(cid), kind=kind, code=secrets.token_urlsafe(32),
                request_id=str(uuid4()), text="Sportello il martedì", **kwargs)


class Visitors(unittest.TestCase):
    """Submit consistently as a visitor, including when staff are also logged in."""

    @classmethod
    def setUpClass(cls):
        """Create a real active listing with intake enabled and general reports disabled."""
        fixture = installation()
        cls.site = fixture.__enter__()
        cls.addClassCleanup(fixture.__exit__, None, None, None)
        cls.cid, cls.release = publish_sample(cls.site.fixture.target, cls.site.admin)

    def test_receipt_replay_and_privacy(self):
        """Reject a changed payload and return only the allowed receipt state on replay."""
        reports = Reports(self.site.fixture.target)
        with self.site.client("public") as client:
            response = client.get("/community/segnala", params={"catalogue_id": self.cid})
            self.assertEqual(response.status_code, 200)
            self.assertIn("no-store", response.headers["cache-control"])
            body = suggestion(self.cid, contact=dict(consent=True, email="a@example.invalid"))
            self.assertEqual(client.post(SUBMIT, headers=ORIGIN, json=body).status_code, 403)
            reports.configure(self.site.admin, self.cid, 0, dict(general=True), "Open general")
            for _ in range(2):
                result = client.post(SUBMIT, headers=ORIGIN, json=body)
                self.assertEqual(result.status_code, 200)
                self.assertEqual(result.json(), {"status": "received"})
            response = client.post(SUBMIT, headers=ORIGIN, json=dict(body, text="Different"))
            self.assertEqual(response.status_code, 409)
            status = SUBMIT + "/stato"
            self.assertEqual(client.post(status, headers=ORIGIN, json={"code": body["code"]}).json(),
                             {"status": "received"})
            unknown = client.post(status, headers=ORIGIN, json={"code": secrets.token_urlsafe(32)})
            self.assertEqual(unknown.status_code, 404)
            self.assertNotIn("code", unknown.text)
            self.assertEqual(client.post(status + "?code=invalid", headers=ORIGIN, json={}).status_code, 422)
            self.assertEqual(client.get(status).status_code, 405)

    def test_target_and_form(self):
        """Reject unknown fields, files, missing consent, untrusted origins and invisible targets."""
        with self.site.client() as client:
            bundle = client.get(f"/api/cataloghi/{self.cid}").json()
            version = bundle["rows"][0]["version"]
            body = suggestion(self.cid, "listing", version=version)
            for change in (dict(version=None), dict(contact={"email": "visitor@example.invalid"}),
                           dict(lon=0), dict(lon=2, lat=-91), dict(uploads=[]), dict(public_ai=True),
                           dict(urls=["https://user@example.invalid/x"]), dict(code="a" * 42)):
                self.assertEqual(client.post(SUBMIT, headers=ORIGIN, json=dict(body, **change)).status_code, 422)
            self.assertEqual(client.post(SUBMIT, json=body).status_code, 403)
            self.assertEqual(client.post(SUBMIT, headers=ORIGIN, json=dict(body, text="x"*131072)).status_code, 413)
            self.assertIn(client.post(SUBMIT, headers=ORIGIN, json=dict(body, version=str(uuid4()))).status_code,
                          (403, 404, 409, 422))
            self.assertEqual(client.post(SUBMIT, headers=ORIGIN, json=body).status_code, 200)
            new = suggestion(self.cid, "new_service", name="Centro Verde", address="Via di prova 23",
                             access="Su appuntamento", lat=41.9, lon=12.4, urls=["https://example.invalid"])
            self.assertEqual(client.post(SUBMIT, headers=ORIGIN, json=new).status_code, 200)
