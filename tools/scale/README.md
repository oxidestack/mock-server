# Scale harness

`scale.py` runs control-plane operations at the size of a real project against our image and the Java oracle,
under the same conditions, and prints time, CPU time, peak memory and agreement side by side.

```sh
make scale                                        # every case against the 9.2.0 release image
make scale CASES=openapi-stripe,har-              # named cases; a name ending in `-` is a prefix
make scale SCALE_IMAGE=mock-server:latest         # a local `make image` build
make scale SCALE_ARGS='--memory 2g --cpus 2 --timeout 120 --json results.json'
python3 tools/scale/scale.py --list               # the cases
python3 tools/scale/scale.py --fetch              # fetch and check the public inputs only
```

## What a case does

For each server in turn (the oracle first, then ours), a fresh container:

- named `mock-server-scale-<java|rs>-<case>`, arm64, `--memory` (default `4g`, swap off) and `--cpus`
  (default `4`) the same for both, published on a random free local port;
- the oracle is `ORACLE_IMAGE` from `oracle.env` with the `JDK_JAVA_OPTIONS` the Makefile's `oracle` target passes
  (`--java-options` overrides); ours is `--image` (`SCALE_IMAGE`). Those options set a heap ceiling of about 14 GiB,
  above the container's limit, so on the largest inputs the JVM can outgrow the container and die where it would
  have collected garbage; `--java-options image` passes none, and the JVM sizes its heap from the container limit as
  the image does for a user (`-XX:MaxRAMPercentage=45.0`);
- once `PUT /mockserver/status` answers, the case's steps run in order. Setup steps (seeding the request log) are
  not measured. The measured steps share one deadline, `--timeout` (default 300 s); a step that does not answer in
  time is reported `TIMEOUT` and the case's later steps `SKIP`;
- the container is removed afterwards, also on failure, timeout, Ctrl-C or SIGTERM.

Reported per measured step:

| Column | Source |
|---|---|
| status, time | the HTTP answer and its wall time, measured by the client |
| cpu | the container's CPU time during the step: `cpu_stats.cpu_usage.total_usage` from the Docker Engine API (`GET /containers/<name>/stats?one-shot=true` on the Docker socket), read before and after the step. The API reads the container's cgroup from the VM side, so it works for the oracle and for our `FROM scratch` image alike, where `docker exec cat /sys/fs/cgroup/cpu.stat` cannot run. |
| peak | the case's peak working set over all its steps: the same API's memory usage minus `inactive_file` (what `docker stats` shows), sampled every 100 ms |
| agree | both statuses equal, and the bodies equal after masking: keys `id`, `epochTime`, `timestamp` and the like dropped, UUIDs and ISO timestamps masked, arrays compared as multisets. When they differ the cell says how many array elements match (`812/1288 same`), or the two sizes. A disagreement on a case where the oracle dropped log events adds `java dropped log events (ring full)` (or `in-flight bytes`): see below. |
| responsive | whether `PUT /mockserver/status` answers 200 within 2 s after the last step; `dead (OOM)` when the container was killed |

On GitHub Actions, `.github/workflows/scale.yml` runs the cases on arm64 runners (a manual run: `gh workflow run
scale.yml --ref main -f cases='expectations- log-'`): it builds the image from the ref once, then runs each
space-separated group of cases on its own runner, the table as the job's summary, the table and `results.json` as
its artifact.

The Docker host must be a local unix socket (a local Docker VM, Docker Desktop, OrbStack). The data-plane and
dashboard cases need `h2load` on PATH.

## Inputs

Public documents are fetched at pinned URLs into the inputs cache (`--dir`, `SCALE_DIR`; default
`.heavy/mock-server-scale/inputs` under the home directory) and checked against their sha256. They are never
committed. Synthetic inputs are generated in memory, deterministically.

