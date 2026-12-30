"""Disposable catalogue tests only. Provisioning never uses the persistent service file."""

from contextlib import contextmanager
from dataclasses import replace
import getpass
import json
import sys
import os
from pathlib import Path
import subprocess
import tarfile

import psycopg

from app.backend.db.catalogue import BASELINE, EXECUTIONS, PROVIDER, Target, require_baseline
from checks.catalogue_preflight import dictionary
from scripts.devchecks.resources import OwnedCluster


ROOT = Path(__file__).resolve().parents[1]
PG = Path(os.environ.get("EGI_PG_BIN", "/Library/PostgreSQL/18/bin"))
PORT = 55437
DATABASE = "egi_app_trial"
MACHINES = ("map_reader", "transport_reader", "intake", "ai_worker", "importer",
            "evidence_writer", "reference_writer", "transport_loader", "evidence_backup", "maintenance")


def source_tree(provider, folder):
    """Use only the committed deployment scripts, even when the DB worktree is edited."""
    with subprocess.Popen(["git", "--no-replace-objects", "-C", provider, "archive", PROVIDER, "sqitch.conf", "sqitch.plan",
                           "deploy", "revert", "verify", "sql"], stdout=subprocess.PIPE) as archive:
        with tarfile.open(fileobj=archive.stdout, mode="r|") as files:
            files.extractall(folder, filter="data")
        if archive.wait():
            raise RuntimeError("Cannot extract pinned schema")


PARTNER_SQL = {
    "original": ("evidence_writer", "SELECT api.evidence_begin(%s,%s,%s::jsonb)"),
    "receipt": ("evidence_writer", "SELECT api.evidence_finish(%s,%s::jsonb)"),
    "backup": ("evidence_backup", "SELECT api.backup_begin(clock_timestamp()+interval '1 day')"),
    "close": ("evidence_backup", "SELECT api.restore_close(%s,%s,%s,clock_timestamp()+interval '20 minutes')"),
    "attest_recovery": ("evidence_backup", None),
    "export": ("evidence_backup", "SELECT api.registry_export()"),
    "ack": ("evidence_backup", "SELECT api.registry_ack(%s,%s)"),
    "configure": ("maintenance", "SELECT api.ai_configure(%s,%s,'fixture',%s::jsonb,true)"),
    "reconcile": ("maintenance", "SELECT api.ai_reconcile(%s,%s::jsonb,'verified receipt')"),
    "items": ("importer", "SELECT jsonb_array_length(api.preparation_read(%s)->'items')"),
    "sources": ("importer", "SELECT count(*) FROM api.source_list() s WHERE s->>'source_id'=%s"),
}


