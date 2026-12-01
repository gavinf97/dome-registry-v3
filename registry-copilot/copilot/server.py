"""How both services run. No access log: request lines and headers are never written."""

import uvicorn
from fastapi import FastAPI

from . import logs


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
