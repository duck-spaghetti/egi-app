"""Exercise the unified HTTP surface with real catalogue sessions and no legacy store."""

import re
import unittest
from uuid import uuid4

from app.backend.api.community.desk import API, LIBRARY
from checks.unified_fixture import installation


ORIGIN = {"Origin": "http://127.0.0.1"}


def login(client, password, name="debug", *, code=""):
    """Authenticate in Community and extract the per-session CSRF proof from the shell."""
    response = client.post("/moderazione/accedi", headers=ORIGIN, data={"login": name, "password": password, "code": code})
    if response.status_code != 303 or response.headers.get("location") != LIBRARY:
        raise AssertionError(f"Unexpected sign-in status {response.status_code}")
    shell = client.get(LIBRARY)
    found = re.search('data-csrf="([0-9a-f]{64})"', shell.text)
    if not found:
        raise AssertionError(f"Missing session proof on library page ({shell.status_code})")
    return {**ORIGIN, "X-EGI-CSRF": found[1]}


class UnifiedTests(unittest.TestCase):
    """Keep one physical database across independent application instances."""

    @classmethod
    def setUpClass(cls):
        """Own an isolated database and two unrelated real accounts."""
        cls.install = cls.enterClassContext(installation())

    def test_public(self):
        """The public-only profile neither mounts the desk nor seeds an empty database."""
        with self.install.client("public") as client:
            for path in ("/moderazione", LIBRARY, API, "/api/worksheet", "/community/preparazioni"):
                self.assertEqual(client.get(path).status_code, 404, path)
            self.assertEqual(client.get("/health").json()["services"], 0)
            self.assertEqual(client.get("/api/public/areas").json(), [])
            self.assertNotIn("/moderazione", client.get("/community/cataloghi").text)
            self.assertEqual(client.get("/community/assets/operator.mjs").status_code, 200)
            self.assertEqual(client.get("/community/assets/secret.json").status_code, 404)

    def test_navigation(self):
        """Keep language, catalogue and territory across login and discard all opaque redirect inputs."""
        with self.install.client() as client:
            context = {"lang": "fr", "catalogue_id": str(uuid4()), "territory_id": str(uuid4())}
            query = "&".join(k + "=" + v for k, v in context.items())
            denied = client.get("/community?catalogue_id=invalid")
            self.assertEqual(denied.status_code, 422)
            self.assertEqual(client.get("/community?" + query + "&lang=it").status_code, 422)
            landing = client.get("/community?" + query + "&next=//invalid.example")
            self.assertEqual(landing.headers["location"], "/community/cataloghi?" + query)
            form = client.get("/moderazione?" + query)
            for name, value in context.items():
                self.assertIn(f'name="{name}" value="{value}"', form.text)
            signed = client.post("/moderazione/accedi", headers=ORIGIN, data={
                **context, "next": "//invalid.example", "login": "debug", "password": self.install.password})
            self.assertEqual(signed.headers["location"], LIBRARY + "?" + query)
            private = client.get(signed.headers["location"])
            self.assertIn('/map?' + query.replace("&", "&amp;"), private.text)
            csrf = re.search('data-csrf="([0-9a-f]{64})"', private.text)[1]
            out = client.post("/moderazione/esci", headers=ORIGIN, data={**context, "form_token": csrf})
            self.assertEqual(out.headers["location"], "/community/cataloghi?" + query)

    def test_private_restart(self):
        """Create, edit, freeze, sign out, restart, resume and deny an unrelated account."""
        with self.install.client() as client:
            self.assertEqual(client.get("/community").headers["location"], "/community/cataloghi")
            self.assertIn("/moderazione", client.get("/community/cataloghi").text)
            self.assertEqual(client.get(LIBRARY).status_code, 401)
            self.assertEqual(client.post("/moderazione/accedi", data={"login": "debug"}).status_code, 403)
            headers = login(client, self.install.password)
            first = client.get(API)
            self.assertEqual(first.headers["x-egi-data-status"], "private-community")
            self.assertEqual(first.headers["cache-control"], "no-store")
            self.assertEqual(first.json()["preps"], [])
            create = {"request_id": str(uuid4()), "title": "Preparazione di prova"}
            self.assertEqual(client.post(API + "/create", json=create, headers=ORIGIN).status_code, 403)
            created = client.post(API + "/create", json=create, headers=headers)
            self.assertEqual(created.status_code, 200)
            uid = created.json()["id"]
            self.assertEqual(client.post(API + "/create", json=create, headers=headers).json()["id"], uid)
            conflict = client.post(API + "/create", json=dict(create, title="Diversa"), headers=headers)
            self.assertEqual(conflict.status_code, 409)
            self.assertEqual(client.get(API).json()["preps"][0]["rev"], 0)
            empty = {"id": uid, "request_id": str(uuid4()), "rev": 0}
            frozen = client.post(API + "/freeze", json=empty, headers=headers).json()["version"]
            item = {"key": "org", "kind": "organization", "state": "partial",
                    "expected": None, "body": {"name": "Prima associazione"}}
            save = {"id": uid, "request_id": str(uuid4()), "rows": [item], "reason": "Verifica"}
            result = client.post(API + "/save", json=save, headers=headers)
            self.assertEqual(result.status_code, 200)
            self.assertEqual(result.json()["revision"], 2)
            self.assertEqual(client.post(API + "/save", headers=headers, json=save).json(), result.json())
            self.assertEqual(client.post(API + "/save", headers=headers,
                                         json=dict(save, request_id=str(uuid4()))).status_code, 409)
            cookie = client.cookies.get("egi_moderation")
            logout = client.post("/moderazione/esci", data={"form_token": headers["X-EGI-CSRF"]}, headers=ORIGIN)
            self.assertEqual(logout.status_code, 303)
            self.assertEqual(client.get(API, headers={"Cookie": "egi_moderation=" + cookie}).status_code, 403)
        with self.install.client() as client:
            headers = login(client, self.install.password)
            self.assertIn(create["title"], client.get(f"{LIBRARY}/{uid}/foglio").text)
            current = client.get(API, params={"uid": uid}).json()["preps"][0]
            self.assertEqual((current["id"], current["rows"][0]["name"]), (uid, "Prima associazione"))
            old = client.get(API, params={"uid": uid, "version": frozen}).json()["preps"][0]
            self.assertEqual(old["rows"], [])
            self.assertEqual(client.post(API + "/manage", headers=headers,
                                         json={"id": uid, "rev": 2, "action": "trash"}).status_code, 200)
            self.assertTrue(client.get(API).json()["preps"][0]["trashed"])
            self.assertIn(client.get(f"{LIBRARY}/{uid}/foglio").status_code, (403, 404))
            self.assertEqual(client.post(API + "/manage", headers=headers,
                                         json={"id": uid, "rev": 3, "action": "restore"}).status_code, 200)
        with self.install.client() as other:
            other_headers = login(other, self.install.other, "other")
            self.assertEqual(other.get(API).json()["preps"], [])
            for url in (f"{LIBRARY}/{uid}/foglio", f"{API}?uid={uid}", f"{API}/file/{uid}"):
                self.assertIn(other.get(url).status_code, (403, 404))
            self.assertEqual(other.post(API + "/freeze", headers=other_headers, json=empty).status_code, 403)