class Trial:
    """Own setup commands, disposable profiles and synthetic machine IDs for one private socket."""

    def __init__(self, cluster, provider, *, extract=source_tree):
        """Generate private service files separately for the operator and the six app profiles."""
        self.path = cluster.path
        self.source = self.path / "provider"
        extract(provider, self.source)
        common = f"host={self.path}\nport={PORT}\ndbname={DATABASE}\n"
        self.operator = self.path / "operator.conf"
        setup = f"[setup]\n{common}user={getpass.getuser()}\n"
        self.operator.write_text(setup.replace(f"dbname={DATABASE}", "dbname=postgres"))
        apps = self.path / "app.conf"
        apps.write_text("".join(f"[{name}]\n{common}user=dev_{name}\n" for name in EXECUTIONS))
        self.target = Target(apps, self.path, PORT, DATABASE)
        self.environment = {key: value for key, value in cluster.environment.items() if not key.startswith("PG")}
        self.environment.update(PGSERVICEFILE=str(self.operator), PGSERVICE="setup")
        if self.sql("SELECT current_database(), current_setting('port'), inet_server_addr() IS NULL,"
                    " current_setting('unix_socket_directories');") != f"postgres|{PORT}|t|{self.path}":
            raise RuntimeError("Unexpected provisioning target")
        self.sql(f"CREATE DATABASE {DATABASE} TEMPLATE template0;")
        self.operator.write_text(setup)
        self.actors = {}

    def sql(self, statement):
        """Run provisioning SQL through the private operator service, with no SQL in argv."""
        result = subprocess.run([PG / "psql", "-XwqAt", "-v", "ON_ERROR_STOP=1", "service=setup"],
                                input=statement, env=self.environment, cwd=self.source,
                                text=True, capture_output=True, timeout=90)
        if result.returncode:
            raise RuntimeError("Disposable provisioning failed")
        return result.stdout.strip()

    def check_database(self):
        """Restrict structural fixture commands to this cluster and its selected test database."""
        if self.sql("SELECT current_database(), current_setting('port'), inet_server_addr() IS NULL,"
                    " current_setting('unix_socket_directories');") != f"{self.target.database}|{PORT}|t|{self.path}":
            raise RuntimeError("Unexpected disposable cluster")

    def sqitch(self, *step):
        """Use the operator's disposable service for one Sqitch step."""
        self.check_database()
        subprocess.run([os.environ["EGI_SQITCH"], *step, "--db-client", PG / "psql",
                        f"db:pg:{self.target.database}"], env=self.environment, cwd=self.source,
                       stdout=subprocess.DEVNULL, check=True, timeout=180)

    def deploy(self, native=False, *, through=None):
        """Deploy the real Sqitch project or its registry-free negative control."""
        if native:
            self.check_database()
            plan = (self.source / "sqitch.plan").read_text().splitlines()
            changes = [line.split()[0] for line in plan if line[:3].isdigit()]
            self.sql("".join(f"\\i deploy/{name}.sql\n" for name in changes))
        else:
            until = ["--to", through] if through else []
            self.sqitch("deploy", "--verify", *until)
            self.sqitch("verify", *until)

    def restore_prefix(self):
        """Verify and copy the synthetic 014 installation offline, then restore database ACLs."""
        self.sqitch("verify", "--to", "014_adapter_baseline")
        archive = self.path / "prefix.dump"
        subprocess.run([PG / "pg_dump", "-w", "-Fc", "-f", archive, "service=setup"],
                       env=self.environment, check=True, timeout=90)
        self.restore_dump(archive, "egi_prefix_copy")
        self.sqitch("verify", "--to", "014_adapter_baseline")

    def restore_dump(self, archive, copy):
        """Restore only the owned dump into a new private database with limited database rights."""
        self.check_database()
        if (copy not in {"egi_prefix_copy", "egi_recovered"} or not archive.resolve().is_relative_to(self.path)
                or self.target.database != DATABASE):
            raise RuntimeError("Invalid trial copy")
        self.sql(f"CREATE DATABASE {copy} TEMPLATE template0;")
        # No client is running. Switch only the fixture files in the private directory.
        for services in (self.operator, self.target.services):
            services.write_text(services.read_text().replace(f"dbname={DATABASE}\n", f"dbname={copy}\n"))
        self.target = replace(self.target, database=copy)
        self.check_database()
        self.sql(f"REVOKE TEMPORARY, CREATE ON DATABASE {copy} FROM PUBLIC;")
        subprocess.run([PG / "pg_restore", "-w", "--exit-on-error", "--single-transaction",
                        "--dbname=service=setup", archive], env=self.environment, check=True, timeout=90)
        if self.sql("SELECT bool_and(has_database_privilege(rolname,current_database(),'CONNECT')"
                    " AND NOT has_database_privilege(rolname,current_database(),'CREATE,TEMPORARY'))"
                    " FROM pg_catalog.pg_roles WHERE rolname LIKE 'dev_%';") != "t":
            raise RuntimeError("Unsafe copy privileges")

    def later_change(self):
        """Install a harmless extra change only in the disposable archive and its registry."""
        name = "app_negative_control"
        subprocess.run([os.environ["EGI_SQITCH"], "add", name, "-r", BASELINE[1],
                        "--without", "deploy", "--without", "revert", "--without", "verify",
                        "-n", "Check refusal of future registries"], env=self.environment,
                       cwd=self.source, stdout=subprocess.DEVNULL, check=True, timeout=30)
        for directory in ("deploy", "revert", "verify"):
            (self.source / directory / f"{name}.sql").write_text("SELECT 1;\n")
        self.deploy()

    def register(self, role):
        """Register a disposable machine under the test operator and retain its actor UUID."""
        if role not in MACHINES:
            raise ValueError("Machine registration required")
        self.actors[role] = self.sql(f"SELECT access.register_machine('dev_{role}', 'Trial {role}');")

    def provision(self, *, deferred=None):
        """Create separate real logins, registering machines alone and returning their UUIDs."""
        for role in sorted(set(EXECUTIONS) | set(MACHINES)):
            self.sql(f"CREATE ROLE dev_{role} LOGIN IN ROLE egi_{role};"
                     f" GRANT CONNECT ON DATABASE {DATABASE} TO dev_{role};")
            if role in MACHINES and role != deferred:
                self.register(role)
                if role not in EXECUTIONS:
                    with self.operator.open("a") as out:
                        out.write(f"[{role}]\nhost={self.path}\nport={PORT}\ndbname={DATABASE}\nuser=dev_{role}\n")

    def operator_call(self, action, *params):
        """Exercise a test partner's public SQL in a separate process with its own service file."""
        role, _ = PARTNER_SQL[action]
        result = subprocess.run([sys.executable, "-B", "-m", "checks.catalogue_fixture", action],
                                cwd=ROOT, env=self.environment | {"PGSERVICE": role},
                                input=json.dumps(params, default=str), text=True,
                                capture_output=True, timeout=15)
        if result.returncode:
            raise RuntimeError(f"Trial partner failed: {role}")
        return json.loads(result.stdout)


