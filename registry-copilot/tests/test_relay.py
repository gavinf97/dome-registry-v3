import asyncio
import json
import socket
import subprocess
import sys
import time

import httpx
import pytest

from copilot import relay

from .conftest import ROOT

RELAY_KEY = "r" * 64
KEY = "sk-own-canary-key-987654321"
BASE = "https://llm.example.org/v1"
BODY = {"model": "m", "messages": [{"role": "user", "content": "zebrafinch"}]}


def ticket(base=BASE, left=600, key=RELAY_KEY, run="run-1", **over):
    data = {"runId": run, "base": base, "exp": int(time.time()) + left, **over}
    return sign(json.dumps(data).encode(), key)


def sign(raw, key=RELAY_KEY):
    body = relay.encode(raw)
    mark = relay.hmac.digest(key.encode(), body.encode(), "sha256")
    return f"{body}.{relay.encode(mark)}"


GOOD = ticket()


class Setup:
    """The relay, with a stand-in for what is behind the open proxy."""

    def __init__(self):
        self.seen: list[httpx.Request] = []
        self.reply = lambda _: httpx.Response(200, json={"ok": True})
        self.clock = time.time
        self.ready = True

    async def behind(self, request):
        self.seen.append(request)
        reply = self.reply(request)
        reply = await reply if asyncio.iscoroutine(reply) else reply
        # As it comes from a network, not read yet.
        stream = reply.stream if not reply.is_closed else httpx.ByteStream(reply.content)
        return httpx.Response(reply.status_code, headers=reply.headers, stream=stream)

    def client(self):
        outside = httpx.AsyncClient(
            transport=httpx.MockTransport(self.behind), follow_redirects=False, trust_env=False
        )

        async def listens():
            return self.ready

        app = relay.create_app(
            RELAY_KEY, client=outside, proxy_listens=listens, now=lambda: self.clock()
        )
        return httpx.AsyncClient(transport=httpx.ASGITransport(app), base_url="http://relay")

    def post(self, tickets=GOOD, body=BODY, key=KEY, path="/call", method="POST", **headers):
        """One call for each ticket. Gives the last response."""

        async def go():
            async with self.client() as client:
                for one in tickets if isinstance(tickets, list) else [tickets]:
                    response = await client.request(
                        method,
                        path,
                        headers={"X-Relay-Ticket": one, "X-Model-Key": key, **headers},
                        content=body if isinstance(body, bytes) else json.dumps(body).encode(),
                    )
                return response

        return asyncio.run(go())


@pytest.fixture
def setup():
    return Setup()


def test_one_request_to_the_address_of_the_ticket(setup):
    response = setup.post(
        **{
            "X-Copilot-Key": "shared-canary",
            "Host": "evil.example.org",
            "Authorization": "Bearer other",
            "Cookie": "a=b",
            "X-Forwarded-Host": "evil.example.org",
        }
    )
    assert response.status_code == 200
    assert response.headers["x-relay"] == "answer"
    assert response.headers["x-relay-status"] == "200"
    assert response.json() == {"ok": True}
    (request,) = setup.seen
    assert request.method == "POST"
    assert str(request.url) == f"{BASE}/chat/completions"
    assert request.headers["authorization"] == f"Bearer {KEY}"
    assert request.headers["host"] == "llm.example.org"
    assert json.loads(request.content) == BODY
    sent = {k.lower() for k in request.headers}
    assert sent <= {
        "host",
        "accept",
        "accept-encoding",
        "connection",
        "user-agent",
        "authorization",
        "content-type",
        "content-length",
    }


