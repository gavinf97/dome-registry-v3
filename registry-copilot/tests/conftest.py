import json
import os
import socket
import subprocess
import sys
import time
from pathlib import Path
from typing import Any

import httpx
import pytest

from .fake_provider import FakeProvider
from .make_pdf import paper

ROOT = Path(__file__).resolve().parent.parent
SHARED = "s" * 40


@pytest.fixture
def fake():
    provider = FakeProvider()
    yield provider
    provider.close()


class Service:
    def __init__(
        self,
        folder: Path,
        fake: FakeProvider,
        pipeline: str = "1",
        builtins: str = "deepseek,ai4eosc",
    ) -> None:
        with socket.socket() as s:
            s.bind(("127.0.0.1", 0))
            self.port = s.getsockname()[1]
        self.url = f"http://127.0.0.1:{self.port}"
        self.tmp = folder / "tmp"
        self.tmp.mkdir()
        self.log = folder / "log"
        with self.log.open("wb") as log:
            self.process = subprocess.Popen(
                [
                    sys.executable,
                    "-B",
                    "-m",
                    "tests.serve",
                    str(self.port),
                    fake.url,
                    pipeline,
                    builtins,
                ],
                cwd=ROOT,
                env={"PATH": os.environ["PATH"], "TMPDIR": str(self.tmp)},
                stdout=log,
                stderr=log,
            )
        for _ in range(100):
            try:
                httpx.get(f"{self.url}/health", trust_env=False)
                return
            except httpx.HTTPError:
                time.sleep(0.1)
        raise RuntimeError("the service did not start")

    @staticmethod
    def request(**over: Any) -> str:
        data = {"runId": "r1", "provider": "default", "maxCostUsd": 0.25, **over}
        return json.dumps({k: v for k, v in data.items() if v is not None})

    def files(self, pdfs: list[bytes], text: str | None = None, **over: Any) -> list:
        parts: list = [("request", (None, self.request(**over), "application/json"))]
        parts += [("pdf", (f"{i}.pdf", d, "application/pdf")) for i, d in enumerate(pdfs)]
        if text is not None:
            parts.append(("text", (None, text, "text/plain")))
        return parts

    def post(
        self,
        pdfs: list[bytes] | None = None,
        text: str | None = None,
        key: str | None = None,
        shared: str = SHARED,
        **over: Any,
    ) -> httpx.Response:
        headers = {"X-Copilot-Key": shared}
        if key:
            headers["X-Model-Key"] = key
        pdfs = [paper()] if pdfs is None and text is None else pdfs or []
        return httpx.post(
            f"{self.url}/extract",
            headers=headers,
            files=self.files(pdfs, text, **over),
            timeout=60,
            trust_env=False,
        )

    def run(self, *args: Any, **kwargs: Any) -> list[dict[str, Any]]:
        response = self.post(*args, **kwargs)
        assert response.status_code == 200, response.text
        return [json.loads(line) for line in response.text.splitlines()]

    def close(self) -> None:
        self.process.terminate()
        self.process.wait(10)


@pytest.fixture
def service(tmp_path, fake):
    s = Service(tmp_path, fake)
    yield s
    s.close()


@pytest.fixture
def service2(tmp_path, fake):
    folder = tmp_path / "two"
    folder.mkdir()
    s = Service(folder, fake, "2")
    yield s
    s.close()


def own(address: str, model: str = "m-1", **over: Any) -> dict[str, Any]:
    return {"provider": "own", "baseUrl": f"https://{address}", "model": model, **over}


def of(events: list[dict[str, Any]], kind: str) -> list[dict[str, Any]]:
    return [e for e in events if e["type"] == kind]
