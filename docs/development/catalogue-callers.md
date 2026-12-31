# App SQL callers at the catalogue transition

Part of the [local port plan](catalogue-port.md). Input app
`e402470da253bffb2ab82032a975a0c0a7d1efcd`. The 65 files below have the
same contents at the fetched development base. This is a removal and
porting checklist. The names identify the old interface only. Do not run
these queries on the catalogue provider.

The provider's `scripts/transition.py --workspace` rechecked 423 samples,
including 226 app, 32 Map and 24 standalone samples. Those 282 samples
cover 263 object identities in 59 app files. The app scan adds repeated
uses in different modules, optional checks and indirect calls. In all,
431 distinct file/name pairs refer to 264 distinct qualified names.
Counts by name collapse overloads. A reference does not prove execution.

Method for repeating the review at each candidate

1. Compare the app, map and standalone entries of the provider's
   `legacy/docs/database/usage.json` with `legacy/docs/design/schema-matrix.csv`.
   Confirm historical paths and line contents at the app pin.
2. Scan tracked Python string literals (including f-string parts, excluding
   docstrings and test modules), SQL and YAML under `app/backend` and
   `community` against qualified names in the matrix. Include unqualified
   SQL under the standalone `community` search path. Group by file and
   schema. Review dynamic dispatch separately. The extra name
   `editorial.recovery_detachment_current` is an optional capability probe
   in `preparation_history.py`. It grants no access.
3. In `report_management.py` inspect both choices for the function names at
   lines 98 and 131, including the managed report fallback. In
   `community/catalogues.py` inspect both release relations at line 14.
   Search for `to_regprocedure`, formatted queries, registration, imports,
   templates and JS call sites again after the port. Audit
   `scripts/bootstrap_preview_db.py`, `scripts/community/restore.py` and
   `scripts/preview.py` separately. Keep legacy operators off the candidate.
4. This list excludes transport SQLite queries, connection factories without
   SQL object names and UI routes. The [ticket plan](catalogue-port.md)
   covers those separately. New dynamic names and external callers require
   review beyond this static scan.

## Per-file references

Each schema heading in the last column qualifies every name up to the next
heading. For example, `api` with `public_sequence` here refers to a former
view. The candidate requires a function call with a different result.

### app/backend/api/community/

