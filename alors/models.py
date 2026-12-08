from django.conf import settings
from django.core.exceptions import ObjectDoesNotExist
from django.core.validators import MaxValueValidator, MinValueValidator
from django.db import models
from django.urls import reverse
from django.utils import timezone as django_timezone
from django.utils.functional import cached_property
from django.core.serializers.json import DjangoJSONEncoder
from django.contrib.contenttypes.fields import GenericForeignKey
from django.contrib.contenttypes.models import ContentType
from core.models import CreatedByModel, TimeStampedModel
import time
import json
from datetime import timedelta
from bisect import bisect_left, bisect_right
from dateutil.parser import isoparse
import pytz
from parsers.fit import Fit, NullParser


class WorkoutType(models.TextChoices):
    RUN = ["run", "Run"]
    WALK = ["walk", "Walk"]
    HIKE = ["hike", "Hike"]
    STRENGTH = ["strength", "Strength"]
    RECOVERY = ["recovery", "Recovery"]
    OTHER = ["other", "Other"]


class Colour(models.TextChoices):
    """Bootstrap badge colours, shared by ``Label`` and ``Issue``."""

    PRIMARY = "primary", "Blue"
    SECONDARY = "secondary", "Grey"
    SUCCESS = "success", "Green"
    DANGER = "danger", "Red"
    WARNING = "warning", "Yellow"
    LIGHT = "light", "Light Grey"
    DARK = "dark", "Black"


class Status(models.TextChoices):
    DONE = "done", "Done"
    MISSED = "missed", "Missed"
    OVER = "over", "Over"
    UNDER = "under", "Under"


class PlannedWorkout(CreatedByModel):
    """A workout that has been planned ahead of time."""

    title = models.CharField(
        "title",
        max_length=200,
        default="",
        help_text="A short name for the workout, e.g. 'Long run'.",
    )
    workout_type = models.CharField(
        "type of workout",
        max_length=10,
        choices=WorkoutType.choices,
        default=WorkoutType.RUN,
    )
    workout_date = models.DateField("date of the workout")
    total_distance = models.DecimalField(
        "total distance (km)",
        max_digits=6,
        decimal_places=2,
        blank=True,
        null=True,
        help_text="Total planned distance in kilometers.",
    )
    status = models.CharField(
        "status",
        max_length=10,
        choices=Status.choices,
        blank=True,
        default="",
        help_text="Whether the workout was done, missed, over or under.",
    )
    is_race = models.BooleanField(
        "race",
        default=False,
        help_text="Whether this planned workout is a race.",
    )
    notes = models.TextField(
        blank=True, help_text="Markdown can be used in this field."
    )
    comment_count = models.PositiveIntegerField(
        "comment count",
        default=0,
        help_text="Number of comments on this workout.",
    )
    get_model_name_display = "Planned"
    is_planned = True
    is_actual = False

    class Meta:
        ordering = ["workout_date", "-created_at"]
        verbose_name = "planned workout"
        verbose_name_plural = "planned workouts"
        indexes = [
            models.Index(fields=["workout_date"], name="planned_workout_date_idx"),
        ]

    def __str__(self):
        return f"{self.get_workout_type_display()} on {self.workout_date}"

    def get_absolute_url(self):
        return reverse("alors:edit_planned", args=[str(self.pk)])

    def get_date_as_str(self):
        return self.workout_date.strftime("%Y-%m-%d")

    def card_summary(self):
        if self.total_distance:
            return f"**{self.total_distance} km**\n\n{self.notes}"
        return self.notes


class SavedWorkout(CreatedByModel):
    """A reusable workout that can be saved and reused."""

    title = models.CharField(
        "title",
        max_length=200,
        help_text="A short name for the saved workout, e.g. 'Easy jog'.",
    )
    text = models.TextField(
        "text",
        help_text="The workout or instructions.",
    )

    class Meta:
        ordering = ["title"]
        verbose_name = "saved workout"
        verbose_name_plural = "saved workouts"

    def __str__(self):
        return self.title


