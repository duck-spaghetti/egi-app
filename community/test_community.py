"""Integration checks on an isolated test database with migration 166 applied."""
import os
import unittest
from uuid import uuid4
from fastapi.testclient import TestClient
from .main import app,desk
from .store import connection
from .sheets.repository import process

HOST="http://127.0.0.1"
public=TestClient(app,base_url=HOST,client=("127.0.0.1",3333),headers={"origin":HOST})
private=TestClient(desk,base_url=HOST,client=("127.0.0.1",3333),headers={"origin":HOST})
route="/api/community/segnalazioni"


class Visibility(unittest.TestCase):
    def test_map_return(self):
        for client in (public, private):
            self.assertIn('href="/map"', client.get("/community/segnala").text)
            response = client.get("/map", follow_redirects=False)
            self.assertEqual(response.status_code, 307)
            self.assertEqual(response.headers["location"], os.getenv("COMMUNITY_MAP_URL", "http://127.0.0.1:4348/map"))

    def test_shared_service_icons(self):
        for client in (public, private):
            for icon in ("categories/istruzione", "categories/multiservizi",
                         "default/direction", "ui/phone"):
                with self.subTest(icon=icon, client=client):
                    response = client.get(f"/static/assets/icons/{icon}.svg")
                    self.assertEqual(response.status_code, 200)
                    self.assertIn("image/svg+xml", response.headers["content-type"])

    def test_operator_routes_absent(self):
        for path in ["/api/worksheet","/api/coda","/community/preparazioni","/community/ia","/community/moderazione"]:
            self.assertEqual(public.get(path).status_code,404)
        self.assertEqual(public.post(route,json={},headers={"origin":"http://example.org"}).status_code,403)
        self.assertEqual(public.post(route,json={"catalogue":"roma"}).status_code,422)


@unittest.skipUnless(os.getenv("PGDATABASE")=="community_r022_test","requires disposable test database")
class Flow(unittest.TestCase):
    def test_report(self):
        data=dict(receipt=str(uuid4()),name="Mensa test",description="Pasti caldi",address="Via Roma 1, Roma")
        for _ in range(2):
            self.assertEqual(public.post(route,json=data).status_code,200)
        self.assertEqual(public.post(route,json={**data,"name":"Altro"}).status_code,409)
        with connection(True) as db:
            rid,box=db.execute("select r.id,a.inbox from reports r join assignments a on r.id=a.report where receipt=%s",(data["receipt"],)).fetchone()
            self.assertEqual(box,"general")
            for _ in range(2):
                db.execute("INSERT INTO catalogues(id,name,area) values (%s,'test',public.ST_Multi(public.ST_MakeEnvelope(12,41,13,42,4326)))",(str(uuid4()),))
        position=dict(lat=41.9,lng=12.5,revision=1)
        endpoint=f"/api/coda/{rid}/posizione"
        self.assertEqual(private.post(endpoint,json=position).status_code,200)
        self.assertEqual(private.post(endpoint,json=position).status_code,409)
        with connection() as db:
            self.assertGreaterEqual(db.execute("select count(*) from assignments where report=%s and inbox!='general'",(rid,)).fetchone()[0],2)
        url="/api/coda/"+str(rid)
        self.assertEqual(private.post(url,json={"outcome":"accepted","revision":1}).status_code,409)
        result=private.post(url,json={"outcome":"accepted","revision":2})
        self.assertEqual(result.status_code,200,result.text)
        self.assertEqual(private.post(url,json={"outcome":"accepted"}).status_code,409)
        process()
        pid=result.json()["preparation"]
        state=private.get("/api/worksheet?original="+pid).json()
        self.assertEqual(state["originalRows"][0]["name"],data["name"])
        p=next(x for x in state["preps"] if x["id"]==pid)
        change=dict(id=pid,rev=p["rev"],action="update",field="city",value="Test",ids=[1])
        result=private.post("/api/worksheet/edit",json=change)
        self.assertEqual(result.status_code,200,result.text)
        self.assertEqual(private.post("/api/worksheet/edit",json=change).status_code,422)

    def test_review(self):
        if not os.getenv("COMMUNITY_REFERENCE"):
            self.skipTest("No review fixture")
        item=next(i for g in private.get("/api/coda").json() if g["kind"]=="agent" for i in g["items"] if not i["stale"])
        url="/api/coda/"+item["id"]
        self.assertEqual(private.post(url,json={"outcome":"accepted"}).status_code,200)
        self.assertEqual(private.post(url,json={"outcome":"accepted"}).status_code,409)
        self.assertEqual(public.get("/api/cataloghi/prova").status_code,404)

    def test_deferral_and_scope(self):
        if not os.getenv("COMMUNITY_REFERENCE"):
            self.skipTest("No review fixture")
        def scoped():
            return [item for group in private.get("/api/coda?inbox=prova").json() for item in group["items"]]
        item=next(i for i in scoped() if not i["deferred"])
        self.assertEqual(item["author"],"Astra 6.3")
        self.assertTrue(item["evidence"])
        url="/api/coda/"+item["id"]+"/rinvio"
        for state in (True,False):
            self.assertEqual(private.post(url,json={"deferred":state}).status_code,200)
            self.assertEqual(next(i for i in scoped() if i["id"]==item["id"])["deferred"],state)
        self.assertFalse(any(g["kind"]=="agent" for g in private.get("/api/coda?inbox=general").json()))

    def test_export_selection(self):
        if not os.getenv("COMMUNITY_REFERENCE"):
            self.skipTest("No review fixture")
        import csv,io
        ids=[r["id"] for r in private.get("/api/cataloghi/prova").json()["rows"] if r["id"]][:3]
        url="/community/cataloghi/prova/erogazioni.csv"
        for selected in (ids,[]):
            response=private.post(url,json=selected)
            self.assertEqual(response.status_code,200)
            result=list(csv.reader(io.StringIO(response.text)))
            self.assertEqual([r[0] for r in result[1:]],selected)
        self.assertEqual(public.post(url,json=ids).status_code,404)
