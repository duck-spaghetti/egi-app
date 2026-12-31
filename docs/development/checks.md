# Development checks and evidence

Owner: App; each provider owns its configured suites. From the selected existing
Python/Node environment, use the repository's declared lockfiles and scripts:

```sh
python3 scripts/check.py --profile quick --json
python3 scripts/check.py --profile complete --json
python3 scripts/check.py --profile integration --json
```

With a [Poetry environment](setup.md), prefix these commands with
`poetry run`. The app tracks the lock and root `.env.example` as effective
inputs. Private environment files remain excluded. Run the compatibility
snapshot check before adding the archive extra or installing the project.

Quick is iteration evidence, Complete the owning delivery profile, Integration the
selected native/provider composition. Read `scripts/check.py`, `.checks/` and the
lockfiles for actual enabled stages rather than inferring them from old counts.
Complete includes configured browser/offline/generated-PDF stages; native desktop
print is separate observed evidence, not automatically repeated for unrelated work.
Integration and Complete establish different properties and do not replace each other.
Required native/sibling/retained-pilot inputs follow [Integration](integration.md).
No automatic check grants a paid interpretation request.

JSON schema1 reports repository, profile, source commit, individual status/reason,
counts and duration. Exit0 passes,1 fails,2 is prerequisite-blocked. Missing required
work is never successful or an acceptable unexpected skip. Declared applicability,
configured suite, executed pass and user acceptance remain distinct.

## Tooling and commit-policy boundary

ESLint/Playwright and Python/build tools are declared in the existing manifests and
locks; this guide installs or replaces none. Provider repositories can consume
exact pinned app developer-tool files; a missing/mismatched source is blocked,
not authority to import arbitrary sibling code. `.checks/integration.json` identifies
actual provider revisions and explicit override locations.

Current local pre-deploy commits follow Conventional Commits and may be checkpoints
before every check passes. The retained shared validators/hooks still have older
pinned policy implementations; this docs change does not install hooks or change
those pins. Inspect actual hook configuration; surface a conflict instead of silently
bypassing or rewriting it. Push, PR, merge and release remain assignment-scoped.
EGI-223 tracks future delivery readiness, not proof of installed enforcement.

## Resource and visual boundaries

Native resources use the actual allocating filesystem and run identity. Existing
thresholds warn below30GiB and block startup below15GiB, with retained failure
receipts and positively verified teardown; [resources](resources.md) owns details.
Read-only inventory never adopts or cleans unknown/live resources. Quick remains
lightweight. [UI ownership](ui-ownership.md) identifies visual/provider seams.
An overflow measurement alone is not visual acceptance. A synthetic browser fixture,
actual SQL export render, real HTTP journey and installed artifact each need their
own source/fixture evidence. Documentation-only changes need document/reference,
policy, preservation and diff checks; product suites are not rerun solely for prose.