class Workout(CreatedByModel):
    """A workout that has been completed and recorded."""

    workout_date = models.DateTimeField("date of the workout")
    workout_date_for_timezone = models.DateTimeField(
        "date of the workout in the local timezone",
        blank=True,
        null=True,
        help_text="workout_date converted into the creator's timezone.",
    )
    timezone = models.CharField(
        "timezone",
        max_length=63,
        blank=True,
        default="",
        help_text="The creator's timezone when this workout was created.",
    )
    total_time = models.DurationField(
        "total time",
        help_text="Total duration, e.g. 00:45:00 (hh:mm:ss).",
    )
    workout_type = models.CharField(
        "type",
        max_length=10,
        choices=WorkoutType.choices,
    )
    total_distance = models.DecimalField(
        "total distance (km)",
        max_digits=6,
        decimal_places=2,
        blank=True,
        null=True,
        help_text="Total distance covered in kilometers.",
    )
    moving_time = models.DurationField(
        "moving time",
        blank=True,
        null=True,
        help_text="Time spent moving, e.g. 00:44:30 (hh:mm:ss).",
    )
    pace = models.DurationField(
        "pace",
        blank=True,
        null=True,
        help_text="Average pace, e.g. 00:05:30 (hh:mm:ss) per kilometer.",
    )
    elevation_gain = models.FloatField(
        "elevation gain (m)",
        blank=True,
        null=True,
        help_text="Total elevation gained in meters.",
    )
    elevation_loss = models.FloatField(
        "elevation loss (m)",
        blank=True,
        null=True,
        help_text="Total elevation lost in meters.",
    )
    effort = models.PositiveSmallIntegerField(
        "effort",
        blank=True,
        null=True,
        validators=[MinValueValidator(1), MaxValueValidator(10)],
        help_text="Rate the effort from 1 (easy) to 10 (all out).",
    )
    feeling = models.PositiveSmallIntegerField(
        "feeling",
        blank=True,
        null=True,
        validators=[MinValueValidator(1), MaxValueValidator(5)],
        help_text="Rate how you felt from 1 (poor) to 5 (great).",
    )
    notes = models.TextField(blank=True)
    comment_count = models.PositiveIntegerField(
        "comment count",
        default=0,
        help_text="Number of comments on this workout.",
    )
    workout_source = models.CharField(
        "workout source",
        max_length=200,
        blank=True,
        null=True,
        unique=True,
        help_text="Where this workout came from, e.g. Strava, Garmin, manual.",
    )
    source_url = models.URLField(
        "source url",
        max_length=500,
        blank=True,
        default="",
        help_text="A URL for the original source of this workout.",
    )
    workout_data = models.TextField(
        "workout data",
        blank=True,
        default="",
        help_text="Additional workout data, stored as JSON text.",
    )
    issues = models.ManyToManyField(
        "Issue",
        verbose_name="issues",
        related_name="workouts",
        blank=True,
        help_text="Issues related to this workout.",
    )
    get_model_name_display = "Workout"
    is_actual = True
    is_planned = False

    class Meta:
        ordering = ["-workout_date"]
        verbose_name = "workout"
        verbose_name_plural = "workouts"
        indexes = [
            models.Index(fields=["workout_date"], name="workout_date_idx"),
            models.Index(
                fields=["workout_date_for_timezone"],
                name="workout_date_tz_idx",
            ),
        ]

    def __str__(self):
        return f"{self.get_workout_type_display()} on {self.workout_date}"

    def get_absolute_url(self):
        return reverse("alors:workout_detail", args=[str(self.pk)])

    def get_date_as_str(self):
        value = self.workout_date_for_timezone or self.workout_date
        return value.strftime("%Y-%m-%d")

    def save(self, *args, **kwargs):
        """Capture the creator's timezone and the matching local workout date.

        The timezone is only filled in when it is still empty so later profile
        changes do not rewrite workouts it was captured for; the converted
        date is refreshed on every save to stay in step with ``workout_date``.
        """
        if not self.timezone:
            self.timezone = self._creator_timezone()
        if self.timezone and self.workout_date:
            self.workout_date_for_timezone = self._in_timezone(
                self.workout_date, self.timezone
            )
        super().save(*args, **kwargs)

    def _creator_timezone(self):
        """The creator's profile timezone, defaulting to settings.TIME_ZONE."""
        if self.created_by_id is None:
            return settings.TIME_ZONE
        try:
            profile = self.created_by.profile
        except ObjectDoesNotExist:
            return settings.TIME_ZONE
        return self._resolve_timezone(profile.timezone).zone

    @staticmethod
    def _resolve_timezone(tzname):
        """The pytz timezone for ``tzname``, or the settings default."""
        try:
            return pytz.timezone(tzname)
        except (pytz.UnknownTimeZoneError, ValueError):
            return pytz.timezone(settings.TIME_ZONE)

    @classmethod
    def _in_timezone(cls, value, tzname):
        """Return a naive UTC datetime as a naive wall clock in ``tzname``."""
        if django_timezone.is_naive(value):
            value = value.replace(tzinfo=pytz.utc)
        return value.astimezone(cls._resolve_timezone(tzname)).replace(tzinfo=None)

    @cached_property
    def get_planned(self):
        """The planned workout for this run, if any.

        Cached per instance: the workout card reads it several times, and the
        calendar pre-answers it in bulk before rendering.
        """
        if self.workout_type == "run":
            # A day can hold several planned workouts; show the earliest one.
            # Compare on the local date: the planned rows are plain dates.
            local_date = (self.workout_date_for_timezone or self.workout_date).date()
            return PlannedWorkout.objects.filter(workout_date=local_date).first()
        return None

    def status(self):
        obj = self.get_planned
        if not obj:
            return ""
        return obj.status

    def get_effort_as_text(self):
        return {
            1: "Very light",
            2: "Light",
            3: "Light",
            4: "Moderate",
            5: "Moderate",
            6: "Moderate",
            7: "Hard",
            8: "Hard",
            9: "Very Hard",
            10: "Max Effort",
        }.get(self.effort, "")

    def get_feeling_as_text(self):
        return {5: "Great", 4: "Good", 3: "Normal", 2: "Poor", 1: "Terrible"}.get(
            self.feeling, ""
        )

    @cached_property
    def get_workout_data(self):
        """The parsed FIT data for this workout.

        Decoding ``workout_data`` is expensive (it can be several megabytes),
        so it is parsed once per instance and shared by the view and the chart
        template filters.
        """
        if not self.workout_data:
            return NullParser()
        try:
            return Fit(json.loads(self.workout_data))
        except (ValueError, TypeError):
            return NullParser()


