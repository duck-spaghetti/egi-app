"""Verify the worksheet and queue across the two independently authorized editing paths."""

import unittest
from uuid import uuid4

from app.backend.api.community.desk import API
from app.backend.api.community.editorial import EDIT
from checks.unified_fixture import installation
from checks.unified_native import login


class WorkspaceTests(unittest.TestCase):
    """Drive real HTTP sessions and transactions on the disposable catalogue."""

    @classmethod
    def setUpClass(cls):
        """Keep all samples and user accounts isolated to this class."""
        cls.site = cls.enterClassContext(installation())
        cls.cid = cls.site.example()

    def setUp(self):
        """Use two separate cookie jars even on a single origin."""
        self.client = self.enterContext(self.site.client())
        self.headers = login(self.client, self.site.password)
        self.other = self.enterContext(self.site.client())
        self.denied = login(self.other, self.site.other, "other")

    def send(self, path, body, expected=200):
        """Assert the HTTP outcome before inspecting each authorized receipt."""
        response = self.client.post(path, headers=self.headers, json=body)
        self.assertEqual(response.status_code, expected, path)
        return response.json()

    def test_rename(self):
        """Require one checked revision through replay, conflict, denial and bin restore."""
        create = dict(request_id=str(uuid4()), title="Roma")
        uid = self.send(API + "/create", create)["id"]
        rename = dict(id=uid, request_id=str(uuid4()), rev=0, title="Roma Nord", reason="Zona")
        for _ in range(2):
            self.assertEqual(self.send(API + "/rename", rename), {"rev": 1})
        self.assertEqual(self.send(API + "/create", create)["id"], uid)
        self.send(API + "/rename", dict(rename, title="Sud"), 409)
        self.send(API + "/rename", dict(rename, request_id=str(uuid4())), 409)
        self.assertEqual(self.other.post(API + "/rename", headers=self.denied, json=rename).status_code, 403)
        self.send(API + "/manage", dict(id=uid, action="trash", rev=1))
        self.send(API + "/rename", rename, 403)
        self.send(API + "/manage", dict(id=uid, action="restore", rev=2))
        row = self.client.get(API, params={"uid": uid}).json()["preps"][0]
        self.assertEqual((row["displayName"], row["rev"]), ("Roma Nord", 3))
        self.assertEqual(sum(event["action"] == "rename" for event in row["history"]), 1)

    def test_visitor_requires_private_preparation(self):
        """Refuse the direct manual path for incoming services, including a minimal name-only form."""
        from app.backend.api.community.catalogue_reports import Reports, VisitorRequest
        from checks.catalogue_samples import publish_sample

        target = self.site.fixture.target
        cid, _ = publish_sample(target, self.site.admin)
        self.site.curator(cid)
        reports = Reports(target)
        request = VisitorRequest()
        report = str(reports.submit(cid, request, "new_service", name="Punto Nuovo"))
        url = f"{EDIT}/{cid}/inbox/{report}"
        source = self.client.get(url + "/item").json()
        detail = self.client.get(url).json()
        entry = detail["entries"][0]["entry_id"]
        args = dict(catalogue_id=str(cid), report_id=report, entry_id=entry, revision=0, reason="Esame")
        body = dict(name="Punto Nuovo", original_language="it")
        self.send(EDIT + "/correct", dict(args, request_id=str(uuid4()), expected=source["version"], body=body), 409)
        self.send(EDIT + "/decision", dict(args, decision="accept", version=source["version"]), 409)
        self.assertTrue(detail["requires_preparation"])
        prepared = self.send(EDIT + "/prepare", dict(args, request_id=str(uuid4())))
        self.assertNotEqual(source["preparation_id"], prepared["preparation_id"])
        fixed = self.send(EDIT + "/correct", dict(args, revision=prepared["report_revision"], body=body,
                          request_id=str(uuid4()), expected=prepared["item_version"]))
        self.send(EDIT + "/decision", dict(args, decision="accept", revision=fixed["revision"], version=fixed["version"]))
        self.assertEqual(self.client.get(url + "/item").json()["preparation_id"], prepared["preparation_id"])
        self.assertEqual(self.other.get(API, params={"uid": prepared["preparation_id"]}).status_code, 403)

    def test_report_workspace(self):
        """Separate the private report worksheet, verify correction and accept its exact head."""
        cid = self.cid
        report = self.send(EDIT + "/manual", dict(catalogue_id=cid, request_id=str(uuid4()),
                                                  name="Sportello Girasole"))["report_id"]
        url = f"{EDIT}/{cid}/inbox/{report}"
        original = self.client.get(url + "/item").json()
        entry = self.client.get(url).json()["entries"][0]["entry_id"]
        intent = dict(report_id=report, catalogue_id=cid, entry_id=entry, revision=0,
                      request_id=str(uuid4()), reason="Verifica")
        prepared = self.send(EDIT + "/prepare", intent)
        self.assertEqual(self.send(EDIT + "/prepare", intent), prepared)
        self.assertEqual(self.other.post(EDIT + "/prepare", headers=self.denied, json=intent).status_code, 403)
        pid = prepared["preparation_id"]
        self.assertNotEqual(pid, original["preparation_id"])
        self.assertEqual(self.other.get(API, params={"uid": pid}).status_code, 403)
        linked = self.client.get(url + "/item").json()
        self.assertEqual((linked["preparation_id"], linked["version"]), (pid, prepared["item_version"]))
        self.assertEqual(self.client.get(API, params={"uid": pid}).json()["preps"][0]["rows"][0]["key"], report)
        self.send(EDIT + "/prepare", dict(intent, request_id=str(uuid4())), 409)
        body = dict(name="Sportello Girasole", original_language="it")
        current = dict(intent, request_id=str(uuid4()), revision=prepared["report_revision"], body=body)
        self.send(EDIT + "/correct", dict(current, expected=original["version"]), 409)
        fixed = self.send(EDIT + "/correct", dict(current, expected=linked["version"]))
        self.assertEqual(self.client.get(url + "/item").json()["version"], fixed["version"])
        decision = {key: value for key, value in intent.items() if key != "request_id"}
        self.send(EDIT + "/decision", dict(decision, revision=fixed["revision"], decision="accept",
                                            version=fixed["version"]))
        self.assertEqual(self.client.get(url).json()["entries"][0]["state"], "accepted")
        self.assertEqual(self.client.get("/api/public/areas").json(), [])