| Input | Source, pinned | Licence |
|---|---|---|
| GitHub REST OpenAPI 3.0, 1288 operations, 14.5 MB | `github/rest-api-description` at `1a0299db`, `descriptions/api.github.com/api.github.com.json` | MIT |
| Stripe OpenAPI 3.0, 612 operations, 8.3 MB | `stripe/openapi` at `7108a1c8`, `openapi/spec3.json` | MIT |
| Kubernetes Swagger 2.0, 944 operations, 3.3 MB | `kubernetes/kubernetes` at `v1.31.0`, `api/openapi-spec/swagger.json` | Apache-2.0 |
| Kubernetes core/v1 OpenAPI 3.0, 245 operations, 1.8 MB | `kubernetes/kubernetes` at `v1.31.0`, `api/openapi-spec/v3/api__v1_openapi.json` | Apache-2.0 |
| GitHub GraphQL schema, SDL 1.5 MB and introspection JSON 5.8 MB | `octokit/graphql-schema` at `35101cbb`, `schema.graphql`, `schema.json` | MIT |
| AsyncAPI 2.6 Slack RTM example (YAML) | `asyncapi/spec` at `v2.6.0`, `examples/slack-rtm.yml` | Apache-2.0 |
| OpenAPI with 10 to 2000 operations, AsyncAPI with 500 channels, a gRPC descriptor set (100 services x 10 methods), HAR (5000 entries), Postman 2.1 (2000 requests), Pact v3, WireMock, Mountebank, Mockoon (2000 each), recording NDJSON (5000 lines), WSDL 1.1 (500 operations) | generated by `scale.py` | this repository's |

No public large Postman collection, HAR, WSDL or descriptor set with a clear licence was found to pin, so those
are synthetic; the generators aim at the density of a real service (about 1 KB of OpenAPI per operation, headers,
query strings and JSON bodies in every request).

## Cases

`--list` prints them. They cover every import the control plane has: `PUT /mockserver/openapi` (JSON and YAML
content types), expectations with `specUrlOrPayload` (one per operation, and one matching a whole spec followed by
a matching and a missing request), `PUT /mockserver/loadScenario/generateFromOpenAPI` and
`.../generateFromRecording`, `PUT /mockserver/asyncapi` and `/asyncapi/http`, `PUT /mockserver/grpc/descriptors`,
`PUT /mockserver/import` for every format (har, postman, pact, wiremock, mountebank, mockoon, recording, then
`recordings/promote`), `PUT /mockserver/pact/import`, `PUT /mockserver/wsdl` and `PUT /mockserver/graphql`. Most
cases end with `PUT /mockserver/retrieve?type=active_expectations`, so the expectations the import made are both
compared and timed.

Beyond the imports, cases drive the data plane and the control-plane paths whose cost grows with the server's state:
load runs with [h2load](https://nghttp2.org/documentation/h2load-howto.html) (`nghttp2-client`; the `dp-*` cases,
cleartext HTTP/1.1, and HTTP/1.1 or HTTP/2 over TLS) through forwarding, recording, response templates (Velocity and
Mustache: the oracle image has no JavaScript engine), chaos, rate limits, the CRUD store, the OIDC provider and load
injection (enabled with `MOCKSERVER_LOAD_GENERATION_ENABLED`); persistence and an initialization file (`startup` is
the time from `docker run` to the first answered status); MCP, metrics, Pact export, lint, `debugMismatch`,
`explainUnmatched`, `trafficValidate` and `contractTest` over thousands of expectations or exchanges; and the
dashboard's push channel (`dash-*`): the first frame after the UI's `{}` filter, the server's CPU with one or five
dashboards open and idle for 10 s, and a 20000-request load run with none, one or five open. A load step's answer is
the count of answers per status class, so the two servers are compared on it; its `info` column carries the rate and,
for dashboard sessions, the frames pushed per dashboard per second and the largest frame.

The state the control plane accumulates, at size:

