"""Verify contextual navigation selection without mounting any private provider."""
from pathlib import Path
import unittest

from jinja2 import Environment, FileSystemLoader
from starlette.requests import Request

ROOT = Path(__file__).resolve().parents[1]


class NavigationSelectionTests(unittest.TestCase):
    """Keep the item geography view within its existing Preparations destination."""

    def test_preparation_geography_keeps_the_parent_selection(self):
        """Select item routes without adding or selecting unrelated geography indexes."""
        environment = Environment(loader=FileSystemLoader(ROOT / 'app/frontend/templates'), autoescape=True)
        template = environment.get_template('community/nav.html')
        for path, selected in (
            ('/community/preparazioni', True),
            ('/community/preparazioni/preparation', True),
            ('/community/geografia/preparation/item', True),
            ('/community/geocoding', False),
            ('/community/geografia-other/preparation/item', False),
        ):
            with self.subTest(path=path):
                request = Request({'type': 'http', 'path': path, 'query_string': b'', 'headers': []})
                html = template.render(request=request, community_destinations={
                    'preparations': {'available': True}, 'publication': {'available': False}})
                marker = 'href="/community/preparazioni" aria-current="page"'
                self.assertEqual(marker in html, selected)
                self.assertEqual(html.count('id="community-navigation"'), 1)
                self.assertNotIn('href="/community/geografia/', html)

    def test_map_return_uses_only_the_offered_destination(self):
        """An unavailable explicit return must never silently select default Rome."""
        environment = Environment(loader=FileSystemLoader(ROOT / 'app/frontend/templates'), autoescape=True)
        template = environment.get_template('community/nav.html')
        request = Request({'type': 'http', 'path': '/community/preparazioni/owned', 'query_string': b'', 'headers': []})
        href = '/map?catalogue=trial%2Fowned&transition_receipt=opaque'
        html = template.render(request=request, community_destinations={'map': {'available': True, 'href': href}})
        self.assertIn('href="/map?catalogue=trial%2Fowned&amp;transition_receipt=opaque"', html)
        self.assertNotIn('href="/map?lang=', html)
        for entry in ({'available': False}, {'available': True}, {'available': True, 'href': '/outside'}, None):
            with self.subTest(entry=entry):
                html = template.render(request=request, community_destinations={'map': entry})
                self.assertIn('<span class="map-return" aria-disabled="true">', html)
                self.assertNotIn('href="/map', html)
        legacy = template.render(request=request, community_destinations={})
        self.assertIn('class="map-return" href="/map?lang=it"', legacy)

    def test_brand_is_in_toolbar_above_navigation(self):
        """The shared brand precedes the sidebar instead of appearing inside it."""
        environment = Environment(loader=FileSystemLoader(ROOT / 'app/frontend/templates'), autoescape=True)
        request = Request({'type': 'http', 'path': '/community', 'query_string': b'', 'headers': []})
        html = environment.get_template('community/nav.html').render(request=request)
        self.assertIn('Segnala un servizio', html)
        toolbar, panel = html.split('<aside class="egi-nav"', 1)
        self.assertIn('class="egi-mark"', toolbar)
        self.assertNotIn('class="egi-mark"', panel)