| Caller | Legacy schemas and objects |
| --- | --- |
| [archive_reader.py](../../app/backend/api/community/archive_reader.py) | **evidence_archive** `read_acquisition`, `resolve_cm` |
| [candidates.py](../../app/backend/api/community/candidates.py) | **editorial** `catalogue_archives`, `catalogue_captures`, `catalogue_cards` · **governance** `current_actor` |
| [catalogue.py](../../app/backend/api/community/catalogue.py) | **data** `service_places` · **editorial** `catalogue_archives`, `catalogue_captures`, `catalogue_cards`, `catalogue_events`, `catalogue_findings`, `catalogue_heads`, `catalogue_jobs`, `catalogue_queue` · **governance** `published_heads`, `working_heads` |
| [catalogue_reads.py](../../app/backend/api/community/catalogue_reads.py) | **api** `public_taxonomy`, `resolve_text` · **editorial** `catalogue_detail`, `catalogue_facets`, `catalogue_field_evidence`, `catalogue_page`, `catalogue_snapshot`, `catalogue_taxonomy`, `list_preparations`, `preparation_descriptor`, `submit_private_item_report` |
| [catalogue_routes.py](../../app/backend/api/community/catalogue_routes.py) | **editorial** `catalogue_map_check`, `catalogue_taxonomy` |
| [consulta.py](../../app/backend/api/community/consulta.py) | **editorial** `catalogue_archives`, `catalogue_cards`, `catalogue_heads`, `preparation_members` |
| [decisions.py](../../app/backend/api/community/decisions.py) | **data** `service_places` · **editorial** `catalogue_cards`, `catalogue_fields`, `catalogue_heads`, `catalogue_jobs`, `catalogue_queue`, `catalogue_record`, `catalogue_versions`, `fork_address`, `revision_body` · **governance** `published_heads`, `save_revision` |
| [history.py](../../app/backend/api/community/history.py) | **editorial** `catalogue_archives`, `catalogue_events`, `catalogue_findings`, `catalogue_versions`, `preparation_library`, `preparation_members`, `private_item_reports` · **governance** `current_actor` |
| [identity.py](../../app/backend/api/community/identity.py) | **editorial** `catalogue_archives`, `catalogue_cards`, `catalogue_heads`, `catalogue_queue` · **governance** `current_actor` |
| [inbox.py](../../app/backend/api/community/inbox.py) | **editorial** `catalogue_archives`, `catalogue_cards`, `catalogue_versions`, `community_snapshots`, `contributions`, `events` · **governance** `current_actor` · **preparation** `validate_body` · **sources** `registry` |
| [intake.py](../../app/backend/api/community/intake.py) | **editorial** `library_intake`, `list_preparation_items`, `preparation_descriptor`, `read_preparation_item` |
| [library.py](../../app/backend/api/community/library.py) | **editorial** `catalogue_archives`, `catalogue_versions`, `confirm_preparation_union`, `list_preparation_items`, `list_preparations`, `preparation_descriptor`, `prepare_preparation_union`, `read_preparation_archive`, `read_preparation_item`, `read_preparation_union`, `resolve_preparation_identity`, `resolve_preparation_item`, `save_preparation_work` · **governance** `lock_operation` |
| [local.py](../../app/backend/api/community/local.py) | **api** `published_catalogue_versions` · **data** `location_revisions`, `service_places` · **editorial** `catalogue_archives`, `catalogue_captures`, `catalogue_cards`, `catalogue_jobs`, `catalogue_versions`, `preparation_descriptor` · **governance** `published_heads` |
| [map_projection_routes.py](../../app/backend/api/community/map_projection_routes.py) | **editorial** `catalogue_map_check`, `catalogue_map_header`, `catalogue_map_rows` |
| [moderation.py](../../app/backend/api/community/moderation.py) | **editorial** `catalogue_cards`, `catalogue_heads`, `catalogue_queue`, `preparation_members`, `private_item_reports`, `private_report_current` |
| [operation.py](../../app/backend/api/community/operation.py) | **editorial** `catalogue_cards`, `catalogue_versions`, `preparation_descriptor`, `preparation_members` |
| [preparation_history.py](../../app/backend/api/community/preparation_history.py) | **editorial** `compare_preparation_item_versions`, `confirm_preparation_recovery`, `list_preparation_item_versions`, `preparation_descriptor`, `preparation_version_fields`, `prepare_preparation_recovery`, `read_preparation_item`, `read_preparation_item_lineage`, `read_preparation_recovery_origins`, `read_preparation_recovery_preview`, `read_preparation_sites`, `recovery_detachment_current` |
| [preparation_sites.py](../../app/backend/api/community/preparation_sites.py) | **editorial** `preparation_descriptor`, `read_geographic_site`, `read_preparation_sites`, `save_preparation_sites` |
| [preparations.py](../../app/backend/api/community/preparations.py) | **editorial** `catalogue_archives` |
| [private_reports.py](../../app/backend/api/community/private_reports.py) | **editorial** `list_private_item_reports`, `submit_private_item_report` |
| [publication.py](../../app/backend/api/community/publication.py) | **data** `location_revisions`, `service_organizations`, `service_places` · **editorial** `catalogue_cards`, `catalogue_heads`, `catalogue_jobs`, `list_preparation_items`, `lookup_civic_points`, `publish_card`, `resolve_catalogue_job`, `revision_body` · **governance** `current_actor`, `entity_revisions`, `publish_revision`, `published_heads`, `review_revision`, `working_heads` |
| [report_management.py](../../app/backend/api/community/report_management.py) | **editorial** `decide_private_report_entry`, `list_contextual_private_reports`, `list_managed_private_reports`, `list_private_report_entry_events`, `manage_private_report`, `map_report_targets`, `preparation_descriptor`, `preparation_version_fields`, `read_contextual_private_report`, `read_preparation_sites`, `read_private_report_management`, `submit_classified_private_report`, `submit_contextual_private_report` |
| [session.py](../../app/backend/api/community/session.py) | **editorial** `configure_local_operator`, `open_local_session`, `start_local_instance`, `verify_local_session` |
| [workspace.py](../../app/backend/api/community/workspace.py) | **editorial** `catalogue_archives`, `catalogue_cards`, `list_preparation_items` |

