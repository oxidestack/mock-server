"""The smoke scenario through mockserver-client (PyPI): reset, create an expectation, send a matching request,
verify it, clear it, reset. Any mismatch raises and the process exits 1."""
import os
import urllib.error
import urllib.request

from mockserver import HttpRequest, HttpResponse, MockServerClient, VerificationTimes

host = os.environ.get("MS_HOST", "localhost")
port = int(os.environ.get("MS_PORT", "1080"))


def get(path):
    try:
        with urllib.request.urlopen(f"http://{host}:{port}{path}", timeout=10) as r:
            return r.status, r.read().decode()
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode()


client = MockServerClient(host, port)
client.reset()
client.when(HttpRequest.request("/smoke/python").with_method("GET")).respond(
    HttpResponse.response("world", status_code=200)
)
assert get("/smoke/python") == (200, "world"), "matching request"
client.verify(HttpRequest.request("/smoke/python"), VerificationTimes.exactly(1))
client.clear(HttpRequest.request("/smoke/python"))
assert get("/smoke/python") != (200, "world"), "cleared expectation"
client.reset()
client.close()
print("python client: ok")
