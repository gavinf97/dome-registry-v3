import json
import socket
import time

import httpx
import pytest

from copilot.fields import NULL_TEXT, PATHS

from .conftest import SHARED, Service, of, own
from .fake_provider import GATE, openai_reply, section_of
from .make_pdf import CANARY_SENTENCE, PAPER, make_pdf, paper

KEY = "sk-own-canary-key-987654321"


TICKET = "eyJ4IjoxfQ." + "A" * 43


def empty(folder) -> bool:
    return list(folder.iterdir()) == []


def test_health(service):
    body = httpx.get(f"{service.url}/health", trust_env=False).json()
    assert body == {
        "status": "ok",
        "defaults": [
            {"id": "deepseek", "model": "deepseek-flash", "mode": "small", "available": True},
            {
                "id": "ai4eosc",
                "model": "AI4EOSC/mistralai/Mistral-Small-3.1-24B-Instruct-2503",
                "embedModel": "AI4EOSC/Qwen/Qwen3-Embedding-4B",
                "mode": "short-context",
                "available": True,
            },
        ],
        "defaultModel": "deepseek-flash",
        "defaultAvailable": True,
        "promptVersion": "small@1.0.0",
        "modes": [
            {"id": "large", "label": "Large model", "version": "1.1.0"},
            {"id": "small", "label": "Small model", "version": "1.0.0"},
            {"id": "short-context", "label": "Short context", "version": "1.0.0"},
            {"id": "details", "label": "Paper details", "version": "1.0.0"},
        ],
        "relayAvailable": False,
    }


def test_health_says_whether_the_relay_answers(tmp_path, fake):
    fake.relay_ready = True
    service = Service(tmp_path, fake)
    try:
        for _ in range(20):
            body = httpx.get(f"{service.url}/health", trust_env=False).json()
            if body["relayAvailable"]:
                break
            time.sleep(0.2)
        assert body["relayAvailable"] is True
    finally:
        service.close()


def test_a_whole_run(service, fake):
    events = service.run(title="Marbles")
    assert [e["stage"] for e in of(events, "stage")] == ["reading", "checking", "drafting"]
    started = of(events, "started")[0]
    assert started["pages"] == 2
    assert of(events, "detail") == []
    assert started["model"] == "deepseek-flash"
    assert of(events, "gate")[0]["isMachineLearning"] is True
    answers = {e["path"]: e for e in of(events, "answer")}
    assert set(answers) == set(PATHS)
    splits = answers["dataset/splits"]
    assert splits["quoteVerified"] is True
    assert splits["page"] == 2  # the model said page 1
    wrong = answers["dataset/provenance"]
    assert wrong["quoteVerified"] is False
    assert wrong["quote"]
    missing = answers["model/output"]
    assert missing["value"] == NULL_TEXT
    assert (missing["quote"], missing["page"], missing["quoteVerified"]) == (None, None, False)
    usage = of(events, "usage")[-1]
    assert usage["inputTokens"] == 15_000
    assert usage["outputTokens"] == 1_000
    assert 0 < usage["costUsd"] < 0.02
    assert events[-1] == {"type": "done", "answers": 21}
    assert len(fake.requests) == 5
    assert empty(service.tmp)


def test_the_prefix_is_the_same_for_every_call_and_holds_no_email(service, fake):
    service.run()
    users = [r["body"]["messages"][1]["content"] for r in fake.requests]
    systems = {r["body"]["messages"][0]["content"] for r in fake.requests}
    assert len(systems) == 1
    blocks = {u[: u.index("=== END PAPER DATA")] for u in users}
    assert len(blocks) == 1
    block = blocks.pop()
    assert CANARY_SENTENCE in block
    assert "@" not in block
    assert "[email removed]" in block
    assert "[Page 2]" in block


def test_open_full_text(service, fake):
    words = "\n".join(line for page in PAPER for line in page)
    events = service.run(text=words)
    answers = {e["path"]: e for e in of(events, "answer")}
    assert of(events, "started")[0]["pages"] == 0
    assert answers["dataset/splits"]["quoteVerified"] is True
    assert answers["dataset/splits"]["page"] is None
    assert "@example.org" not in json.dumps([r["body"] for r in fake.requests])