@pytest.mark.parametrize(
    "bad",
    [
        "",
        "x",
        "x.y",
        ticket(key="f" * 64),
        ticket(left=-1),
        ticket(left=0),
        ticket(left=7200),
        ticket(exp="9999999999"),
        ticket(exp=True),
        ticket(exp=9e9),
        ticket(run=7),
        ticket(base=7),
        ticket("http://llm.example.org/v1"),
        ticket("https://llm.example.org:8443/v1"),
        ticket("https://llm.example.org:443/v1"),
        ticket("https://llm.example.org/v1/"),
        ticket("https://LLM.example.org/v1"),
        ticket("https://llm.example.org/v1/chat/completions"),
        ticket("https://user@llm.example.org/v1"),
        ticket("https://llm.example.org/v1?x=1"),
        ticket("https://127.0.0.1/v1"),
        ticket("https://[::1]/v1"),
        ticket("https://2130706433/v1"),
        ticket("https://localhost/v1"),
        ticket("https://registry-ws/v1"),
        ticket("https://metadata.google.internal/v1"),
        ticket("https://llm.example.org/../x"),
        sign(b"not json at all, really"),
        sign(b"[1, 2, 3, 4, 5, 6, 7, 8, 9]"),
        sign(b'{"runId": "run-1", "exp": 9999999999}'),
        sign(b"\xff\xfe" * 20),
        ticket() + "x",
        ticket()[:-1],
        ticket().replace(".", ".."),
        "." + ticket(),
        ticket().split(".")[0] + ".",
        ticket("https://llm.example.org/other").split(".")[0] + "." + ticket().split(".")[1],
        "A" * 5000 + "." + "A" * 43,
    ],
)
def test_bad_tickets(setup, bad):
    response = setup.post(bad)
    assert (response.status_code, response.headers["x-relay"]) == (401, "ticket")
    assert setup.seen == []


def test_a_ticket_that_registry_ws_made(setup):
    """The ticket of ticket.spec.ts, so that both sides agree on the bytes."""
    body = (
        "eyJydW5JZCI6InJ1bi0xIiwiYmFzZSI6Imh0dHBzOi8vYXBpLmV4YW1wbGUub3JnL3YxIiwi"
        "ZXhwIjoxNzk2MTI4MjAwfQ"
    )
    setup.clock = lambda: 1796126400.0
    made = f"{body}.D2y7rjhWDPlWHFDTW3LiRX3sVwkMhJ4jX4jbKNuSTGU"
    assert setup.post(made).status_code == 200
    assert str(setup.seen[0].url) == "https://api.example.org/v1/chat/completions"


def test_the_calls_of_a_ticket_are_counted(setup):
    one, again, other = ticket(), ticket(left=700), ticket(run="run-2")
    limit = relay.CALLS_A_TICKET
    assert setup.post([one] * limit).status_code == 200
    assert len(setup.seen) == limit
    # A second ticket of the same run does not start the count again.
    response = setup.post([one] * limit + [again])
    assert (response.status_code, response.headers["x-relay"]) == (429, "calls")
    assert setup.post([one] * limit + [again, other]).status_code == 200


def test_counts_of_ended_tickets_are_forgotten(setup):
    start = time.time()
    setup.clock = lambda: start
    used = ticket(left=600)

    async def go():
        async with setup.client() as client:

            async def call(one):
                headers = {"X-Relay-Ticket": one, "X-Model-Key": KEY}
                return (await client.post("/call", headers=headers, json=BODY)).status_code

            for _ in range(relay.CALLS_A_TICKET):
                await call(used)
            assert await call(used) == 429
            setup.clock = lambda: start + 601
            assert await call(used) == 401
            assert await call(ticket(left=1200)) == 200

    asyncio.run(go())


def test_redirects_are_not_followed(setup):
    setup.reply = lambda _: httpx.Response(
        307, headers={"location": "https://other.example.org/"}, content=b"x"
    )
    response = setup.post()
    assert response.headers["x-relay-status"] == "307"
    assert "location" not in response.headers
    assert len(setup.seen) == 1


def test_no_header_of_the_provider_is_passed_on(setup):
    setup.reply = lambda _: httpx.Response(
        429, headers={"retry-after": "7", "set-cookie": "a=b", "x-relay": "other"}, content=b"x"
    )
    response = setup.post()
    assert response.status_code == 200
    assert response.headers["x-relay"] == "answer"
    assert response.headers["x-relay-status"] == "429"
    assert response.headers["x-relay-wait"] == "7"
    assert "set-cookie" not in response.headers
    setup.reply = lambda _: httpx.Response(429, headers={"retry-after": "7; x"}, content=b"x")
    assert setup.post().headers["x-relay-wait"] == "0"


