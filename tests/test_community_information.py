"""Recognize declared preparations and keep mentions out of offering proposals."""

import unittest
from types import SimpleNamespace
from unittest.mock import patch

from app.backend.api.community.document_review import ReviewContext

from app.backend.api.community.tools.information import declarations, existing_codes


class OfferingInformationTests(unittest.TestCase):
    def test_explicit_course_needs_a_verifiable_passage(self):
        passage = "Offriamo un corso di preparazione all’esame di teoria della patente per donne."
        result = declarations([("Descrizione", passage)])
        self.assertEqual(result["teoria-patente"], [
            {"field": "Descrizione", "quote": passage, "context": ["per donne"]},
        ])

    def test_mentions_and_negations_are_not_offers(self):
        result = declarations([
            ("Descrizione", "Per iscriversi serve la patente."),
            ("Offerta", "Non offriamo corsi di teoria della patente."),
            ("Descrizione", "Informazioni sui corsi di teoria della patente."),
        ])
        self.assertEqual(result, {})

    def test_legacy_and_taxonomy_labels_have_the_same_identity(self):
        self.assertEqual(existing_codes(["Corso di italiano", "Corsi di italiano"]), {"italiano"})

    def test_exact_taxonomy_label_requires_a_listing_or_explicit_wording(self):
        result = declarations([("Offerta", "Docce"), ("Descrizione", "Chiedere informazioni sulle docce.")])
        self.assertEqual(result, {"docce": [{"field": "Offerta", "quote": "Docce", "context": []}]})

    def test_english_timetable_is_an_offering_but_language_of_information_is_not(self):
        text = "inglese, Mer, Gio-Dalle 17:30 alle 19:00"
        self.assertEqual(declarations([("Descrizione", f"{text}\nInformazioni disponibili in inglese.")]),
                         {"inglese": [{"field": "Descrizione", "quote": text, "context": []}]})

    def test_declared_driving_course_does_not_invent_an_exam_type(self):
        self.assertEqual(set(declarations([("Offerta", "Corso per conseguire la patente B")])), {"corso-patente"})


class WorksheetConfirmationTests(unittest.TestCase):
    def test_explicit_offer_after_exclusion_keeps_the_other_term(self):
        command = SimpleNamespace(id=None, model_fields_set=set(),
                                  values={"offer": "Corso di italiano; Corso di scrittura"})
        context = ReviewContext(command, None, {}, {}, {})
        selection = {"worksheet_prestations": {"excluded_rule": "rule", "additions": []}}
        rule = {"id": "rule", "label": "Corsi di italiano", "offer": "italiano"}
        with patch("app.backend.api.community.tools.routes.common_offer", return_value=rule):
            self.assertEqual(context.worksheet_offerings(selection),
                             [{"code": "Corso di scrittura", "label": "Corso di scrittura"}])

    def test_contact_union_preserves_mapped_site_and_note_without_duplication(self):
        context = ReviewContext(None, None, {}, {}, {})
        email = {"label": "Email", "value": "test@example.invalid", "note": "Segreteria"}
        extension = {
            "worksheet_tool_origins": {"contacts": {"tool": "wand-v1", "parsed": [email]}},
            "worksheet_mapping": {"contact_fields": [email, {"label": "Sito", "value": "https://example.invalid"}]},
        }
        self.assertEqual(context.worksheet_contacts(extension), [
            {"channel": "email", "value": "test@example.invalid", "is_public": False},
            {"channel": "other", "value": "Segreteria", "is_public": False},
            {"channel": "web", "value": "https://example.invalid", "is_public": False},
        ])


    def test_mapping_only_retains_unstructured_contact_notes(self):
        old = {"contacts": "Referente del corso\nEmail: test@example.invalid"}
        context = ReviewContext(None, None, {}, {}, old)
        extension = {"worksheet_mapping": {"contact_fields": [{"label": "Email", "value": "test@example.invalid"}]}}
        self.assertEqual(context.worksheet_contacts(extension), [
            {"channel": "email", "value": "test@example.invalid", "is_public": False},
            {"channel": "other", "value": "Referente del corso", "is_public": False},
        ])