def test_any_number_of_supplements(service, fake):
    def note(i):
        return [
            f"Supplementary note {i} tells of marble {i} and its glaze in full words.",
            f"The workshop of potter {i} made it in {1900 + i}, and it was round and small.",
            f"More on marble {i} can be read in the book of the workshop, page {i}.",
            f"The kiln of potter {i} was hot and the glaze of marble {i} was blue.",
        ]

    extra = [make_pdf([note(i)]) for i in range(1, 26)]
    events = service.run([paper(), *extra])
    assert events[-1] == {"type": "done", "answers": 21}
    assert of(events, "error") == []
    assert of(events, "started")[0]["pages"] == 27
    assert "[Document 25: supplementary material]" in fake.task(fake.requests[0]) + fake.task(
        fake.requests[1]
    )


def test_supplements_past_the_room_for_text_are_left_out(service, fake):
    def long(seed):
        stems = [
            "marble",
            "glaze",
            "kiln",
            "potter",
            "forest",
            "tree",
            "depth",
            "score",
            "split",
            "median",
            "feature",
            "value",
        ]

        def line(n):
            picks = [(n * 7919 + k * 104729 + seed * 1299709) % 999983 for k in range(8)]
            return " ".join(f"{stems[p % 12]}{stems[p % 11]} {p % 97}" for p in picks)[:95]

        return make_pdf([[line(p * 58 + i) for i in range(58)] for p in range(40)])

    events = service.run([paper(), *(long(i) for i in range(1, 5))])
    assert events[-1] == {"type": "done", "answers": 21}
    notes = [e for e in of(events, "error") if e["code"] == "too_long"]
    assert len(notes) == 1
    assert notes[0]["fatal"] is False
    assert of(events, "started")[0]["characters"] <= 600_000
    assert empty(service.tmp)


def test_supplementary_file_that_cannot_be_read_is_left_out(service):
    events = service.run([paper(), make_pdf([[]]), b"%PDF-1.4 broken" + b" " * 2000])
    errors = of(events, "error")
    assert [e["fatal"] for e in errors] == [False, False]
    assert events[-1]["type"] == "done"


@pytest.mark.parametrize(
    ("data", "code"),
    [
        (make_pdf([[]]), "no_text"),
        (make_pdf(PAPER, encrypted=True), "bad_pdf"),
        (b"%PDF-1.4 broken" + b"\x00" * 2000, "bad_pdf"),
    ],
)
def test_a_paper_that_cannot_be_read_ends_the_run(service, fake, data, code):
    events = service.run([data])
    assert events[-1]["type"] == "error"
    assert events[-1]["code"] == code
    assert events[-1]["fatal"] is True
    assert fake.requests == []
    assert empty(service.tmp)


def test_not_machine_learning(service, fake):
    no = json.dumps({**GATE, "isMachineLearning": False})
    fake.script = lambda *_: (200, {}, openai_reply(no))
    events = service.run()
    assert of(events, "gate")[0]["isMachineLearning"] is False
    assert (events[-1]["code"], events[-1]["fatal"]) == ("not_ml", True)
    assert len(fake.requests) == 1


def test_blank_output_is_asked_again_after_a_wait(service, fake):
    # A blank reply means a busy provider, so the same task is asked again after a wait.
    blank_once = set()

    def script(entry, _):
        section = section_of(fake.task(entry))
        if section not in blank_once:
            blank_once.add(section)
            return 200, {}, openai_reply("    ")
        return None

    fake.script = script
    events = service.run()
    assert events[-1] == {"type": "done", "answers": 21}
    assert len(fake.requests) == 10


def test_a_section_that_stays_blank_costs_only_itself(service, fake):
    fake.script = lambda entry, _: (
        (200, {}, openai_reply("", "length")) if section_of(fake.task(entry)) == "model" else None
    )
    events = service.run()
    errors = of(events, "error")
    assert len(errors) == 1
    assert errors[0]["fatal"] is False
    assert "Model section" in errors[0]["message"]
    assert events[-1] == {"type": "done", "answers": 17}
    assert not any(e["path"].startswith("model/") for e in of(events, "answer"))