def raising(error):
    def reply(_):
        raise error

    return reply


@pytest.mark.parametrize(
    "error",
    [
        httpx.ConnectError("Name or service not known llm.example.org"),
        httpx.ConnectError("certificate verify failed"),
        httpx.ConnectTimeout("slow"),
        httpx.ProxyError("403 Forbidden"),
        httpx.ProxyError("503 Service Unavailable"),
    ],
)
def test_every_host_that_cannot_be_reached_looks_the_same(setup, error):
    setup.reply = raising(error)
    response = setup.post()
    assert (response.status_code, response.headers["x-relay"]) == (502, "unreachable")
    assert response.json() == {"detail": "Not possible."}


@pytest.mark.parametrize(
    "reply",
    [
        raising(httpx.ReadTimeout("slow")),
        raising(httpx.RemoteProtocolError("odd")),
        lambda _: httpx.Response(200, content=b"x" * (relay.MAX_RESPONSE + 1)),
        lambda _: httpx.Response(
            200, headers={"content-encoding": "gzip"}, stream=httpx.ByteStream(b"\x1f\x8b")
        ),
    ],
)
def test_answers_that_break_or_are_too_big_are_lost(setup, reply):
    setup.reply = reply
    response = setup.post()
    assert (response.status_code, response.headers["x-relay"]) == (502, "lost")


@pytest.mark.parametrize(
    ("body", "status"),
    [
        (b"", 400),
        (b"not json", 400),
        (b"[]", 400),
        (b'{"messages": 1}', 400),
        (b'{"model": "m"}', 400),
        (b"[" * 100_000, 400),
        (b" " * (relay.MAX_BODY + 1), 413),
    ],
)
def test_bad_bodies(setup, body, status):
    assert setup.post(body=body).status_code == status
    assert setup.seen == []


@pytest.mark.parametrize("key", ["", "short", "has space in it", "x" * 513])
def test_bad_keys(setup, key):
    assert setup.post(key=key).status_code == 400
    assert setup.seen == []


def test_there_are_two_routes_and_a_health_answer(setup):
    assert setup.post(method="GET").status_code == 405
    assert setup.post(method="GET", path="/models").status_code == 405
    for path in ("/", "/docs", "/openapi.json", "/call/x", "/models/x"):
        assert setup.post(path=path).status_code == 404
    assert setup.post(method="GET", path="/health").json() == {"status": "ok", "ready": True}
    setup.ready = False
    assert setup.post(method="GET", path="/health").json()["ready"] is False
    assert setup.seen == []


def test_only_so_many_calls_at_once(setup):
    async def slow():
        await asyncio.sleep(0.5)
        return httpx.Response(200, json={})

    setup.reply = lambda _: slow()

    async def go():
        async with setup.client() as client:
            return await asyncio.gather(
                *(
                    client.post(
                        "/call",
                        headers={"X-Relay-Ticket": ticket(run=f"r{i}"), "X-Model-Key": KEY},
                        json=BODY,
                    )
                    for i in range(relay.CALLS_AT_ONCE + 2)
                )
            )

    codes = sorted(r.status_code for r in asyncio.run(go()))
    assert codes == [200] * relay.CALLS_AT_ONCE + [503] * 2


def test_the_client_has_one_proxy_and_checks_certificates(monkeypatch):
    for name in ("HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY"):
        monkeypatch.setenv(name, "http://127.0.0.1:9")
    monkeypatch.setenv("SSL_CERT_FILE", "/nowhere")
    client = relay.new_client()
    assert client.follow_redirects is False
    assert client.trust_env is False
    (pool,) = [t for t in client._mounts.values() if t is not None]
    assert (pool._pool._proxy_url.host, pool._pool._proxy_url.port) == (b"egress-open", 3128)
    assert pool._pool._ssl_context.verify_mode.name == "CERT_REQUIRED"
    assert pool._pool._ssl_context.check_hostname is True


