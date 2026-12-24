from datetime import date

from django.contrib.auth.models import User
from django.test import SimpleTestCase, TestCase
from django.urls import reverse
from icalendar import Calendar

from ..ical import render_calendar
from ..models import PlannedWorkout, UserProfile, WeeklySummary, WorkoutType


class IcalGeneratorTests(SimpleTestCase):
    def test_render_calendar_with_no_workouts(self):
        doc = render_calendar([])
        self.assertIn("BEGIN:VCALENDAR", doc)
        self.assertIn("END:VCALENDAR", doc)
        self.assertNotIn("BEGIN:VEVENT", doc)

    def test_output_parses_with_icalendar_library(self):
        calendar = Calendar.from_ical(render_calendar([]))
        self.assertEqual(calendar.name, "VCALENDAR")
        self.assertEqual(calendar.get("version"), "2.0")


class WebCalFeedTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(username="runner", password="secret123")
        self.client.force_login(self.user)
        self.workout = PlannedWorkout.objects.create(
            created_by=self.user,
            workout_type=WorkoutType.RUN,
            workout_date="2026-09-02",
            total_distance="10.50",
            notes="Keep it steady",
        )

    def feed_url(self):
        return reverse("alors:planned_webcal", args=[self.user.username])

    def feed_calendar(self):
        response = self.client.get(self.feed_url())
        self.assertEqual(response.status_code, 200)
        return Calendar.from_ical(response.content)

    def test_feed_returns_icalendar_content_type(self):
        response = self.client.get(self.feed_url())
        self.assertTrue(response["Content-Type"].startswith("text/calendar"))

    def test_feed_sets_download_filename(self):
        response = self.client.get(self.feed_url())
        self.assertIn("planned-workouts.ics", response["Content-Disposition"])

    def test_feed_is_available_without_login(self):
        self.client.logout()
        calendar = self.feed_calendar()  # asserts a 200 and parses the feed
        events = list(calendar.walk("VEVENT"))
        self.assertEqual(len(events), 1)

    def test_feed_contains_a_vevent_for_each_workout(self):
        calendar = self.feed_calendar()
        events = list(calendar.walk("VEVENT"))
        self.assertEqual(len(events), 1)

    def test_vevent_has_expected_details(self):
        calendar = self.feed_calendar()
        (event,) = calendar.walk("VEVENT")
        self.assertEqual(
            event.get("uid"), f"planned-workout-{self.workout.pk}@glute-alors"
        )
        self.assertEqual(event.get("summary"), "Run workout")
        self.assertEqual(event.get("dtstart").dt, date(2026, 9, 2))
        self.assertIn("10.50 km planned", event.get("description"))
        self.assertIn("Keep it steady", event.get("description"))

    def test_feed_orders_workouts_by_date(self):
        PlannedWorkout.objects.create(
            created_by=self.user,
            workout_type=WorkoutType.WALK,
            workout_date="2026-09-01",
            total_distance="3.00",
        )
        calendar = self.feed_calendar()
        start_dates = [event.get("dtstart").dt for event in calendar.walk("VEVENT")]
        self.assertEqual(start_dates, sorted(start_dates))
        self.assertEqual(start_dates[0], date(2026, 9, 1))
        self.assertEqual(start_dates[1], date(2026, 9, 2))

    def test_feed_only_shows_workouts_visible_to_the_user(self):
        shared = User.objects.create_user(username="shared", password="secret")
        stranger = User.objects.create_user(username="stranger", password="secret")
        UserProfile.objects.create(user=shared).visibility.add(self.user)
        UserProfile.objects.create(user=stranger)
        PlannedWorkout.objects.create(
            created_by=shared,
            workout_type=WorkoutType.WALK,
            workout_date="2026-09-03",
            total_distance="5.00",
        )
        PlannedWorkout.objects.create(
            created_by=stranger,
            workout_type=WorkoutType.WALK,
            workout_date="2026-09-04",
            total_distance="6.00",
        )

        calendar = self.feed_calendar()
        start_dates = [event.get("dtstart").dt for event in calendar.walk("VEVENT")]
        self.assertEqual(start_dates, [date(2026, 9, 2), date(2026, 9, 3)])

    def test_feed_unknown_username_returns_404(self):
        url = reverse("alors:planned_webcal", args=["nobody"])
        self.assertEqual(self.client.get(url).status_code, 404)


class CalendarSummaryVisibilityTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(username="runner", password="secret123")
        self.other = User.objects.create_user(username="other", password="secret")
        UserProfile.objects.create(user=self.other).visibility.add(self.user)
        self.client.force_login(self.user)
        WeeklySummary.objects.create(
            date=date(2026, 9, 6),
            created_by=self.user,
            summary={
                "planned_workout": {
                    "run": {"workouts": 1, "total_distance": 10.0, "total_time": 0}
                },
                "workout": {},
                "effort_feeling": [],
            },
        )
        WeeklySummary.objects.create(
            date=date(2026, 9, 6),
            created_by=self.other,
            summary={
                "planned_workout": {
                    "walk": {"workouts": 1, "total_distance": 7.5, "total_time": 0}
                },
                "workout": {},
                "effort_feeling": [],
            },
        )

    def test_calendar_only_shows_the_logged_in_users_summaries(self):
        response = self.client.get(
            reverse("alors:calendar"), {"d": "2026-09-06", "r": "m"}
        )

        self.assertContains(response, "10.0")
        self.assertNotContains(response, "7.5")
