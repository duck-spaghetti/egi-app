-- Run after database tests/contract/helpers.sql and fixtures.sql in the same psql session.
DO $$ DECLARE revision uuid; service uuid; BEGIN
 revision:=pg_temp.save('service','{"name":"Context root","delivery_mode":"telephone","operational_status":"active"}');
 SELECT entity_id INTO service FROM data.service_revisions WHERE revision_id=revision;
 INSERT INTO editorial.catalogue_cards VALUES('context-root',service,'57000000-0000-0000-0000-000000000001','working',
 '{"id":"context-root","name":"Context root","operational_status":"active","place":{"address":""},"r2_detail":{"contacts":[],"conditions":[],"costs":[],"schedules":[],"prestations":[]}}',
 '{"id":"context-root","name":"Context root","organization":"Fixture organization","category":null,"sources":[],"status":"active","address":"","offers":[],"facilities":[],"places":[],"contract":{},"pending":false}');
 INSERT INTO editorial.catalogue_versions VALUES('context-root',0,revision,'{}',gen_random_uuid(),'fixture',DEFAULT);
END $$;
INSERT INTO editorial.catalogue_archives VALUES
 ('metadata','fixture','{"categories":[],"concepts":[],"seeds":[]}',DEFAULT),
 ('runtime','fixture','{"identity_proposals":{},"evidence_sources":{}}',DEFAULT),
 ('reviewer-tools-pilot/runtime','fixture','{"assertions":{},"identity_proposals":{},"identity_checklists":[],"field_reviews":{},"review_batches":{},"new_services":[],"evidence_sources":{"capture":{"final_url":"https://example.invalid/fixture"}}}',DEFAULT),
 ('context-archive','fixture','{"document":{"rows":[{"values":{"name":"Retained read-only fixture"}}]}}',DEFAULT);
INSERT INTO editorial.catalogue_captures VALUES('reviewer-tools-pilot/runtime','capture',convert_to('retained bytes','UTF8'),'Retained text');
INSERT INTO editorial.catalogue_findings VALUES('reviewer-tools-pilot/runtime','reviewer-tools-pilot','context-finding','context-root',
 '{"finding_id":"context-finding","service_id":"context-root","title":"Context proposal","created_at":"2026-12-17T00:00:00Z","target":"name","evidence":[],"events":[],"dependencies":{"name":"Context root"},"options":[{"option_id":"fixture-choice","changes":{"name":"Proposed root"}}],"decision":{"action":"pending"}}');
SELECT editorial.register_preparation('96000000-0000-0000-0000-000000000001','Context aggregate','cm_catalogue','context-root',NULL,NULL,
 '{"compatibility":{"profile":"cm-v1","territory":"roma","vocabulary":"fixture"}}',gen_random_uuid());
SELECT editorial.register_preparation_member('96000000-0000-0000-0000-000000000001','97000000-0000-0000-0000-000000000001','context-root',1,gen_random_uuid());
SELECT editorial.activate_preparation_run('96000000-0000-0000-0000-000000000001','reviewer-tools-pilot/runtime','reviewer-tools-pilot',2,gen_random_uuid());
SELECT editorial.register_preparation('96000000-0000-0000-0000-000000000002','Empty independent fixture','cm_catalogue','context-empty',NULL,NULL,
 '{"compatibility":{"profile":"cm-v1","territory":"roma","vocabulary":"fixture"}}',gen_random_uuid());
SELECT editorial.register_preparation('96000000-0000-0000-0000-000000000003','Archived context','recovered_archive','context-archive','context-archive','fixture','{}',gen_random_uuid());
DO $$ DECLARE attempt jsonb; confirmed jsonb; BEGIN
 attempt:=editorial.prepare_preparation_union('[{"preparation_id":"96000000-0000-0000-0000-000000000001","expected_metadata_revision":3},{"preparation_id":"96000000-0000-0000-0000-000000000002","expected_metadata_revision":1}]',
 'Context derived',gen_random_uuid());
 confirmed:=editorial.confirm_preparation_union((attempt->>'attempt_id')::uuid,attempt->>'digest',gen_random_uuid());
END $$;
