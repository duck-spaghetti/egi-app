> Owner: App development and operations. Retained implementation reference at app product base `17998ff`.
> The opening sections and later amendments retain their scopes; later amendments
> supersede earlier descriptions of the same surface. Dated checks and old pending
> labels below are historical evidence, not fresh verification or current task state.
> The [guide index](../README.md) identifies current summaries and related contracts.

# Application release identity

`app/backend/release.py` owns one cached process identity for the API and rendered
pages. It does not calculate increments, load data, publish packages or create refs.
A source checkout is explicitly identified as development from base 0.2.0 plus its
own Git revision; dirty state is visible. Git routing inherited from a parent process
is discarded. Git is never invoked per HTTP request.

Packaged builds carry `app/_release.json` in format `egi-app-release/1`, with exactly
`format`, `version`, `python_version`, `channel` and a full `revision`. Stable uses
X.Y.Z in both version representations; rc uses X.Y.Z-rc.N for API/UI and X.Y.ZrcN for
Python package metadata. Invalid or contradictory metadata fails startup rather than
silently reverting to development. Installed artifacts need no Git executable.
A source checkout cannot mask dirty or changed code with copied release metadata.

The metadata file is generated only in the isolated artifact preparation directory;
it is not a committed source-version file. Setuptools reads its dynamic version from
`app._version`, which delegates to the same runtime resolver. The approved bridge
exports tracked source and supplies the metadata before building wheel and sdist.
Ordinary development is an editable/source checkout, with a visibly development
version including SHA and dirty state; it is not a stable artifact. After changing the source revision, reinstall editable metadata before comparing
distribution metadata with the restarted runtime; editable metadata is an install
snapshot, not an automatic Git-version writer. Copying an
unprepared source tree without Git or release metadata fails explicitly. Do not
publish an ordinary source `pip wheel` as a release: use the guarded prepare path.
Prepared development metadata additionally requires a boolean `dirty` consistent
with its explicit development version; it never becomes a stable identity.

The local rehearsal installs stable/rc wheels outside checkout and verifies Python
metadata, cached runtime, OpenAPI and rendered map identity against the same
artifact. This uses synthetic in-process readers, without catalogue databases.
See [release rehearsal and future activation](../releasing.md) for the precise guards,
baseline, selected tools, receipt and remaining provider compatibility limitation.

`tests/test_release_identity.py` verifies the resolver, validation, stable/rc mapping,
source state and API/rendered-page identity using temporary metadata. No tag or
package install is created by those tests. Release toolchain, first-tag permission,
software release, data publication and deployment remain separate boundaries.