### app/backend/api/moderation/

| Caller | Legacy schemas and objects |
| --- | --- |
| [bootstrap.py](../../app/backend/api/moderation/bootstrap.py) | **access** `bootstrap_admin` |
| [decisions.py](../../app/backend/api/moderation/decisions.py) | **data** `service_revisions` · **editorial** `close_contribution`, `decide_proposal`, `read_contribution` · **governance** `publications`, `publish_contact_protection_resolution`, `published_heads`, `review_revision`, `save_revision` · **i18n** `content_units` |
| [desk.py](../../app/backend/api/moderation/desk.py) | **access** `verify_session` |
| [places.py](../../app/backend/api/moderation/places.py) | **data** `addresses`, `location_revisions`, `locations`, `service_places` · **editorial** `record_observation`, `revision_body`, `verify_position` · **geo** `territory_revisions` · **governance** `entity_revisions`, `publish_revision`, `published_heads`, `review_revision`, `save_revision`, `working_heads` · **i18n** `content_units` |
| [queue.py](../../app/backend/api/moderation/queue.py) | **data** `service_revisions` · **editorial** `claim`, `list_contributions`, `list_moderators`, `read_contribution`, `read_visitor_evidence`, `set_waiting` · **governance** `published_heads` · **i18n** `content_units` |
| [router.py](../../app/backend/api/moderation/router.py) | **access** `accept_invitation`, `close_session`, `create_account`, `deactivate_account`, `list_accounts`, `list_sessions`, `oidc_account`, `open_session`, `password_material`, `read_invitation`, `reissue_invitation`, `revoke_session` |
| [shared_sites.py](../../app/backend/api/moderation/shared_sites.py) | **data** `addresses`, `service_revisions` · **editorial** `correct_shared_site`, `revision_body`, `site_impact`, `verify_position` · **i18n** `content_units` |
| [workspace.py](../../app/backend/api/moderation/workspace.py) | **data** `service_revisions`, `services` · **editorial** `decide_proposal`, `list_contributions`, `read_contribution`, `revision_body` · **governance** `entity_revisions`, `publish_revision`, `published_heads`, `read_contact_protections`, `review_revision`, `save_revision`, `working_heads` · **i18n** `content_units`, `revision_content_links` · **sources** `assertions`, `datasets`, `normalized_subjects`, `record_versions`, `registry` · **taxonomy** `axes`, `release_axes`, `release_terms`, `releases`, `term_revisions`, `territory_adoptions` |

### app/backend/api/preparations/

