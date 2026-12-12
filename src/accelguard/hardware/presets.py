"""Built-in hardware preset lookup boundary."""

from accelguard.models.hardware import HardwareTarget


def get_preset(name: str) -> HardwareTarget:
    """Return a named built-in target preset (not implemented yet)."""
    raise NotImplementedError("Hardware presets are planned.")
