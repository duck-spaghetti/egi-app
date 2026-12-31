"""Publish synthetic data through the real review and activation contracts for private tests."""

from uuid import uuid4

from psycopg.types.json import Jsonb

from app.backend.api.community.catalogue_reports import Reports, VisitorRequest


def publish_sample(target, admin):
    """Create one remote listing from intake, including independent approval and activation."""
    with target.editor(admin, "catalogue_create", "catalogue_overview") as (db, _):
        db.execute("SELECT api.register_language('it','Italiano','Italian','ltr')")
        cid = db.execute("SELECT api.catalogue_create(%s,'handoff','Roma')", (uuid4(),)).fetchone()[0]
        prep = db.execute("SELECT api.catalogue_overview(%s)->>'intake_id'", (cid,)).fetchone()[0]
    reports = Reports(target)
    reports.set_enabled(admin, cid, True, "Open")
    report = reports.submit(cid, VisitorRequest(), "new_service", name="Remote")
    detail = reports.detail(admin, cid, report)
    with target.editor(admin, "preparation_save", "report_action", "adoption_stage") as (db, _):
        body = dict(name="Remote", original_language="it", delivery_mode="online",
                    contacts=[dict(channel="web", value="https://example.invalid", is_public=True)])
        item = dict(key=str(report), expected=detail["item_version"], kind="service", state="ready", body=body)
        saved = db.execute("SELECT api.preparation_save(%s,%s,%s,'Checked')",
                           (prep, uuid4(), Jsonb([item]))).fetchone()[0]
        version = db.execute("SELECT api.preparation_freeze(%s,%s,%s,'Checked')",
                             (prep, uuid4(), saved["revision"])).fetchone()[0]
        for i, decision in enumerate(("correction", "accept")):
            db.execute("SELECT api.report_action(%s,%s,%s,%s,%s,'Verified',%s)",
                       (cid, report, detail["entries"][0]["entry_id"], i, decision,
                        saved["items"][0]["item_version"]))
        revision = db.execute("SELECT api.catalogue_overview(%s)", (cid,)).fetchone()[0]["revision"]
        stage = db.execute("SELECT api.adoption_stage(%s,%s,%s,%s,%s)",
                           (cid, prep, version, uuid4(), revision)).fetchone()[0]
        db.execute("SELECT api.adoption_apply(%s,%s,%s,'Selected')", (cid, stage["adoption_id"], stage["token"]))
    with target.editor(admin, "release_freeze") as (db, _):
        revision = db.execute("SELECT api.catalogue_overview(%s)", (cid,)).fetchone()[0]["revision"]
        release = db.execute("SELECT api.release_freeze(%s,%s,%s,NULL,'Checked')",
                             (cid, uuid4(), revision)).fetchone()[0]
    with target.editor(admin, "release_review") as (db, _):
        approval = db.execute("SELECT api.release_review(%s,%s,true,'Approved')", (cid, release)).fetchone()[0]
    with target.editor(admin, "release_activate") as (db, _):
        db.execute("SELECT api.release_activate(%s,%s,%s,NULL,'Publish')", (cid, release, approval))
    return cid, str(release)
