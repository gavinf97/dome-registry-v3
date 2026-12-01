"""Starts the service that reads papers. `python -m copilot.relay` starts the other one."""

from . import settings
from .app import create_app
from .server import serve


def main() -> None:
    # The container network is internal, so every address inside it may call.
    serve(create_app(settings.load()), "0.0.0.0", 8000)  # noqa: S104


if __name__ == "__main__":
    main()
