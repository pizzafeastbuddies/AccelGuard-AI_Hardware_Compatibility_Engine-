"""Command-line application scaffold."""

import typer

app = typer.Typer(
    name="accelguard",
    help="Manifest-based AI hardware compatibility analysis (foundation only).",
    no_args_is_help=True,
)


@app.callback()
def cli() -> None:
    """Provide the CLI entry point; analysis commands are not implemented yet."""


def main() -> None:
    """Run the CLI scaffold; analysis commands are not implemented yet."""
    app()
