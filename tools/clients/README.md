# Client smoke scenarios

The client compatibility matrix ([docs/guide/client-compatibility.md](../../docs/guide/client-compatibility.md)) is
measured here. Each directory holds one client's scenario and a `run.sh <version>` that installs that version of the
client into a temporary directory and runs it against the server `MS_HOST:MS_PORT` (default `localhost:1080`):

1. reset the server;
2. create an expectation for `GET /smoke/<client>` answering `200` and `world`;
3. send that request with the language's own HTTP client and check the answer;
4. verify the request was received exactly once;
5. clear the expectation and check the request is no longer answered `world` (it is answered `404`, or `502` where
   the server proxies it to its own `Host`);
6. reset.

The Java scenarios (`java/`, one Maven project, variants `client`, `tc1`, `tc2` and `mstc`) start the container
themselves through Testcontainers for the three module variants, from the image `MS_IMAGE`.

`matrix.sh <client> <version>` runs one cell: the scenario against this project's image and against MockServer's own
image (`oracle.env`) as the control, each in a container of its own, and prints
`RESULT <client> <version> ours=<pass|fail> oracle=<pass|fail>`. The workflow `.github/workflows/clients.yml` runs every
cell on GitHub's amd64 runners and `report.py` collects the results into the matrix.

A third argument, `matrix.sh java <version> <reported-version>`, runs this project's image with
`MOCKSERVER_REPORTED_VERSION` set (the control unchanged) and reports the cell as `java-reportedVersion`: the proof that a
suite pinned to an older Java client can swap the image.

Two things the scenarios must not do, and why: send a request to the server without a port in its `Host` header (an
unmatched request is then proxied to that host's port 80, as MockServer does), and close the Java client against a
shared server (`MockServerClient.close()` stops the server).
