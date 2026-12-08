# Rome catalogue acceptance evidence — 3 December 2026

## Canonical integration acceptance — 6 December 2026

The new full-Rome build and map projection meet the 150 ms warm p95 limit on each
operation independently: suggest **75.56 ms**, address **37.26 ms**, map-point
**48.21 ms**. Each operation has 1,000 measured requests, ten concurrent in-flight
requests and 100 warm-up requests, with zero errors. UI debounce is separate (220 ms).
The unchanged provider/importer/API baseline measures suggest 67.18 ms and address
37.20 ms under matching conditions and the same two source ZIP hashes/publication.
Suggestion p95 increases about 8.38 ms; no speedup is claimed. Map-point has no old
product endpoint equivalent. These are loopback measurements, not Internet latency.

Evidence: workspace `.local/anncsu-integration/benchmark-final/benchmark.json`,
contracts.json, baseline-loader.json and holdouts.json. It identifies exact stacks,
package/build, artifact hashes, hardware/software and per-category distributions.
Baseline: app d3f5be6, database31e60f1, importer50376f9. Candidate: app e59737a,
database d15af25, importer45240a9; both stacks load through their installed importer
from retained evidence into separate databases in one owned disposable cluster.
The benchmark runs after all other verification suites stop, with sequential
baseline/candidate requests and first-request observations; OS caches are not flushed.

The 200-street withheld-coordinate check returns 192 eligible estimates and eight
refusals for anchors over 200 m. Source agreement error is median3.15 m, p9524.59 m,
maximum66.17 m. Failed-refresh preservation passes. This compares against ANNCSU
source coordinates, not ground-truth entrances. The public map still does not opt
into civic interpolation; a street-only submission explicitly requests an indicative
representative point.

A later canonical page-language fix enables the already-approved Catalan UI. It
does not change address_catalog.py, the catalogue HTTP adapter, its dependencies,
SQL or loaded build; the API performance evidence remains applicable. Final
Complete/browser checks and the live canonical-map journey cover that UI change.

The installed local API meets the warm p95 target of at most 150 ms on the full
Rome release: **p95 56.79 ms**, p50 19.16 ms,
1,200 complete HTTP responses, ten concurrent in-flight
requests, zero errors and 436.30 requests/s.

## Identified inputs

- App runtime and verifier: `7440397cfc8ac152a1ed38a1a47c0a6bcb1a0315`. Wheel SHA-256
  `3d77e4d5042645dab692da4f48e819b69a04115c1ef7a8091d4400f477a2fd08`; rebuilt at this revision and byte-identical to
  the earlier runtime build. Installed bytes match the wheel and committed source.
- Database: `31e60f1d0c266d43b8ebc3245cccc1cca473e627`. Importer:
  `50376f9cd9a758901f92673fa91624e25369337c`; installed runtime matches its clean source.
- ANNCSU release 2026-12-01: 16,216 Rome streets and 516,536 accesses. Retained raw
  Lazio archives and the prepared package are identified in the workspace block 2
  evidence. Street ZIP SHA-256
  `62a95fb10de39daad075e8fff39b35db8469dd83abdb4dfa67158fc1ef1a667d`;
  address ZIP SHA-256
  `99b77f57f6d6dc7e81b0b88b93f605f2ed670ca1532cc430e5b6b27911f38526`.
- Hardware: Apple M4, Mac16,12, 10 logical CPUs, 16 GiB RAM, macOS 15.5 arm64.
  Python 3.13.4, PostgreSQL 18.3, PostGIS 3.6.0/PROJ 9.6.2,
  FastAPI 0.136.3, Uvicorn 0.46.0, psycopg 3.3.8, httpx 0.28.1.

## Conditions and measurements

The real installed importer CLI loads the retained package into an owned socket-only
PostgreSQL cluster (57.88 s), then the installed app runs as a
single Uvicorn worker on a pre-bound loopback socket. Each API request opens its own
read-only connection/transaction, with 3 s connect/query budgets and JIT locally off.
No external geocoder, connection pool or result cache is involved. The schema uses
GIN fastupdate=off, so fresh-load queries do not depend on a manual pending-list
cleanup. Statistics are analyzed after loading. No other verification suite runs
concurrently with this acceptance measurement.

