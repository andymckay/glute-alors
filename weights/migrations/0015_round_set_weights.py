from django.db import migrations


def round_weights(apps, schema_editor):
    """Whole numbers only, so the field can become an integer."""
    WeightsWorkoutSet = apps.get_model("weights", "WeightsWorkoutSet")
    for model_set in WeightsWorkoutSet.objects.exclude(weight=None).iterator():
        rounded = round(model_set.weight)
        if rounded != model_set.weight:
            model_set.weight = rounded
            model_set.save(update_fields=["weight"])


class Migration(migrations.Migration):
    dependencies = [
        ("weights", "0014_weightsworkout_issues"),
    ]

    operations = [
        migrations.RunPython(round_weights, migrations.RunPython.noop),
    ]
