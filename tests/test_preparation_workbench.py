"""Work tools live in the overview of the working catalogue's preparation, not on the Home."""
from pathlib import Path
import unittest

from fastapi.templating import Jinja2Templates
from starlette.requests import Request

ROOT = Path(__file__).resolve().parents[1]
TEMPLATES = Jinja2Templates(directory=ROOT / 'app/frontend/templates')
PID = '8e422457-e35e-5a8e-a7a2-5d885877933d'


def request(path):
    return Request({'type': 'http', 'path': path, 'query_string': b'', 'headers': [], 'method': 'GET'})


def overview(workbench, binding_kind='cm_catalogue'):
    preparation = dict(preparation_id=PID, title='Roma · aggregazione', state='working', binding_kind=binding_kind,
                       counts={'items': 1785, 'active_items': 1785}, capabilities={'edit': {'available': False}})
    template = TEMPLATES.get_template('community/preparations.html')
    return template.render(request=request('/community/preparazioni/' + PID), preparation=preparation, limit=50,
        items={'items': [], 'offset': 0, 'total': 0}, workbench=workbench,
        community_destinations={'preparations': {'available': True}, 'publication': {'available': False}})


class WorkbenchTest(unittest.TestCase):
    def test_overview_links_tools_in_this_context_and_names_blocked_ones(self):
        html = overview(dict(organizations=1376, geocoding=0, contributions=2))
        self.assertIn('Strumenti di lavoro', html)
        scoped = '?preparation=' + PID
        self.assertIn(f'href="/community/catalogo{scoped}&amp;vista=dedup#dedup"', html)
        self.assertIn(f'href="/community/geocoding{scoped}"', html)
        self.assertIn(f'href="/community/organizzazioni{scoped}"', html)
        self.assertIn('1.376 denominazioni presenti', html)
        self.assertIn('Contributi da moderare · 2', html)
        panel = html[html.index('id="tools-title"'):html.index('Schede di lavoro')]
        self.assertEqual(panel.count('Non ancora disponibile'), 3)
        self.assertNotIn('href="/community/contributi', html)
        self.assertNotIn('tipo=gruppo', html)
        self.assertIn(f'href="/community/catalogo{scoped}&amp;vista=coda">Moderazione', html)

    def test_other_preparations_show_no_tools(self):
        self.assertNotIn('Strumenti di lavoro', overview(None, binding_kind='derived'))

    def test_home_only_chooses_the_context(self):
        html = TEMPLATES.get_template('community/home.html').render(request=request('/community'),
            community_destinations={'preparations': {'available': True}, 'publication': {'available': False}})
        self.assertIn('Su cosa vuoi lavorare?', html)
        self.assertNotIn('Strumenti di lavoro', html)
        self.assertNotIn('Proposte da moderare', html)


if __name__ == '__main__':
    unittest.main()