def test_a_run_stops_at_its_cost_limit(service, fake):
    events = service.run(maxCostUsd=0.0005)
    assert events[-1]["code"] == "cost_cap"
    assert fake.requests == []

    def script(entry, _):
        text = fake.text_for(entry)
        return 200, {}, openai_reply(text, prompt=40_000)

    fake.script = script
    events = service.run(maxCostUsd=0.02)
    assert any(e["code"] == "cost_cap" for e in of(events, "error"))
    assert of(events, "usage")[-1]["costUsd"] <= 0.02


def test_a_call_that_is_cut_off_counts_in_full(service, fake):
    """One section fails for good while another is under way. The other may still be billed."""

    def script(entry, _):
        section = section_of(fake.task(entry))
        if section == "dataset":
            return 402, {}, b""
        if section == "optimization":
            time.sleep(2)
        return None

    fake.script = script
    events = service.run()
    assert events[-1]["code"] == "quota"
    # The gate cost well under a cent. The held cost of the other call is on top.
    assert of(events, "usage")[-1]["costUsd"] > 0.005


def test_a_details_run(service, fake):
    events = service.run(task="details")
    assert [e["stage"] for e in of(events, "stage")] == ["reading", "checking", "drafting"]
    assert of(events, "started")[0]["promptVersion"] == "details@1.0.0"
    assert of(events, "answer") == []
    found = {f"{e['path']}/{e['key']}": e for e in of(events, "detail")}
    for e in found.values():
        assert set(e) == {
            "type",
            "path",
            "key",
            "value",
            "quote",
            "page",
            "document",
            "quoteVerified",
        }
    values = {k: e["value"] for k, e in found.items() if e["value"] != "not_reported"}
    assert values == {
        "dataset/splits/trainTestPoints": "training 3000, test 1321",
        "dataset/splits/validationUsed": "no",
        "dataset/availability/links": ["https://data.example.org/set-7"],
        "optimization/parameters/count": 1250,
        "model/availability/sourceReleased": "yes",
        "model/availability/links": ["https://code.example.org/marbles/sorter"],
        "model/availability/licences": ["MIT"],
    }
    count = found["optimization/parameters/count"]
    assert (count["page"], count["quoteVerified"]) == (2, True)  # the model said page 1
    missing = found["evaluation/confidence/hasIntervals"]
    assert (missing["value"], missing["quote"], missing["page"]) == ("not_reported", None, None)
    assert missing["quoteVerified"] is False
    reported = 22 - 2  # every yes or no detail except the two that were answered
    assert len(found) == reported + 7
    assert of(events, "progress")[-1] == {"type": "progress", "done": 61, "total": 61}
    assert events[-1] == {"type": "done", "answers": len(found)}
    assert of(events, "usage")[-1]["costUsd"] > 0
    assert len(fake.requests) == 5
    systems = {r["body"]["messages"][0]["content"] for r in fake.requests}
    assert len(systems) == 1
    assert "@" not in fake.requests[0]["body"]["messages"][1]["content"]
    assert empty(service.tmp)


def test_details_from_open_full_text(service):
    words = "\n".join(line for page in PAPER for line in page)
    found = {e["key"]: e for e in of(service.run(text=words, task="details"), "detail")}
    assert found["trainTestPoints"]["quoteVerified"] is True
    assert found["trainTestPoints"]["page"] is None
    assert found["sourceReleased"]["value"] == "yes"


def test_details_keep_the_gate_the_cost_limit_and_the_retry(service, fake):
    no = json.dumps({**GATE, "isMachineLearning": False})
    fake.script = lambda *_: (200, {}, openai_reply(no))
    assert service.run(task="details")[-1]["code"] == "not_ml"
    fake.script = None
    assert service.run(task="details", maxCostUsd=0.0005)[-1]["code"] == "cost_cap"
    fake.script = lambda entry, _: (
        (200, {}, openai_reply(" ")) if section_of(fake.task(entry)) == "model" else None
    )
    before = len(fake.requests)
    events = service.run(task="details")
    assert [e["fatal"] for e in of(events, "error")] == [False]
    assert "Model section" in of(events, "error")[0]["message"]
    # The check, three sections, and the model section asked once and after each of 3 waits.
    assert len(fake.requests) - before == 8
    assert not any(e["path"].startswith("model/") for e in of(events, "detail"))


