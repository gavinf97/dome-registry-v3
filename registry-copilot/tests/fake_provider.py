"""A local stand-in for a model provider. It records requests and answers from a script."""

import json
import threading
import time
from collections.abc import Callable
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any

from copilot.fields import NULL_TEXT, SECTIONS

GATE = {"isMachineLearning": True, "reason": "It trains a random forest."}


def section_of(task: str) -> str | None:
    return next((s for s in SECTIONS if f'### Field "{s}/' in task), None)


def good_answers(section: str) -> dict[str, Any]:
    answers = {
        f"{section}/{f}": {"value": NULL_TEXT, "quote": "", "page": 0, "document": 0}
        for f in SECTIONS[section]
    }
    if section == "dataset":
        answers["dataset/splits"] = {
            "value": "Split Counts: Train: 3000, Test: 1321",
            "quote": "into 3000 training and 1321 test marbles, with no marble shared between",
            "page": 1,
            "document": 0,
        }
        answers["dataset/provenance"] = {
            "value": "Total Data Points: N=9999",
            "quote": "The data set held 9999 marbles in all.",
            "page": 1,
            "document": 0,
        }
        answers["dataset/extra"] = {"value": "not a path", "quote": "", "page": 0, "document": 0}
    return {"answers": answers}


def openai_reply(text: str, finish: str = "stop", prompt: int = 3000, cached: int = 0) -> bytes:
    return json.dumps(
        {
            "choices": [
                {"message": {"role": "assistant", "content": text}, "finish_reason": finish}
            ],
            "usage": {
                "prompt_tokens": prompt,
                "completion_tokens": 200,
                "prompt_cache_hit_tokens": cached,
            },
        }
    ).encode()


def anthropic_reply(text: str, stop: str = "end_turn") -> bytes:
    return json.dumps(
        {
            "content": [{"type": "thinking", "thinking": ""}, {"type": "text", "text": text}],
            "stop_reason": stop,
            "usage": {
                "input_tokens": 100,
                "cache_creation_input_tokens": 2900,
                "cache_read_input_tokens": 0,
                "output_tokens": 200,
            },
        }
    ).encode()


Reply = tuple[int, dict[str, str], bytes]


class FakeProvider:
    def __init__(self) -> None:
        self.requests: list[dict[str, Any]] = []
        self.script: Callable[[dict[str, Any], int], Reply | None] | None = None
        self.delay = 0.0
        self.disconnects = 0
        fake = self

        class Handler(BaseHTTPRequestHandler):
            def log_message(self, *_: Any) -> None:
                pass

            def do_POST(self) -> None:
                body = json.loads(self.rfile.read(int(self.headers["content-length"])))
                entry = {"path": self.path, "headers": dict(self.headers), "body": body}
                fake.requests.append(entry)
                number = len(fake.requests)
                time.sleep(fake.delay)
                reply = fake.script(entry, number) if fake.script else None
                status, headers, data = reply or fake.default(entry)
                try:
                    self.send_response(status)
                    for key, value in headers.items():
                        self.send_header(key, value)
                    self.send_header("content-length", str(len(data)))
                    self.end_headers()
                    self.wfile.write(data)
                except OSError:
                    fake.disconnects += 1

        self._server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self._server.daemon_threads = True
        self.url = f"http://127.0.0.1:{self._server.server_port}"
        threading.Thread(target=self._server.serve_forever, daemon=True).start()

    @staticmethod
    def task(entry: dict[str, Any]) -> str:
        content = entry["body"]["messages"][-1]["content"]
        return content if isinstance(content, str) else "".join(c["text"] for c in content)

    def text_for(self, entry: dict[str, Any]) -> str:
        section = section_of(self.task(entry))
        return json.dumps(good_answers(section) if section else GATE)

    def default(self, entry: dict[str, Any]) -> Reply:
        make = anthropic_reply if entry["path"].endswith("/messages") else openai_reply
        return 200, {"content-type": "application/json"}, make(self.text_for(entry))

    def close(self) -> None:
        self._server.shutdown()
        self._server.server_close()