@contextmanager
def trial(*, native=False, upgrade=False):
    """Refuse inherited libpq settings and always reconcile the owned temporary cluster."""
    if any(key.startswith("PG") for key in os.environ):
        raise RuntimeError("Clear libpq overrides before allocating a private trial")
    provider = Path(os.environ["EGI_CATALOGUE_PROVIDER"])
    expected = dictionary(provider, Path(os.environ["EGI_CATALOGUE_PLAN"]))
    with OwnedCluster(ROOT, PG, PORT) as cluster:
        fixture = Trial(cluster, provider)
        fixture.deploy(native, through="013_operations" if upgrade else None)
        fixture.provision(deferred="transport_reader" if native else None)
        os.environ["PGSERVICEFILE"] = str(fixture.target.services)
        try:
            yield fixture, expected
        finally:
            del os.environ["PGSERVICEFILE"]


if __name__ == "__main__":

    action, = sys.argv[1:]
    role, statement = PARTNER_SQL[action]
    with psycopg.connect("service=" + role, connect_timeout=3) as db:
        with db.transaction():
            db.execute("SET TRANSACTION READ ONLY")
            row = db.execute("SELECT current_database(), session_user, current_user, current_setting('port'),"
                             " inet_server_addr() IS NULL").fetchone()
            if (db.info.host != str(Path(os.environ["PGSERVICEFILE"]).parent)
                    or row != (DATABASE, "dev_" + role, "dev_" + role, str(PORT), True)):
                raise SystemExit("Invalid trial partner target")
            result = db.execute("SELECT * FROM api.adapter_baseline()")
            require_baseline(((col.name, col.type_code) for col in result.description), result.fetchall())
        values = json.load(sys.stdin)
        if statement is None:
            print(json.dumps(True))
        else:
            print(json.dumps(db.execute(statement, values).fetchone()[0], default=str))