def test_own_key(service, fake):
    events = service.run(key=KEY, **own("api.anthropic.com/v1", "claude-sonnet-5-5"))
    assert events[-1]["type"] == "done"
    assert of(events, "usage")[-1]["costUsd"] is None
    assert fake.requests[0]["headers"]["x-api-key"] == KEY
    assert fake.requests[0]["body"]["model"] == "claude-sonnet-5-5"


def relayed(data: bytes, status: int = 200):
    return 200, {"X-Relay": "answer", "X-Relay-Status": str(status)}, data


def test_an_unknown_host_is_called_by_the_relay(service, fake):
    fake.script = lambda entry, _: relayed(openai_reply(fake.text_for(entry)))
    events = service.run(key=KEY, **own("llm.example.org/v1", "org/model-1", ticket=TICKET))
    assert events[-1] == {"type": "done", "answers": 21}
    assert of(events, "usage")[-1]["costUsd"] is None
    assert {r["path"] for r in fake.requests} == {"/call"}
    for r in fake.requests:
        assert r["headers"]["X-Relay-Ticket"] == TICKET
        assert r["headers"]["X-Model-Key"] == KEY
        assert "Authorization" not in r["headers"]
        assert "X-Copilot-Key" not in r["headers"]
        assert r["body"]["model"] == "org/model-1"


def test_a_known_host_never_uses_the_relay(service, fake):
    service.run(key=KEY, **own("api.openai.com/other", ticket=TICKET))
    assert {r["path"] for r in fake.requests} == {"/chat/completions"}


def test_a_host_that_cannot_be_reached_ends_the_run_in_one_sentence(service, fake):
    said = set()
    for word in ("unreachable", "lost"):
        fake.script = lambda *_, word=word: (502, {"X-Relay": word}, b"")
        events = service.run(key=KEY, **own("llm.example.org/v1", ticket=TICKET))
        assert (events[-1]["code"], events[-1]["fatal"]) == ("provider_down", True)
        said.add(events[-1]["message"])
    assert len(said) == 1


def test_a_refused_key_ends_the_run_once(service, fake):
    fake.script = lambda *_: (401, {}, b"your key " + KEY.encode())
    events = service.run(key=KEY, **own("api.openai.com/v1"))
    assert [e["code"] for e in of(events, "error")] == ["key_refused"]
    assert KEY not in json.dumps(events)


@pytest.mark.parametrize(
    ("kwargs", "status"),
    [
        ({"shared": "wrong"}, 401),
        ({"shared": ""}, 401),
        (own("api.openai.com/v1"), 400),
        ({**own("api.openai.com/v1"), "key": "short"}, 400),
        ({**own("api.openai.com/v1"), "model": None, "key": KEY}, 400),
        ({"provider": "own", "model": "m-1", "key": KEY}, 400),
        ({"provider": "own", "baseUrl": "http://api.openai.com", "model": "m", "key": KEY}, 400),
        ({"provider": "own", "baseUrl": "https://127.0.0.1", "model": "m", "key": KEY}, 400),
        ({"provider": "own", "baseUrl": ["https://a.example.org"], "model": "m", "key": KEY}, 400),
        ({**own("llm.example.org/v1"), "key": KEY}, 400),
        ({**own("llm.example.org/v1"), "key": KEY, "ticket": "x"}, 400),
        ({**own("llm.example.org/v1"), "key": KEY, "ticket": 7}, 400),
        ({"ticket": TICKET}, 400),
        ({"baseUrl": "https://api.openai.com/v1"}, 400),
        ({"provider": "openai", "model": "m-1", "key": KEY}, 400),
        ({"provider": "evil"}, 400),
        ({"model": "a/../b"}, 400),
        ({"model": "deepseek-v4-pro"}, 400),
        ({"baseUrl": "http://127.0.0.1"}, 400),
        ({"maxCostUsd": "1"}, 400),
        ({"maxCostUsd": -1}, 400),
        ({"maxCostUsd": 1000}, 400),
        ({"title": "x" * 1001}, 400),
        ({"task": "everything"}, 400),
        ({"task": ["details"]}, 400),
        ({"task": None, "role": "details"}, 400),
        ({"pdfs": [b"hello"]}, 415),
        ({"pdfs": [b"x" * 5000]}, 415),
        ({"pdfs": [paper()], "text": "both"}, 400),
        ({"pdfs": [b"%PDF-" + b"0" * (20 * 1024 * 1024)]}, 413),
        ({"text": "x" * (4 * 1024 * 1024 + 1)}, 413),
    ],
)
def test_bad_requests(service, fake, kwargs, status):
    response = service.post(**kwargs)
    assert response.status_code == status
    assert set(response.json()) == {"detail"}
    assert fake.requests == []
    assert empty(service.tmp)