def test_it_holds_no_code_that_reads_papers():
    code = (
        "import sys, copilot.relay as r; print(sorted(m for m in sys.modules if 'pdf' in m"
        " or 'jinja' in m or m in ('copilot.app', 'copilot.run', 'copilot.upload')))"
    )
    out = subprocess.run(
        [sys.executable, "-B", "-c", code], cwd=ROOT, capture_output=True, text=True, check=True
    )
    assert out.stdout.strip() == "[]"


@pytest.mark.parametrize("value", [None, "", "short"])
def test_it_does_not_start_without_its_key(tmp_path, monkeypatch, value):
    monkeypatch.setenv("COPILOT_SECRETS_DIR", str(tmp_path))
    if value is not None:
        (tmp_path / "relay_key").write_text(value)
    with pytest.raises(SystemExit) as caught:
        relay.main()
    assert "relay_key" in str(caught.value)


def test_a_caller_that_goes_away_stops_the_call(tmp_path):
    """The real server, with a listener that never answers in the place of the open proxy."""
    code = (
        "import sys, asyncio, socket, copilot.relay as r\n"
        "from copilot.server import serve\n"
        "r.PROXY_HOST, r.PROXY_PORT = '127.0.0.1', int(sys.argv[1])\n"
        "serve(r.create_app('r' * 64), '127.0.0.1', int(sys.argv[2]))\n"
    )
    listener = socket.create_server(("127.0.0.1", 0))
    listener.settimeout(10)
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        port = s.getsockname()[1]
    log = tmp_path / "log"
    with log.open("wb") as out:
        process = subprocess.Popen(
            [sys.executable, "-B", "-c", code, str(listener.getsockname()[1]), str(port)],
            cwd=ROOT,
            stdout=out,
            stderr=out,
        )
    try:
        for _ in range(100):
            try:
                assert httpx.get(f"http://127.0.0.1:{port}/health", trust_env=False).json()["ready"]
                break
            except httpx.HTTPError:
                time.sleep(0.1)
        listener.accept()[0].close()  # the health question
        headers = {"X-Relay-Ticket": ticket(), "X-Model-Key": KEY}
        with pytest.raises(httpx.ReadTimeout):
            httpx.post(
                f"http://127.0.0.1:{port}/call",
                headers=headers,
                json=BODY,
                timeout=1,
                trust_env=False,
            )
        connection = listener.accept()[0]
        connection.settimeout(5)
        asked = connection.recv(4096)
        # The proxy sees the host and the port, and no path, key or body.
        assert asked.startswith(b"CONNECT llm.example.org:443 HTTP/1.1")
        for secret in (b"/v1", KEY.encode(), b"zebrafinch", b"Bearer"):
            assert secret not in asked
        assert connection.recv(1) == b""  # closed by the relay
    finally:
        process.terminate()
        process.wait(10)
        listener.close()
    text = log.read_text()
    assert "call stopped" in text
    for secret in (KEY, "llm.example.org", "/v1", "zebrafinch", ticket(), "r" * 64):
        assert secret not in text


def test_the_list_of_models_at_the_address_of_the_ticket(setup):
    setup.reply = lambda _: httpx.Response(200, json={"data": [{"id": "org/model-1"}]})
    response = setup.post(path="/models", body=b"", **{"Authorization": "Bearer other"})
    assert response.status_code == 200
    assert response.headers["x-relay"] == "answer"
    assert response.headers["x-relay-status"] == "200"
    assert response.json() == {"data": [{"id": "org/model-1"}]}
    (request,) = setup.seen
    assert request.method == "GET"
    assert str(request.url) == f"{BASE}/models"
    assert request.headers["authorization"] == f"Bearer {KEY}"
    assert request.content == b""


def test_a_list_counts_as_a_call_of_the_ticket(setup):
    tickets = [GOOD] * (relay.CALLS_A_TICKET + 1)
    assert setup.post(tickets, path="/models", body=b"").headers["x-relay"] == "calls"
    assert len(setup.seen) == relay.CALLS_A_TICKET


def test_a_list_needs_a_good_ticket_and_key(setup):
    assert setup.post(ticket(key="x" * 64), path="/models", body=b"").status_code == 401
    assert setup.post(path="/models", body=b"", key="short").status_code == 400
    assert setup.seen == []
