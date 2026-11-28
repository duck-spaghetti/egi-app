"""Field-level partial validation and original schedule associations in development."""
import json
import unittest

import httpx

from app.backend.api.preparations.interpretation.field_drafts import (
    development_adapter, fixture_exchange, interpret)


class DraftTests(unittest.TestCase):
    """Run the integrated adapter and worker projection without model or network access."""

    def test_independent_schedules_and_malformed_sibling(self):
        """Both source labels survive and office hours never become a course offering."""
        observations = [
            'Pre-A1 · Mar, Gio · 18:00 alle 20:00',
            'Base · MAR - GIO · 18:00–20:00',
            'A1 · Lun, Mer · 18:00 alle 20:00',
            'Segreteria: giovedì ore 15-17',
        ]
        sources = [{'text':text,'fields':['schedules']} for text in observations]

        def mutate(exchange):
            """Insert one candidate with a mismatched citation alongside genuine siblings."""
            response = fixture_exchange(exchange).json()
            part = response['output'][0]['content'][0]
            data = json.loads(part['text'])
            data['candidates'].insert(1, {**data['candidates'][0], 'quote':'unsupported'})
            part['text'] = json.dumps(data)
            return httpx.Response(200,json=response)

        valid, errors = interpret(sources, development_adapter(httpx.MockTransport(mutate)))
        self.assertEqual(errors,['invalid_candidate'])
        self.assertEqual([c['value']['course'] for c in valid], ['Pre-A1','Base','A1',None])
        self.assertEqual([c['value']['scope'] for c in valid], ['course','course','course','office'])
        for candidate in valid:
            self.assertEqual(candidate['quote'],observations[candidate['slot']])
            self.assertEqual(candidate['value']['passage'],candidate['quote'])

    def test_model_override_preserves_contract(self):
        """The model selected for this operation changes independently of the result shape."""
        source = [{'text':'Un nome','fields':['name']}]
        models = []
        def capture(exchange):
            """Record the requested model and serve the deterministic provider response."""
            models.append(json.loads(exchange.content)['model'])
            return fixture_exchange(exchange)
        transport = httpx.MockTransport(capture)
        default = interpret(source,development_adapter(transport))
        override = interpret(source,development_adapter(transport,{'draft_selected_fields':'second-fixture-model'}))
        self.assertEqual(default,override)
        self.assertEqual(models,['community-development-fixture','second-fixture-model'])

    def test_selected_field_and_permitted_context(self):
        """A schedule can use its row's frozen course with an exact original time passage."""
        source = {'text':'Mar e gio 18-20','fields':['schedules'],'course':'Pre-A1'}
        valid, errors = interpret([source], development_adapter())
        self.assertEqual(errors,[])
        self.assertEqual(valid[0]['value'],{'scope':'course','course':'Pre-A1','passage':'Mar e gio 18-20'})

    def test_redacted_time_abstains(self):
        """A course and weekday without the withheld time window cannot become an hours proposal."""
        valid, errors = interpret([{'text':'Mar e gio      ','fields':['schedules'],'course':'Pre-A1'}],development_adapter())
        self.assertEqual((valid,errors),([],[]))

    def test_unselected_field_or_missing_source_isolated(self):
        """A returned field must match an authorized slot and the original text."""
        candidate = dict(slot=0,field='name',value='Nome',scope=None,course=None,
                         start=0,end=4,quote='Nome')
        def adapter(_):
            """Return independent malformed and valid candidates in one result."""
            return {'outcome':'completed','structured_output':{'candidates':[
                [], {**candidate,'slot':99}, {**candidate,'field':'contacts'}, candidate]}}
        valid, errors = interpret([{'fields':['name'],'text':'Nome'}], adapter)
        self.assertEqual(len(valid),1)
        self.assertEqual(errors,['invalid_candidate']*3)