def raw(service, body: bytes, headers: str) -> bytes:
    with socket.create_connection(("127.0.0.1", service.port), timeout=10) as s:
        s.sendall(
            b"POST /extract HTTP/1.1\r\nHost: x\r\n"
            + f"X-Copilot-Key: {SHARED}\r\n{headers}\r\n".encode()
            + body
        )
        return s.recv(4096)


def test_the_declared_size_is_checked_first(service):
    reply = raw(service, b"", "Content-Length: 999999999\r\n")
    assert b" 413 " in reply.splitlines()[0]


def test_a_chunked_body_with_no_size_is_still_limited(service):
    def pieces():
        yield b'--b\r\nContent-Disposition: form-data; name="pdf"; filename="a"\r\n\r\n%PDF-'
        for _ in range(400):
            yield b"0" * 65_536

    response = httpx.post(
        f"{service.url}/extract",
        content=pieces(),
        headers={"X-Copilot-Key": SHARED, "Content-Type": "multipart/form-data; boundary=b"},
        timeout=30,
        trust_env=False,
    )
    assert response.status_code == 413
    assert empty(service.tmp)


@pytest.mark.parametrize(
    "body",
    [
        b"",
        b"--b",
        b"not multipart",
        b'--b\r\nContent-Disposition: form-data; name="pdf"\r\n\r\n%PDF-1',
        b'--b\r\nContent-Disposition: form-data; name="x"\r\n\r\ny\r\n--b--\r\n',
        b"--b\r\nX-Long: " + b"a" * 10_000 + b"\r\n\r\ny\r\n--b--\r\n",
    ],
)
def test_broken_multipart(service, body):
    response = httpx.post(
        f"{service.url}/extract",
        content=body,
        headers={"X-Copilot-Key": SHARED, "Content-Type": "multipart/form-data; boundary=b"},
        trust_env=False,
    )
    assert response.status_code in (400, 415)
    assert empty(service.tmp)


def test_a_caller_that_goes_away_stops_the_run(service, fake):
    fake.delay = 1.0
    with (
        httpx.Client(trust_env=False, timeout=30) as client,
        client.stream(
            "POST",
            f"{service.url}/extract",
            headers={"X-Copilot-Key": SHARED},
            files=service.files([paper()]),
        ) as response,
    ):
        for line in response.iter_lines():
            if json.loads(line)["type"] == "gate":
                break
    time.sleep(0.5)
    seen = len(fake.requests)
    assert seen <= 3
    time.sleep(3)
    assert len(fake.requests) == seen
    assert empty(service.tmp)
    assert "caller went away" in service.log.read_text()


def test_only_so_many_runs_at_once(service, fake):
    fake.delay = 1.5
    clients, streams = [], []
    try:
        for _ in range(3):
            client = httpx.Client(trust_env=False, timeout=30)
            request = client.build_request(
                "POST",
                f"{service.url}/extract",
                headers={"X-Copilot-Key": SHARED},
                files=service.files([paper()]),
            )
            clients.append(client)
            streams.append(client.send(request, stream=True))
        assert service.post().status_code == 503
    finally:
        for s in streams:
            s.close()
        for c in clients:
            c.close()
    time.sleep(1)
    fake.delay = 0
    assert service.run()[-1]["type"] == "done"


def test_a_slow_typed_host_leaves_room_for_the_other_models(service, fake):
    fake.delay = 1.5
    fake.script = lambda entry, _: (
        relayed(openai_reply(fake.text_for(entry))) if entry["path"] == "/call" else None
    )
    typed = {"key": KEY, **own("llm.example.org/v1", "org/model-1", ticket=TICKET)}
    data = {k: v for k, v in typed.items() if k != "key"}
    with httpx.Client(trust_env=False, timeout=30) as client:
        stream = client.send(
            client.build_request(
                "POST",
                f"{service.url}/extract",
                headers={"X-Copilot-Key": SHARED, "X-Model-Key": KEY},
                files=service.files([paper()], **data),
            ),
            stream=True,
        )
        try:
            assert stream.status_code == 200
            assert service.post(**typed).status_code == 503
            assert service.run()[-1]["type"] == "done"
        finally:
            stream.close()