- **Expectations by the ten thousand** (`expectations-`): 20000 and 50000 created in one `PUT`, 10000 in one
  `PUT` each, 20000 in 200 `PUT`s of 100; then 1000 requests matched with all of them active (500 to the ones
  created last, which every other is tried before, 300 spread, 200 that match none), retrieve, a thousand updated
  by id, clear by two filters, reset. Variants run under the default `maxExpectations` (eviction) and with
  priorities, `remainingTimes` and `timeToLive`.
- **A long request log** (`log-`): 30000 and 100000 requests recorded (half matched, half `POST`s with a 1 KB body
  matched by none), the last past the default `maxLogEntries`, and 60000 under `maxLogEntries` 20000; then retrieve
  in every type and format, retrieve by filter, `verify` (a hit, a count, a miss), `verifySequence` (first, last,
  out of order), clear by filter, reset.
  The oracle records log events through a ring of 16384 slots drained by one logging thread. When requests arrive
  faster than that thread records them (a fast runner, thousands of requests a second) the ring fills and the oracle
  drops events, newest requests included, and warns once (`Log event ring buffer full`). Its retrieve then returns
  a window that reaches further back, and `verify` of the last requests answers 406. Which events go depends on
  thread timing, so no server can answer the same; ours records every event. The harness reads the oracle's output
  for that warning and names the loss on each disagreeing row of the case.
- **Multi-megabyte bodies** (`body-`, `template-`, `openapi-validate-`): a 4 MB JSON and a 5.5 MB XML document of
  20000 records against the JSON (partial and strict), JSON Schema, JSONPath, string, XPath, XML and XML Schema
  matchers, a request each that matches and one that differs only in its last record; Velocity and Mustache
  templates over such a request; an OpenAPI operation matcher and `openAPIResponseValidation` with a 1 MB spec.

A step that is a sequence of calls (`many` in `scale.py`) is timed as a whole; its status counts the answers by
status (`201x10000`) and the comparison takes every answer.

`--openapi-file <path>` adds the case `openapi-file`: the file, a `PUT /mockserver/openapi` body, imported as the
dashboard's Import does. It measures a spec that cannot be committed; nothing of it is written to the repository.

Adding a case: a list of `Step`s registered with `case(...)` in `scale.py`; a step's body is a callable, built once
per case and shared by the two servers. A step with `run` is a callable instead of one request: `setup(...)` runs it
unmeasured, a measured one returns the answer (`h2load`, `dash_session`, `timed_calls`, `mcp_calls`). `case(...)`
takes `env`, `mounts` (files in a fresh writable directory per server) and `startup`.

## The gate

`--gate` turns a run into a check: it runs the cases `gate.json` lists (or those named) and exits 1 when a case
fails. `.github/workflows/scale.yml` runs it every night and on demand (`gh workflow run scale.yml --ref <branch-or-tag> -f
gate=true`), the cases dealt into the policy's groups, one runner each, against the oracle image `oracle.env` pins.
`--gate-groups` prints the groups.

A row fails when, against the oracle's, in the same container limits:

| check | fails when |
|---|---|
| `time` | a step takes more than `time_ratio` times Java's (default 1.5x) and more than `time_gap_s` (0.2 s) longer |
| `peak` | the case's peak memory is more than `peak_ratio` times Java's (1.25x) and more than `peak_gap_mb` (48 MiB) larger |
| `agree` | the answers differ (the comparison above) |
| `status` | one of our steps does not answer (`FAIL`, `TIMEOUT`, `ERROR`), or a side did not run |
| `responsive` | our server does not answer `PUT /status` after the last step |

The margins are ratios, so a runner's speed cancels, with a gap floor under each so a step of milliseconds is not
judged by its ratio; the oracle's own times vary about 2x between runs, so a case that fails is run again, up to
`retries` (2) more times, and fails the gate only when every attempt fails. The cases are the ones that found
something in the 1127 sweep (each entry's `why` names its ticket) and one for each area. `exceptions` lists the
known-divergent rows by case, step and check, each with its reason; a row the exception allows is printed as
`allowed` in the run's table. A case's own entry may override a margin. `python3 -m unittest discover -s tools/scale`
tests the evaluation and the retries on hand-made results.
