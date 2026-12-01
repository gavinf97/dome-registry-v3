"""Runs inside the copilot and relay containers. Prints one line for each attempt: NAME RESULT."""

import http.client
import json
import os
import socket
import ssl
import sys

PROXY = (os.environ.get("PROBE_PROXY", "egress"), 3128)


def direct(host: str, port: str) -> str:
    try:
        with socket.create_connection((host, int(port)), timeout=4):
            return "open"
    except OSError as error:
        return f"closed {type(error).__name__}"


def ask_proxy(line: str) -> tuple[socket.socket, str]:
    s = socket.create_connection(PROXY, timeout=12)
    s.sendall(line.encode())
    status = s.recv(4096).split(b"\r\n")[0].decode("latin-1")
    return s, status.split(" ")[1] if " " in status else "none"


def connect(target: str) -> str:
    s, status = ask_proxy(f"CONNECT {target} HTTP/1.1\r\nHost: {target}\r\n\r\n")
    s.close()
    return status


def method(verb: str, url: str) -> str:
    host = url.split("/")[2]
    s, status = ask_proxy(f"{verb} {url} HTTP/1.1\r\nHost: {host}\r\nConnection: close\r\n\r\n")
    s.close()
    return status


def tunnel(target: str, name: str) -> str:
    """A TLS request through the tunnel, to show that data passes."""
    s, status = ask_proxy(f"CONNECT {target} HTTP/1.1\r\nHost: {target}\r\n\r\n")
    if status != "200":
        return status
    with ssl.create_default_context().wrap_socket(s, server_hostname=name) as t:
        t.sendall(f"HEAD /simple/pip/ HTTP/1.1\r\nHost: {name}\r\nConnection: close\r\n\r\n".encode())
        return "tunnel " + t.recv(200).split(b" ")[1].decode()


def again(target: str, name: str) -> str:
    """Two requests for a name that has another address when it is asked for again."""
    return f"{tunnel(target, name)} {tunnel(target, name)}"


def relay(ticket: str) -> str:
    """One call through the relay: its status, its word and the status of the provider."""
    body = json.dumps({"model": "m", "messages": []})
    headers = {"X-Relay-Ticket": ticket, "X-Model-Key": "test-key-0000", "Connection": "close"}
    c = http.client.HTTPConnection("model-relay", 8001, timeout=60)
    c.request("POST", "/call", body, headers)
    r = c.getresponse()
    r.read()
    return f"{r.status} {r.headers.get('X-Relay')} {r.headers.get('X-Relay-Status')}"


def ready() -> str:
    c = http.client.HTTPConnection("model-relay", 8001, timeout=10)
    c.request("GET", "/health")
    return json.dumps(json.loads(c.getresponse().read()).get("ready"))


print(globals()[sys.argv[1]](*sys.argv[2:]))