| Caller | Legacy schemas and objects |
| --- | --- |
| [archive.py](../../app/backend/api/preparations/archive.py) | **preparation** `read_acquisition` |
| [catalog.py](../../app/backend/api/preparations/catalog.py) | **editorial** `read_community_snapshot`, `reference_catalog` · **preparation** `read_item`, `reference_catalog` |
| [draft_worker.py](../../app/backend/api/preparations/draft_worker.py) | **editorial** `claim_visitor_analysis`, `finish_visitor_analysis` · **preparation** `claim_worksheet_analysis`, `finish_worksheet_analysis_job` |
| [editions.py](../../app/backend/api/preparations/editions.py) | **preparation** `read_archived_delivery`, `read_edition_receipt`, `read_workspace`, `register_edition` |
| [geography.py](../../app/backend/api/preparations/geography.py) | **editorial** `correct_shared_site`, `site_impact` |
| [groups.py](../../app/backend/api/preparations/groups.py) | **preparation** `apply_group`, `get_group_context`, `list_group_operations`, `list_groups`, `read_group`, `read_group_operation`, `read_item`, `save_group`, `undo_group` |
| [interpretation/queue.py](../../app/backend/api/preparations/interpretation/queue.py) | **preparation** `claim_job`, `fail_job`, `finish_job`, `heartbeat_job`, `start_dispatch` |
| [moderation_stages.py](../../app/backend/api/preparations/moderation_stages.py) | **data** `service_revisions`, `services` · **editorial** `list_ready_handoffs`, `revision_body` · **governance** `published_heads`, `save_revision`, `working_heads` · **i18n** `content_units` · **preparation** `bind_offering_review`, `decide_moderation_case`, `lock_review_selection`, `mark_offering_ready`, `moderation_rows`, `moderation_selection`, `reopen_offering` |
| [organizations.py](../../app/backend/api/preparations/organizations.py) | **data** `organizations` · **editorial** `read_community_snapshot`, `revision_body` · **governance** `publish_revision`, `published_heads`, `review_revision`, `working_heads` |
| [pages.py](../../app/backend/api/preparations/pages.py) | **preparation** `read_workspace` · **sources** `registry` |
| [proposals.py](../../app/backend/api/preparations/proposals.py) | **preparation** `read_workbench_proposal_members`, `read_workbench_proposals`, `read_workbench_supports`, `select_workbench_hypotheses`, `select_workbench_proposals` |
| [review.py](../../app/backend/api/preparations/review.py) | **editorial** `accept_community_item`, `read_community_snapshot`, `revision_body` · **governance** `community_source_admissions` · **sources** `registry` |
| [review_schedules.py](../../app/backend/api/preparations/review_schedules.py) | **editorial** `disclose_offering_citation`, `revision_body` · **governance** `published_heads`, `save_revision` · **preparation** `read_edition_fact` |
| [router.py](../../app/backend/api/preparations/router.py) | **editorial** `admit_community_source`, `list_moderators`, `register_community_source` · **preparation** `cancel_job`, `create_items`, `create_workspace`, `list_workspaces`, `put_input`, `read_acquisition`, `read_history`, `read_input`, `read_item`, `read_job`, `read_workspace`, `request_archived_interpretation`, `request_interpretation`, `restore_workspace`, `save_archived_items`, `save_items`, `set_grant`, `submit_item`, `trash_workspace`, `undo_operation` |
| [workbench.py](../../app/backend/api/preparations/workbench.py) | **preparation** `amend_analysis_plan`, `cancel_analysis_plan`, `continue_analysis_plan`, `preview_analysis_plan`, `read_analysis_coverage`, `read_analysis_events`, `read_analysis_plan`, `read_analysis_record_results`, `retry_uncertain_analysis_packet`, `start_analysis_plan` |
| [worksheet.py](../../app/backend/api/preparations/worksheet.py) | **preparation** `add_worksheet_row`, `apply_remap`, `list_workspace_editions`, `preview_remap`, `read_edition_fact`, `read_edition_member`, `read_worksheet`, `save_worksheet_rows` |
| [worksheet_drafts.py](../../app/backend/api/preparations/worksheet_drafts.py) | **preparation** `apply_worksheet_proposal`, `enqueue_worksheet_analysis`, `list_worksheet_analyses`, `read_worksheet_analysis` |

### app/backend/

