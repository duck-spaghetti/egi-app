# Community entry and navigation

The local Community composition has one generic map entry, **EGI Community**.
The ordinary application retains its public contribution entry. Local `/contribuisci`
without a target explains Community and links to the existing single-service editor;
contextual error and still-valid forms retain the verified public intake target,
validation, Origin checks and receipt-only semantics. The menu does not enable
Community routes outside their explicit loopback composition.

New Italian strings use the existing server/client catalog fallback. In-process
checks are in `tests/test_interface_contribute.py`; they substitute public-directory
and intake dependencies and open no database or provider connection. These checks
are not evidence that the originally reported blank runtime page has been reproduced.

## Shared shell and provider binding

`templates/community/nav.html` owns the local navigation list. Lane B passes
`community_destinations` in the render context, with `preparations` and `publication`
entries containing `available` (boolean) and an optional safe `reason` string.
The links use the agreed fixed paths `/community/preparazioni` and
`/community/pubblicazione`. Missing capabilities render explanatory, non-clickable
labels, never fake pages or links to an unmounted provider. This is a private template
seam, not a public endpoint or an access grant. The handlers still enforce access.

The shell can be consumed with the real Preparations page before Publication exists.
That is a usable partial delivery, not completion of M3-T02. Both destinations and
the context handoff must pass integrated checks before the ticket closes.

`features/community/navigation.js` owns only visibility, focus and browser preferences.
Desktop (900 px and wider) and mobile preferences are separate booleans under
`egi.community.navigation.v1`. Storage errors fall back to memory. Following a mobile
link closes the next page's drawer once without overwriting the saved preference.
No content, identity or editorial authority is stored by this module. Without script,
the navigation remains accessible in document flow on mobile.

The map wordmark stacks `map` over its existing displayed version in IBM Plex Sans
700. M4 owns replacing the remaining fixed version with artifact metadata.

## Isolated browser verification

`checks/interface_fixture.py` mounts the real templates with explicit **synthetic**
capabilities; it never implements B's product pages or publication. Run the existing
Playwright Test tool with `checks/interface.playwright.cjs`. It reserves loopback
55130, refuses a preexisting server and uses fresh browser contexts. Set
`EGI_CHECK_PYTHON` to an existing app runtime. When reusing an existing locked tool
installation, `EGI_PLAYWRIGHT_MODULE` may name its `@playwright/test` directory.
The fixture blocks no live data; the browser tests reject every non-loopback request.
Screenshots/results are retained under `.local/egi_lane_c/`.
