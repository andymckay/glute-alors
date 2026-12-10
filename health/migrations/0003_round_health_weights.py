from django.db import migrations


def round_weights(apps, schema_editor):
    """Whole numbers only, so the field can become an integer."""
    Health = apps.get_model("health", "Health")
    for health in Health.objects.exclude(weight=None).iterator():
        rounded = round(health.weight)
        if rounded != health.weight:
            health.weight = rounded
            health.save(update_fields=["weight"])


class Migration(migrations.Migration):
    dependencies = [
        ("health", "0002_alter_health_created_by"),
    ]

    operations = [
        migrations.RunPython(round_weights, migrations.RunPython.noop),
    ]