| Caller | Legacy schemas and objects |
| --- | --- |
| [address_catalog.py](../../app/backend/address_catalog.py) | **address_catalog** `address`, `map_address`, `suggest` |
| [api/contribute/intake.py](../../app/backend/api/contribute/intake.py) | **editorial** `submit_contribution` |
| [api/contribute/visitor.py](../../app/backend/api/contribute/visitor.py) | **editorial** `read_visitor_draft_result`, `request_visitor_draft_analysis`, `stage_visitor_draft`, `submit_visitor_draft` |
| [api/geocoder/router.py](../../app/backend/api/geocoder/router.py) | **preparation** `moderation_selection` |
| [api/preview/subjects.py](../../app/backend/api/preview/subjects.py) | **sources** `captures`, `datasets`, `normalized_subjects`, `processing_runs`, `registry` |
| [geocoding/registry.py](../../app/backend/geocoding/registry.py) | **access** `verify_session` · **editorial** `civic_key`, `geographic_civic_evidence`, `lookup_civic`, `match_geographic_candidates` |
| [geocoding/reviews.py](../../app/backend/geocoding/reviews.py) | **editorial** `decide_geographic_review`, `list_geographic_reviews`, `preparation_descriptor`, `read_geographic_item_details`, `read_geographic_review`, `read_item_geography`, `read_preparation_item`, `record_geographic_observation`, `site_impact`, `start_geographic_review` |
| [geocoding/site_reviews.py](../../app/backend/geocoding/site_reviews.py) | **editorial** `decide_geographic_site_review`, `list_geographic_site_reviews`, `preparation_descriptor`, `read_geographic_item_details`, `read_geographic_site`, `read_geographic_site_review`, `read_preparation_item`, `read_preparation_site_impact`, `read_preparation_sites`, `resolve_preparation_item`, `start_geographic_site_review` |
| [queries/public.yaml](../../app/backend/queries/public.yaml) | **api** `directory_snapshot`, `linked_service_supplements`, `public_sequence`, `public_territories` |

### community/

| Caller | Legacy schemas and objects |
| --- | --- |
| [catalogues.py](../../community/catalogues.py) | **community** `catalogues`, `corrections`, `releases`, `visible_releases` |
| [main.py](../../community/main.py) | **community** `catalogues`, `inboxes` |
| [moderation.py](../../community/moderation.py) | **community** `assignments`, `corrections`, `decisions`, `deferrals`, `inboxes`, `originals`, `reports` |
| [sheets/api.py](../../community/sheets/api.py) | **community** `catalogues`, `history`, `originals`, `pins`, `preparations`, `releases` |
| [sheets/budget.py](../../community/sheets/budget.py) | **community** `ledger` |
| [sheets/provenance.py](../../community/sheets/provenance.py) | **community** `history`, `originals`, `pins`, `preparations`, `releases` |
| [sheets/repository.py](../../community/sheets/repository.py) | **community** `history`, `preparations`, `releases` |

## Confirmed retirements

The provider omits these 27 sampled SQL calls. They map to 29 HTTP
method/path pairs. Two group helpers reuse underlying operations. A disabled
menu or an authorization error alone cannot attest removal. Check all
mounts in the candidate route table, HTTP requests with valid identifiers
and browser traffic. Preserve the legacy tests and jobs on the previous
target until drained. Keep ordinary preparation and library capabilities.

### workbench (10 calls, 10 routes)

SQL lines in [workbench.py](../../app/backend/api/preparations/workbench.py) at the pin

- L57 `preparation.preview_analysis_plan`
- L66 `preparation.read_analysis_plan`
- L74 `preparation.read_analysis_coverage`
- L82 `preparation.read_analysis_events`
- L90 `preparation.read_analysis_record_results`
- L98 `preparation.start_analysis_plan`
- L106 `preparation.continue_analysis_plan`
- L114 `preparation.cancel_analysis_plan`
- L124 `preparation.amend_analysis_plan`
- L133 `preparation.retry_uncertain_analysis_packet`

Route prefix `/moderazione/contribuisci/api/preparazioni` in [workbench.py](../../app/backend/api/preparations/workbench.py)

