"""Target selection and custom-override boundary."""

from accelguard.models import HardwareProfile


def select_targets(
    presets: list[str],
    overrides: dict[str, str] | None = None,
) -> list[HardwareProfile]:
    """Build requested targets from presets and overrides (not implemented yet)."""
    raise NotImplementedError("Target selection is planned.")