class Note(CreatedByModel):
    """A Markdown note created by a user."""

    text = models.TextField(
        "note",
        help_text="Markdown is supported.",
    )

    class Meta:
        ordering = ["-created_at"]
        verbose_name = "note"
        verbose_name_plural = "notes"

    def __str__(self):
        text = self.text if len(self.text) <= 80 else self.text[:77] + "…"
        return f"{self.created_by or 'Anonymous'}: {text}"


class Comment(CreatedByModel):
    """A Markdown comment attached to a planned or completed workout."""

    text = models.TextField(
        "comment",
        help_text="Your comment; Markdown is supported.",
    )
    planned_workout = models.ForeignKey(
        "PlannedWorkout",
        verbose_name="planned workout",
        related_name="comments",
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        help_text="The planned workout this comment is about.",
    )
    workout = models.ForeignKey(
        "Workout",
        verbose_name="workout",
        related_name="comments",
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        help_text="The completed workout this comment is about.",
    )
    weights_workout = models.ForeignKey(
        "weights.WeightsWorkout",
        verbose_name="weights workout",
        related_name="comments",
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        help_text="The completed weights workout this comment is about.",
    )

    class Meta:
        ordering = ["created_at"]
        verbose_name = "comment"
        verbose_name_plural = "comments"

    @property
    def created_at_local(self):
        """The comment time in the current user's timezone.

        Timestamps are stored as naive UTC; render them as a naive wall-clock
        time so the template does not show a timezone offset.
        """
        if self.created_at is None:
            return None
        value = self.created_at
        if django_timezone.is_naive(value):
            value = value.replace(tzinfo=pytz.utc)
        return value.astimezone(django_timezone.get_current_timezone()).replace(
            tzinfo=None
        )

    def __str__(self):
        text = self.text if len(self.text) <= 80 else self.text[:77] + "…"
        return f"{self.created_by or 'Anonymous'}: {text}"


class Issue(CreatedByModel):
    """A reported issue or bug to track."""

    title = models.CharField(
        "title",
        max_length=200,
        help_text="A short summary of the issue.",
    )
    colour = models.CharField(
        "colour",
        max_length=20,
        choices=Colour.choices,
        default=Colour.PRIMARY,
        help_text="A Bootstrap badge colour.",
    )

    class Meta:
        ordering = ["title"]
        verbose_name = "issue"
        verbose_name_plural = "issues"

    def __str__(self):
        return self.title