- L51 `POST /{workspace}/piani/anteprima`
- L62 `GET /{workspace}/piani/{plan}`
- L70 `GET /{workspace}/piani/{plan}/copertura`
- L78 `GET /{workspace}/piani/{plan}/eventi`
- L86 `GET /{workspace}/piani/{plan}/schede/{item}/risultati`
- L94 `POST /{workspace}/piani/{plan}/avvia`
- L102 `POST /{workspace}/piani/{plan}/continua`
- L110 `POST /{workspace}/piani/{plan}/annulla`
- L118 `POST /{workspace}/piani/{plan}/modifica`
- L129 `POST /{workspace}/pacchetti/{packet}/ripeti`

### groups (8 calls, 10 routes)

SQL lines in [groups.py](../../app/backend/api/preparations/groups.py) at the pin

- L149 `preparation.get_group_context`
- L201 `preparation.list_groups`
- L210 `preparation.save_group`
- L217 `preparation.list_group_operations`
- L223 `preparation.read_group_operation`
- L230 `preparation.undo_group`
- L239 `preparation.read_group`
- L252 `preparation.apply_group`

Route prefix `/moderazione/contribuisci/api/preparazioni` in [groups.py](../../app/backend/api/preparations/groups.py)

- L145 `POST /{workspace}/gruppi/contesto`
- L153 `POST /{workspace}/gruppi/basi`
- L167 `POST /{workspace}/gruppi/varianti`
- L198 `GET /{workspace}/gruppi`
- L204 `POST /{workspace}/gruppi`
- L214 `GET /{workspace}/gruppi/operazioni`
- L220 `GET /{workspace}/gruppi/operazioni/{operation}`
- L226 `POST /{workspace}/gruppi/operazioni/{operation}/annulla`
- L233 `GET /{workspace}/gruppi/{group}`
- L245 `POST /{workspace}/gruppi/{group}/applica`

### proposals (5 calls, 5 routes)

SQL lines in [proposals.py](../../app/backend/api/preparations/proposals.py) at the pin

- L51 `preparation.read_workbench_proposals`
- L66 `preparation.read_workbench_proposal_members`
- L79 `preparation.read_workbench_supports`
- L88 `preparation.select_workbench_proposals`
- L97 `preparation.select_workbench_hypotheses`

Route prefix `/moderazione/contribuisci/api/preparazioni` in [proposals.py](../../app/backend/api/preparations/proposals.py)

- L47 `GET /{workspace}/lavori/{job}/proposte`
- L56 `POST /{workspace}/lavori/{job}/proposte/elementi`
- L74 `POST /{workspace}/lavori/{job}/proposte/passaggi`
- L84 `POST /{workspace}/lavori/{job}/schede/{item}/proposte`
- L93 `POST /{workspace}/lavori/{job}/schede/{item}/ipotesi`

### library (4 calls, 4 routes)

SQL lines in [library.py](../../app/backend/api/community/library.py) at the pin

- L115 `editorial.prepare_preparation_union`
- L122 `editorial.read_preparation_union`
- L130 `editorial.confirm_preparation_union`
- L142 `editorial.resolve_preparation_identity`

Route prefix `/api/community/preparazioni` in [preparations.py](../../app/backend/api/community/preparations.py)

- L142 `POST /unioni/anteprima`
- L148 `GET /unioni/{attempt}`
- L153 `POST /unioni/{attempt}/conferma`
- L188 `POST /{preparation}/identita`

Review `app/backend/main.py`, `api/preparations/pages.py` and
`api/community/preparations.py` under the backend. Search the frontend's
`features/preparations/{plans,groups,proposals}.js` and
`features/community/preparation-{union,identity}.js` together with
their imports, templates and event listeners. Preserve the assertions
in `tests/test_workbench*`, `tests/test_preparation_workbench.py` and
`tests/browser/preparation-local.spec.cjs` for the old consumer. Use
negative route and UI checks for the new one. Do not remove ordinary
reports, actions on identities or field proposals solely on a substring.
