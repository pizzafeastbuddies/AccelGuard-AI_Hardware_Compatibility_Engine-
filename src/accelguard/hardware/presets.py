"""Built-in hardware preset lookup boundary."""

from accelguard.models import HardwareProfile


def get_preset(name: str) -> HardwareProfile:
    """Return a named built-in target preset (not implemented yet)."""
    raise NotImplementedError("Hardware presets are planned.")
