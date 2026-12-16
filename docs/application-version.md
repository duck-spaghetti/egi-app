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
it is not a committed source-version file. The packaging bridge and installed-wheel
verification are still pending the explicit M4 toolchain decision. Until that work is
complete, the old static pyproject version remains a known packaging limitation:
runtime/UI coherence alone is not evidence that distribution metadata is fixed.

`tests/test_release_identity.py` verifies the resolver, validation, stable/rc mapping,
source state and API/rendered-page identity using temporary metadata. No tag or
package install is created by those tests. Release toolchain, first-tag permission,
software release, data publication and deployment remain separate boundaries.
