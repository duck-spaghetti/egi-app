"""Consulta projection: repaired entity names, grouped offices and shared places."""
import unittest

from app.backend.api.community.consulta import assemble, organization, sort_key


def card(id, name, org='', places=(), **extra):
    return dict(id=id, name=name, organization=org, places=list(places), **extra)


class Consulta(unittest.TestCase):

    def test_organization_repair(self):
        """Fragments, links and emails fall back to or extend the name the card carries."""
        self.assertEqual(organization(card('1', 'Mensa — Caritas Roma')), 'Caritas Roma')
        self.assertEqual(organization(card('1', 'Centro Ascolto', 'a Monte Mario')), 'Centro Ascolto a Monte Mario')
        self.assertEqual(organization(card('1', 'Centro', '(Cavalieri di Malta)')), 'Centro (Cavalieri di Malta)')
        self.assertEqual(organization(card('1', 'Centro', 'https://example.org')), 'Centro')
        self.assertEqual(organization(card('1', 'Centro', 'info@example.org')), 'Centro')
        self.assertEqual(organization(card('1', 'Centro', 'Caritas,')), 'Caritas')

    def test_sort_key(self):
        """Accents and leading punctuation do not move an entry to the top."""
        names = ['- S.O.S. Ascolto', 'Ácli', '(Cavalieri) Centro', 'Banco']
        self.assertEqual(sorted(names, key=sort_key), ['Ácli', 'Banco', '(Cavalieri) Centro', '- S.O.S. Ascolto'])

    def test_offices_grouped_by_name(self):
        """Offices sharing a parent name become children; singletons stay flat."""
        result = assemble([
            card('1', 'A', "Comunità di Sant'Egidio - Trastevere"),
            card('2', 'B', "Comunità di Sant'Egidio - Monti"),
            card('3', 'C', "Comunità di Sant'Egidio"),
            card('4', 'D', 'Banco Alimentare'),
        ])
        tree = {o['name']: o for o in result['organizations']}
        egidio = tree["Comunità di Sant'Egidio"]
        self.assertEqual(egidio['services'], ['3'])
        self.assertEqual([c['name'] for c in egidio['children']], ['Monti', 'Trastevere'])
        self.assertEqual(tree['Banco Alimentare']['children'], [])
        self.assertEqual([o['name'] for o in result['organizations']], ['Banco Alimentare', "Comunità di Sant'Egidio"])

    def test_places_shared_and_named(self):
        """A place keeps the first name any service gives it, and only located places get points."""
        result = assemble([
            card('1', 'A', places=[dict(key='p', address='Via Uno 1', latitude=41.9, longitude=12.5)]),
            card('2', 'B', places=[dict(key='p', name='Centro Uno', address='Via Uno 1'), dict(key='q', address='Via Due')]),
        ])
        self.assertEqual(result['places']['p'], {'name': 'Centro Uno', 'address': 'Via Uno 1'})
        self.assertEqual(result['points'], {'p': (12.5, 41.9)})
        self.assertEqual(result['services'][1]['places'], ['p', 'q'])
        self.assertEqual(set(result['services'][0]), {'id', 'name', 'organization', 'category', 'prestations', 'address', 'places', 'sources'})


if __name__ == '__main__':
    unittest.main()
