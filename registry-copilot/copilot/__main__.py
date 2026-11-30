"""Starts the service. No access log: request lines and headers are never written."""

import uvicorn
from fastapi import FastAPI

from . import logs, settings
from .app import create_app


def serve(app: FastAPI, host: str, port: int) -> None:
    logs.configure()
    uvicorn.run(
        app,
        host=host,
        port=port,
        log_config=None,
        access_log=False,
        server_header=False,
        limit_concurrency=32,
        timeout_keep_alive=5,
        timeout_graceful_shutdown=5,
    )


def main() -> None:
    # The container network is internal, so every address inside it may call.
    serve(create_app(settings.load()), "0.0.0.0", 8000)  # noqa: S104


if __name__ == "__main__":
    main()
