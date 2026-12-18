> Owner: App development and operations. Retained implementation reference at app product base `17998ff`.
> The opening sections and later amendments retain their scopes; later amendments
> supersede earlier descriptions of the same surface. Dated checks and old pending
> labels below are historical evidence, not fresh verification or current task state.
> The [guide index](../README.md) identifies current summaries and related contracts.

# Local software-release rehearsal

This milestone introduces semantic-release locally. It does not activate a GitHub
Release, npm/PyPI publishing, a release workflow, deployment or data publication.
The tracked config rejects real checkouts **during config loading**, before the
engine checks Git push authorization. All current lifecycle tests use explicitly
marked disposable repositories and sibling `file://` bare remotes. The Python
bridge independently enforces the same boundary. A dry run is not proof of prepare.

## Selected tools and policy

Use Node 24, minimum 24.10.0, semantic-release 25.0.9, commit-analyzer 13.0.1,
release-notes-generator 14.1.1 and exec 7.1.0, exactly locked in package-lock.json.
Build Python uses the existing setuptools 75.1.0 backend. No frontend/runtime
release dependency, npm/github/git publisher plugin or automatic version commit
is selected. Exec exposes lifecycle methods internally, but only verifyConditions,
verifyRelease and prepare commands are configured; publish/success commands are
absent and perform no external publication.

The future real baseline is 0.2.0 at the exclusive anchor
`3d83153a73dc302b3f9a810d85699bcc97e482a4`. Earlier history is excluded; it must
not be reclassified as a new release. Creating that real tag still needs separate
authorization and is not performed by setup. Existing conflicting tags must be
investigated; never force-move a published version or redefine the anchor.

Stable releases belong to `main`, prereleases to `release/rc` with channel `rc`.
Other branches, including `dev` and `ms/*`, do not release. A fix increments patch,
a feature minor, and a breaking header (`!`) or footer increments major, including
0.x. docs/test/chore/ci/refactor do not release unless breaking. Ordinary merge
messages add no increment; retained Conventional Commits still count. A standard
revert pair is filtered by the selected analyzer; do not infer that an arbitrary
commit containing the word revert cancels a release. Squash merges require a
correct final Conventional Commit because discarded history cannot be analyzed.

## Rehearsal

Select existing Python runtimes explicitly: a build venv with setuptools75.1.0 and
pip, and an application test runtime with declared dependencies. Then run:

```sh
python scripts/check_release.py --node /path/to/node24/bin/node \
  --python /path/to/build-venv/bin/python \
  --runtime-python /path/to/application-venv/bin/python
```

The runner creates only owned `.local/egi_lane_c/release-checks/egi_lane_c_release_*`
repositories and local remotes, retaining logs/artifacts without adopting or cleaning
other resources. It uses the user's Git identity, no assistant/bot attribution.
Results are in `report.json`; engine logs may say Published, but refer only to the
local fixture remote. No database or live catalogue is loaded. Branch policy,
negative guards, stable/rc calculation, actual prepare, installed wheel identity,
API/page identity and retries are separate assertions.

`prepare` exports tracked HEAD into a build directory, generates `app/_release.json`,
builds wheel and sdist and atomically retains `.release-artifacts/<version>` with
`receipt.json`. It passes only validated versions/revisions to a selected Python,
not commit messages or release-note text. A retry accepts only matching identity
and artifact hashes. A failed prepare creates no release tag; resolve the failure,
rerun against a clean revision and inspect retained receipts. Never edit a receipt
or overwrite a conflicting artifact to make a retry pass. A tag already created
requires investigation, not deletion or recreation by the bridge.

The receipt records actual application revision and artifact SHA256. Provider
compatibility currently says `not-yet-verified`: it cannot assert database,
importer, sources or Reviewer revisions without their shared acceptance evidence.
The current tests establish identity/content consistency; byte-identical rebuilds
are not promised. SOURCE_DATE_EPOCH is set from Git, but that alone does not prove
reproducibility. The receipt is separate from application package content.

## Before future external activation

Obtain a separate decision for actual destination, real base tag, branch promotion,
first release and narrowly scoped credentials. Recheck origin/base/tag conflicts,
main/release-rc history, protected branches, token expiry and minimum permissions.
EGI-223 remains the deployment/CI readiness gate, not evidence that these protections
already exist. The checked-in guarded config must be deliberately replaced/revised
under that authorization; removing a guard is not a routine local setup step.

Approve the exact source SHA, artifact hashes, channel and verified compatibility
manifest before publication. Keep permissions for artifact publication separate
from data publication and deployment. Revocation means disabling the external
workflow/credential under its own grant; software rollback selects a known artifact,
data rollback uses B's publication receipt, and deployment rollback uses the hosting
procedure. Neither selecting a preparation nor publishing data bumps software
version or invokes this local release machinery. Joint UI/data proof remains pending
M3/M2a/M2b integration; this rehearsal does not certify those providers.

The settings-menu credits reuse `app_version_label`, including stable, rc and
explicit development labels, exactly as the Map masthead. The menu has no fixed
preview version. HTTP regression tests compare API and both rendered labels for
stable/rc identities; a browser check opens the actual menu and compares its value
with the masthead. Data/preparation selection never supplies this label.