class WeeklySummary(models.Model):
    """One user's summary of a week, with arbitrary JSON data."""

    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        verbose_name="created by",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        help_text="The user this summary belongs to.",
    )
    date = models.DateField(
        "date",
        help_text="The week this summary relates to (e.g. the Monday).",
    )
    summary = models.JSONField(
        "summary",
        default=dict,
        blank=True,
        help_text="Summary data as JSON.",
    )

    class Meta:
        ordering = ["-date"]
        verbose_name = "weekly summary"
        verbose_name_plural = "weekly summaries"
        constraints = [
            models.UniqueConstraint(
                fields=["date", "created_by"],
                name="uniq_weekly_summary_date_user",
            ),
        ]

    def __str__(self):
        return f"Week starting {self.date}"

    def get_date_as_str(self):
        return self.date.strftime("%Y-%m-%d")

    def get_workout_time_as_str(self):
        seconds = self._category_totals("workout")[2]
        return time.strftime("%H:%M:%S", time.gmtime(seconds))


class Label(CreatedByModel):
    """A named, coloured date range used to tag things."""

    Colour = Colour  # module-level choices shared with Issue

    title = models.CharField(
        "title",
        max_length=200,
        help_text="A short name for the label.",
    )
    colour = models.CharField(
        "colour",
        max_length=20,
        choices=Colour.choices,
        default=Colour.PRIMARY,
        help_text="A Bootstrap badge colour.",
    )
    start_date = models.DateField("start date")
    end_date = models.DateField("end date")

    class Meta:
        ordering = ["start_date", "title"]
        verbose_name = "label"
        verbose_name_plural = "labels"
        indexes = [
            models.Index(fields=["start_date"], name="label_start_date_idx"),
        ]

    def __str__(self):
        return self.title

    def get_dates_as_list(self, start=None, end=None):
        """Return the label's dates as ``YYYY-MM-DD`` strings.

        ``start`` and ``end`` optionally clip the range, letting callers such as
        the calendar expand a label only over the days it displays.
        """
        start_date = max(self.start_date, start) if start else self.start_date
        end_date = min(self.end_date, end) if end else self.end_date
        result = []
        for k in range(0, 100):
            date = start_date + timedelta(days=k)
            if date > end_date:
                return result
            result.append(date.strftime("%Y-%m-%d"))
        raise IterationError("Start and end date are more than 100 days apart.")


class NotificationManager(models.Manager):
    """Manager with helpers for per-user notification state."""

    def mark_read_for(self, user, target):
        """Mark a user's notifications about ``target`` as read.

        This covers notifications pointing straight at the planned/completed
        workout as well as notifications about comments left on it (comments
        are shown on the workout's detail page).
        """
        content_type = ContentType.objects.get_for_model(target)
        self.filter(
            recipient=user,
            read=False,
            content_type=content_type,
            object_id=target.pk,
        ).update(read=True)

        from weights.models import WeightsWorkout

        if isinstance(target, PlannedWorkout):
            comment_ids = Comment.objects.filter(planned_workout=target).values_list(
                "pk", flat=True
            )
        elif isinstance(target, Workout):
            comment_ids = Comment.objects.filter(workout=target).values_list(
                "pk", flat=True
            )
        elif isinstance(target, WeightsWorkout):
            comment_ids = Comment.objects.filter(
                weights_workout=target
            ).values_list("pk", flat=True)
        else:
            return

        comment_type = ContentType.objects.get_for_model(Comment)
        self.filter(
            recipient=user,
            read=False,
            content_type=comment_type,
            object_id__in=list(comment_ids),
        ).update(read=True)


