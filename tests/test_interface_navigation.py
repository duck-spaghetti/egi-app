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
        environment = Environment(loader=FileSystemLoader(ROOT / 'app/frontend/templates'))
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