class DecisionGuardTests(unittest.TestCase):
    """Cover reopening and the precise report snapshot used for correction."""

    def test_old_acceptance_is_not_a_private_preparation(self):
        """An earlier direct acceptance cannot authorize another moderator after reopening."""
        from app.backend.api.community.report_actions import requires_sheet

        report = dict(kind="new_service", actor_id="previous", history=[
            {"action": "accept"}, {"action": "reopen"}])
        self.assertTrue(requires_sheet(report, "next"))
        self.assertFalse(requires_sheet(report, "previous"))
        prepared = dict(report, history=[
            {"action": "prepare"}, {"action": "accept"}, {"action": "reopen"}])
        self.assertFalse(requires_sheet(prepared, "next"))

    def test_reviewed_snapshot(self):
        """Use the authorized report only once and preserve the provider's revision check."""
        from unittest.mock import MagicMock
        from app.backend.api.community.editorial import execute
        from app.backend.api.community.report_actions import CorrectService

        target, db = MagicMock(), MagicMock()
        target.editor.return_value.__enter__.return_value = (db, {"actor_id": "moderator"})
        report = dict(kind="new_service", actor_id="moderator", revision=3, item_id=str(uuid4()), history=[])
        action = CorrectService(catalogue_id=uuid4(), report_id=uuid4(), entry_id=uuid4(), request_id=uuid4(),
                                expected=uuid4(), body={"name": "Prova"}, reason="Modifica", revision=3)

        def query(statement, args):
            """Model the authorization and the exact server-side revision guard."""
            if "report_detail" in statement:
                result = report
            elif "catalogue_overview" in statement:
                result = str(uuid4())
            elif "preparation_save" in statement:
                result = {"items": [{"item_version": str(uuid4())}]}
            else:
                self.assertIn("report_action", statement)
                self.assertEqual(args[3], 3)
                result = 4
            row = MagicMock()
            row.fetchone.return_value = (result,)
            return row

        db.execute.side_effect = query
        self.assertEqual(execute(target, "token", action)["revision"], 4)
        self.assertEqual(sum("report_detail" in call.args[0] for call in db.execute.call_args_list), 1)