Twelve first-category HTTP observations precede 100 warm-up requests and 1,200
measured requests (100 per category). These first HTTP observations range from
4.25 to 54.65 ms.
They follow startup/readiness and native SQL preflight: OS/database caches are not
flushed, so they are not cold-disk observations. Timing includes HTTP, connection
establishment, SQL, response serialization and client body/JSON consumption.
The retained report contains the exact frozen query/selector corpus and category
summaries.

| Category | Samples | p50 ms | p95 ms |
| --- | ---: | ---: | ---: |
| exact | 100 | 14.86 | 23.59 |
| no_match | 100 | 16.16 | 20.62 |
| fuzzy | 100 | 17.88 | 24.12 |
| abbreviation | 100 | 24.13 | 28.29 |
| representative | 100 | 13.30 | 16.40 |
| full | 100 | 22.20 | 26.61 |
| source | 100 | 15.04 | 18.92 |
| free | 100 | 14.81 | 18.08 |
| civic | 100 | 20.27 | 24.51 |
| prefix | 100 | 21.39 | 29.03 |
| free_estimate | 100 | 31.32 | 35.18 |
| type | 100 | 57.44 | 62.66 |

The earlier 155.04 ms mixed-corpus failure remains retained. Diagnosis found 450/109
pending pages in the two bulk-loaded GIN indexes. On the same data, clearing only
those lists changed the full-address candidate query from roughly 90 ms to 2 ms,
with identical rows/order on seven queries. The product fix updates the two indexes
directly during monthly bulk insertion. Forced plans and manual cleanup were
excluded from final acceptance; no ranking or threshold was relaxed.

## Coordinates, refresh and privacy

The installed HTTP path demonstrates exact/name/prefix/typo/type/full-address
search, first-digit civic refinement, source coordinates, free civic without a
point, opt-in free civic interpolation, representative street point, no-match,
no-store and stale-snapshot rejection. The reader has no direct catalogue table
read or writer-function privilege, and no private editorial grants.

A separately attributed disposable snapshot masks one interior plain numeric civic
on each of 200 deterministic distinct streets while retaining all neighboring
source data. The API returns 192 interpolations and 8 explicit
refusals (anchors farther than 200 m). Every successful anchor separation is at
most 200 m; the refused distances are independently checked and retained.
Against the withheld ANNCSU source coordinates, agreement error is median 3.15 m, p95 24.59 m, maximum 66.17 m.
This is source agreement, not a measurement of real entrance accuracy or an error guarantee. The 200 m rule is
unchanged. An incomplete refresh fails and preserves subsequent HTTP results.

## Checks, review and retained evidence

App Complete: 190 entries passed in 87.883 s and Integration: 191 entries passed in 210.496 s
on 7440397, including the authentic 315-service retained pilot and the exact database
and Reviewer providers. Database Complete passed 5/5 in 118.698 s on the precommit
GIN-fix working tree (HEAD 1e63e39). Its reviewed source bytes match committed 31e60f1;
the final-r3 snapshot retains that correspondence. Committed 31e60f1 Integration
passed 5/5 in 120.154 s through the app composition. Six focused
HTTP/database-boundary tests pass. The unchanged importer keeps its block 2 evidence (459 tests, 133 documented
optional/historical skips; 17 ANNCSU unit/native cases without skips).

Independent Standards and Spec reviews have no outstanding findings after fixes
for unexpected SQL errors and artifact/source binding. A stale matching wheel/install
pair is rejected before fixture allocation. Final review also covers the GIN
configuration and refused-anchor checks.

Workspace evidence: `.scratch/geocoder/anncsu-block3-evidence/run-r6/` contains
`benchmark.json`, `contracts.json`, `holdouts.json`, loader receipt and server log.
The parent evidence folder retains exact check reports, prior failures and diagnosis
plans. All owned clusters and HTTP children were torn down. No retained database
was migrated and no push, PR, merge-to-dev, deployment or CI-secret change occurred.
The previously missing EGI_IMPORTER_READ_TOKEN remains a separate remote CI
prerequisite. See [the API guide](address-catalogue.md) and
[the integration instructions](../integration-verification.md) for reproduction.