class Notification(TimeStampedModel):
    """Record that a linked model was added or edited."""

    class Action(models.TextChoices):
        ADDED = "added", "Added"
        EDITED = "edited", "Edited"

    # The object the notification is about, e.g. a Comment, PlannedWorkout or
    # Workout, via a generic foreign key.
    content_type = models.ForeignKey(
        ContentType,
        verbose_name="content type",
        on_delete=models.CASCADE,
    )
    object_id = models.PositiveIntegerField("object id")
    content_object = GenericForeignKey("content_type", "object_id")

    action = models.CharField(
        "action",
        max_length=10,
        choices=Action.choices,
        default=Action.ADDED,
        help_text="What happened to the linked object.",
    )
    actor = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        verbose_name="actor",
        related_name="notifications_acted",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        help_text="The user who performed the action.",
    )
    recipient = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        verbose_name="recipient",
        related_name="notifications",
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        help_text="The user this notification is for.",
    )
    read = models.BooleanField(
        "read",
        default=False,
        help_text="Whether this notification has been read.",
    )
    objects = NotificationManager()

    class Meta:
        ordering = ["-created_at"]
        verbose_name = "notification"
        verbose_name_plural = "notifications"
        indexes = [
            models.Index(
                fields=["content_type", "object_id"],
                name="notif_content_object_idx",
            ),
            models.Index(
                fields=["recipient", "read"],
                name="notif_recipient_read_idx",
            ),
            models.Index(fields=["created_at"], name="notif_created_at_idx"),
        ]

    def __str__(self):
        actor = self.actor or "System"
        return f"{actor} {self.action} {self.content_object}"

    def target(self):
        """The planned/completed workout this notification points at.

        Notifications about comments are resolved to the workout or plan the
        comment was left on.
        """
        obj = self.content_object
        if isinstance(obj, Comment):
            obj = obj.planned_workout or obj.workout or obj.weights_workout
        return obj

    def get_absolute_url(self):
        from weights.models import WeightsWorkout

        target = self.target()
        if isinstance(target, PlannedWorkout):
            return reverse("alors:edit_planned", args=[str(target.pk)])
        if isinstance(target, Workout):
            return reverse("alors:workout_detail", args=[str(target.pk)])
        if isinstance(target, WeightsWorkout):
            return reverse("weights:workout_perform", args=[str(target.pk)])

    def summary(self):
        actor = self.actor or "Someone"
        verb = "added" if self.action == self.Action.ADDED else "edited"
        object_name = ""
        iscomment = False
        if isinstance(self.content_object, Comment):
            object_name = "comment"
            iscomment = True
        else:
            object_name = self.content_object.get_workout_type_display()

        for attribute in ["is_actual", "is_planned"]:
            setattr(self, attribute, getattr(self.content_object, attribute, False))

        return {
            "actor": actor,
            "verb": verb,
            "object_name": object_name,
            "is_comment": iscomment,
            "is_actual": self.is_actual,
            "is_planned": self.is_planned,
        }


class UserProfile(TimeStampedModel):
    """Extra per-user settings, such as their role."""

    class Role(models.TextChoices):
        COACH = "coach", "Coach"
        ATHLETE = "athlete", "Athlete"

    class WeightUnit(models.TextChoices):
        METRIC = "metric", "Metric (kg)"
        IMPERIAL = "imperial", "Imperial (lb)"

    user = models.OneToOneField(
        settings.AUTH_USER_MODEL,
        verbose_name="user",
        related_name="profile",
        on_delete=models.CASCADE,
    )
    role = models.CharField(
        "role",
        max_length=10,
        choices=Role.choices,
        default=Role.ATHLETE,
        help_text="Whether this user is a coach or an athlete.",
    )
    visibility = models.ManyToManyField(
        settings.AUTH_USER_MODEL,
        verbose_name="visibility",
        related_name="visible_profiles",
        blank=True,
        help_text="The users who can see your added workouts, comments and so on.",
    )
    units = models.CharField(
        "units",
        max_length=10,
        choices=WeightUnit.choices,
        default=WeightUnit.IMPERIAL,
        help_text="Whether to show weights in metric or imperial units. Speed and distance is in km, because this is Canada 🇨🇦",
    )
    timezone = models.CharField(
        "timezone",
        max_length=63,
        default=settings.TIME_ZONE,
        help_text="Your local timezone, used to show dates and times.",
    )
    avatar = models.FileField(
        "profile image",
        upload_to="avatars/",
        blank=True,
        null=True,
        help_text="An image shown next to your name.",
    )
    show_add_plan = models.BooleanField(
        "show add plan",
        default=True,
        help_text="Whether to show the Add plan option on the calendar.",
    )
    send_daily_email = models.BooleanField(
        "send daily email",
        default=False,
        help_text="Receive a daily email about your training.",
    )
    send_comment_email = models.BooleanField(
        "send email on comment",
        default=False,
        help_text="Receive an email when someone comments on a workout.",
    )

    class Meta:
        verbose_name = "user profile"
        verbose_name_plural = "user profiles"

    def __str__(self):
        return f"{self.user} ({self.get_role_display()})"