def test_there_are_no_other_routes(service):
    for path in ("/docs", "/openapi.json", "/redoc", "/"):
        assert httpx.get(service.url + path, trust_env=False).status_code == 404


def test_keys_and_paper_text_never_appear_anywhere(service, fake):
    """Runs the good path and many faults, then looks in every place that could keep something."""
    secrets = [
        KEY,
        SHARED,
        "sk-default-canary-000000",
        "ai4eosc-default-canary-000000",
        CANARY_SENTENCE,
        "zebrafinch",
        "secretpath",
        TICKET,
        "CANARY-BODY",
    ]
    out = []
    service_out = lambda **k: out.append(service.post(**k).text)  # noqa: E731
    service_out(key=KEY, **own("api.openai.com/v1"), title=CANARY_SENTENCE)
    for script in (
        lambda *_: (401, {}, b"CANARY-BODY " + KEY.encode()),
        lambda *_: (500, {}, b"CANARY-BODY"),
        lambda *_: (400, {}, b"CANARY-BODY zebrafinch"),
        lambda *_: (200, {}, b"CANARY-BODY not json"),
        lambda *_: (200, {}, openai_reply("CANARY-BODY " + CANARY_SENTENCE)),
        lambda *_: (200, {}, b'{"choices": [{"message": {"content": {"CANARY-BODY": 1}}}]}'),
        lambda *_: (302, {"location": f"http://{KEY}.example.org/"}, b""),
    ):
        fake.script = script
        service_out(key=KEY, **own("api.mistral.ai/v1"))
    fake.script = None
    for script in (
        None,
        lambda *_: (500, {}, b"CANARY-BODY"),
        lambda *_: (200, {}, openai_reply("CANARY-BODY " + CANARY_SENTENCE)),
        lambda *_: (200, {}, openai_reply('{"details": {"dataset/x": {"value": "CANARY-BODY"}}}')),
    ):
        fake.script = script
        service_out(key=KEY, **own("api.mistral.ai/v1"), task="details", title=CANARY_SENTENCE)
    fake.script = None
    service_out(
        key=KEY, **own("api.openai.com/v1"), task="details", pdfs=[CANARY_SENTENCE.encode()]
    )
    for script in (
        lambda *_: (502, {"X-Relay": "unreachable"}, b"CANARY-BODY"),
        lambda *_: relayed(b"CANARY-BODY " + KEY.encode(), 401),
        None,
    ):
        fake.script = script
        service_out(key=KEY, **own("secretpath.example.org/zebrafinch", ticket=TICKET))
    for script in (
        None,
        lambda *_: (401, {}, b"CANARY-BODY"),
        lambda *_: (200, {}, b"CANARY-BODY not json"),
        lambda *_: (200, {}, openai_reply("CANARY-BODY " + CANARY_SENTENCE)),
    ):
        fake.script = script
        service_out(provider="default:ai4eosc", title=CANARY_SENTENCE)
    fake.script = None
    service_out(shared=KEY)
    service_out(provider=KEY)
    service_out(pdfs=[CANARY_SENTENCE.encode()])
    service_out(pdfs=[b"%PDF-" + CANARY_SENTENCE.encode() * 40])
    service_out(pdfs=[], text=CANARY_SENTENCE)
    raw(service, CANARY_SENTENCE.encode(), f"X-Model-Key: {KEY}\r\nContent-Length: abc\r\n")
    raw(service, b"", f"X-Model-Key: {KEY}\r\nBad Header {KEY}\r\n")
    httpx.get(f"{service.url}/{KEY}?q={KEY}", trust_env=False)
    service.process.terminate()
    service.process.wait(10)
    log = service.log.read_text()
    assert log  # it does log something
    for secret in secrets:
        assert secret not in log, "in the log"
        for text in out:
            assert secret not in text, "in a response"
    assert empty(service.tmp)
