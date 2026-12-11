# Roadmap

Where mock-server is and where it is going. mock-server is a Rust reimplementation of
[MockServer](https://www.mock-server.com) that behaves the same on the wire, so that a client, a test suite or a
deployment that works with the MockServer image moves to it without a change. The stages below run in order; a
finished stage carries the month it was finished.

To suggest something for the roadmap, start a discussion in
[Ideas](https://github.com/oxidestack/mock-server/discussions/categories/ideas). [GOVERNANCE.md](GOVERNANCE.md) says
how a larger change is decided.

## Done

### The reference, recorded — 2026

MockServer 9.2.0's own image as the reference: the project's behaviour is recorded from it as scenarios that every
build replays, and MockServer's own test suites run against the server.

### The server — 2026

The control plane and data plane of MockServer: expectations, matching, verification, forwarding, proxying, response
templates, callbacks, OpenAPI matching, HTTP/1.1, HTTP/2, HTTP/3, TLS, gRPC, DNS, AsyncAPI brokers, chaos, SCIM and
SAML mocks, imports from HAR, Postman, WireMock, Mountebank and Mockoon, and the dashboard.

### The image and the Java launcher — 2026

A container image built `FROM scratch`, and a launcher that starts the binary behind `ClientAndServer` and the JUnit
and Spring integrations, as a drop-in for `mockserver-netty`.

### Publication — November 2026

- The repository public on GitHub under Apache-2.0, with the documentation under CC-BY-4.0 and a documentation site
  in English, Russian, Chinese and Spanish: install, configure, operate, troubleshoot and upgrade, a comparison with
  MockServer, and the Benchmarks page generated from the committed results of `bench/run.sh`.
- GitHub Actions on every push and pull request: every quality gate, every test, the image built and tested natively
  on amd64 and arm64 (the README's quick start included), and a gate on the CPU work and allocations of a request.
- Repository security: code scanning, OpenSSF Scorecard, dependency review, actions and base images pinned by digest,
  branch protection that requires every check, and a sign-off (DCO) check on every pull request.
- The release candidates `v9.2.0-rc.1` and `v9.2.0-rc.2`, matching MockServer 9.2.0: the image on
  `quay.io/oxidestack/mock-server` for both architectures, mirrored to ghcr.io under the same digests and signed the
  same way, and a GitHub release with its notes, SBOMs, signatures and provenance.

### The first stable releases — December 2026

- `v9.2.0` on 2026-12-04, the first stable release: a drop-in for the MockServer 9.2.0 image, with the versioned
  documentation site that starts with it, an upgrade guide and `mock-server migrate` for moving a deployment across.
- `v9.2.1` on 2026-12-10, a patch release for large inputs (big OpenAPI specs, long request logs, many expectations,
  multi-megabyte bodies), with the project's own dashboard: every function of MockServer's, in four languages.
- The project's own Helm chart, published with each release as a signed OCI chart and listed on Artifact Hub.
- A client compatibility matrix of the clients and versions measured against the server, and a comparison with
  MockServer that says where its own image is still the better choice.

## Now

- The remaining differences from MockServer closed, each listed in [`docs/divergences.md`](docs/divergences.md)
  until it is.
- A new full run on the Benchmarks page: it shows the run of 2026-11-29, before 9.2.1's performance work, and has no
  figures for arm64 or start-up time.
- An OpenSSF Best Practices badge at the passing level.

## Next

- The licence exceptions the CNCF needs for the components the allowlist does not name settled
  ([GOVERNANCE.md](GOVERNANCE.md)), then an application to the CNCF Sandbox, with the project's entry in the Cloud
  Native Landscape.
- The Kubernetes admission webhook and the Java launcher's artifacts published on their own.

## Later

- Following MockServer's releases: each new one re-pins the reference and brings the project up to it.
- Callback classes written in Java, run by a JVM the server starts beside it, for deployments that cannot move their
  callbacks to plugins.
- More maintainers, from more than one organisation ([GOVERNANCE.md](GOVERNANCE.md)).
- What adopters ask for: a difference from MockServer is the most useful report there is.
