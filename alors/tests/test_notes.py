from datetime import datetime

from django.contrib.auth.models import User
from django.test import TestCase
from django.urls import reverse

from ..models import Note


class NoteViewTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(username="runner", password="secret123")
        self.other_user = User.objects.create_user(
            username="someone-else", password="secret123"
        )
        self.client.force_login(self.user)

    def test_notes_page_adds_markdown_note(self):
        response = self.client.post(
            reverse("alors:notes"), {"text": "# Training\n\nRun **easy**."}
        )

        self.assertRedirects(response, reverse("alors:notes"))
        note = Note.objects.get()
        self.assertEqual(note.created_by, self.user)
        self.assertEqual(note.text, "# Training\n\nRun **easy**.")

    def test_page_lists_only_current_users_notes_in_reverse_chronological_order(self):
        older_note = Note.objects.create(created_by=self.user, text="Older note")
        newer_note = Note.objects.create(created_by=self.user, text="Newer note")
        Note.objects.create(created_by=self.other_user, text="Private to another user")
        Note.objects.filter(pk=older_note.pk).update(
            created_at=datetime(2026, 1, 1)
        )
        Note.objects.filter(pk=newer_note.pk).update(
            created_at=datetime(2026, 2, 1)
        )

        response = self.client.get(reverse("alors:notes"))

        self.assertEqual(response.status_code, 200)
        self.assertContains(response, "Older note")
        self.assertContains(response, "Newer note")
        self.assertNotContains(response, "Private to another user")
        self.assertLess(
            response.content.index(b"Newer note"),
            response.content.index(b"Older note"),
        )

    def test_notes_render_as_markdown(self):
        Note.objects.create(created_by=self.user, text="# Training\n\nRun **easy**.")

        response = self.client.get(reverse("alors:notes"))

        self.assertContains(response, "<h1>Training</h1>")
        self.assertContains(response, "<strong>easy</strong>")

    def test_notes_page_requires_login(self):
        self.client.logout()

        response = self.client.get(reverse("alors:notes"))

        self.assertEqual(response.status_code, 302)
