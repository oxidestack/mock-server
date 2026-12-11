# OpenSSF Scorecard: what stays below 10, and why

[OpenSSF Scorecard](https://scorecard.dev/viewer/?uri=github.com/oxidestack/mock-server) scores the repository on
every push to `main` (`.github/workflows/scorecard.yml`). This page explains each check that scores below 10 and
what would raise it. Scores are those of the run of 2026-12-11 (Scorecard v5.6.0, aggregate 6.2) unless a row says
otherwise.

## Raised in the repository

| Check | Was | Now | How |
| --- | --- | --- | --- |
| Pinned-Dependencies | 7 | 10 | Every base image, GitHub Action and `npm` install is pinned by digest or lockfile. |
| Vulnerabilities | 0 | 7 | `osv-scanner.toml` files repeat the reasoned advisory ignores of `deny.toml`; the three remaining findings (`css-what`, in the documentation site's lockfile) are fixed by the `overrides` in `site/package.json`, which take effect on the next scan. Expected 10. |
| Token-Permissions | 10 | 10 | Every workflow sets `permissions: {}` at the top and grants what a job needs per job. |

## Below 10

| Check | Score | Why it stays below 10 |
| --- | --- | --- |
| Pinned-Dependencies | 9 | One `npm install` stays unpinned: `tools/clients/node/run.sh` installs the `mockserver-client` release that a cell of the client compatibility matrix names, and that version is the thing under test. A lockfile per cell would pin a transitive tree the cell does not test and would need regenerating with every new client release. Everything else is pinned by digest or lockfile. |
| Binary-Artifacts | 4 | Six binary test fixtures remain: four WebAssembly modules in `tests/files/wasm/` and two jars in `tests/files/classpath/`. Scenarios and recorded runs read their exact bytes, so removing them means generating them before each run from sources kept in the tree. That is a change to the test harness, not a setting. The score is 10 minus the count, so each fixture generated raises it by one. |
| Fuzzing | 0 | No fuzz target exists yet. A `fuzz/` crate (cargo-fuzz targets for the expectation JSON parser, the request matcher and the HTTP/1 head parser) with a scheduled run would give 10. It needs a compiler run to verify, so it is its own piece of work. |
| Branch-Protection | 3 | Scorecard asks for administrator enforcement, required approvals, code-owner review, last-push approval and up-to-date branches. The maintainer lands changes on `main` directly, gated by the pre-push checks, so admin bypass is by design. With one maintainer a required approval would block every outside pull request. These are repository settings, not files. |
| Code-Review | 0 | Counts changesets approved by someone other than the author (0 of 30). It rises only as reviewed pull requests merge. |
| Maintained | 0 | A repository younger than 90 days scores 0 by definition. It clears itself once the repository is 90 days old and stays active. |
| Contributors | 0 | Counts contributing companies or organisations. One maintainer, no outside contributors yet; it grows only with them. |
| CII-Best-Practices | 0 | Needs the project registered at bestpractices.dev: passing gives 5, silver 7, gold 10. Registration is done by the owner. |
| CI-Tests | -1 | Inconclusive, not failing: no merged pull request exists for Scorecard to inspect. |
| Packaging | -1 | Inconclusive, not failing: the release workflow publishes images from a shell script, which Scorecard does not recognise as a publishing workflow. |

Every other check (Dependency-Update-Tool, Security-Policy, Dangerous-Workflow, SAST, License, Signed-Releases) scores 10.
