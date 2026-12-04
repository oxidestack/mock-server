# Drop-in for mockserver/mockserver: same port, env vars, CLI arguments and /config layout.
# The dashboard: MockServer's (`mockserver`, the default) or our own (`ours`, dashboard-ui/), as
# scripts/build-dashboard.sh chooses with the same variable. Each `ui-*` stage leaves the bundle in /out/dashboard and
# its third-party notices in /out/DASHBOARD-THIRD-PARTY-NOTICES.txt; only the chosen one is built.
ARG MOCK_SERVER_DASHBOARD_UI=mockserver

# MockServer's dashboard UI, built as upstream's `build-ui` Maven profile does (same node version); build.rs embeds it.
# The node version is mockserver-ui/.nvmrc's, pinned by digest and moved by hand with the submodule (Renovate leaves
# node alone). The working directory keeps upstream's sibling layout: build-constants.ts
# reads ../mockserver-client-rust/Cargo.toml (scripts/build-dashboard.sh's `siblings`).
FROM node:22.23.1-bookworm-slim@sha256:6c74791e557ce11fc957704f6d4fe134a7bc8d6f5ca4403205b2966bd488f6b3 AS ui-mockserver
WORKDIR /ui/mockserver-ui
COPY upstream/mockserver/mockserver-client-rust/Cargo.toml /ui/mockserver-client-rust/Cargo.toml
COPY upstream/mockserver/mockserver-ui/package.json upstream/mockserver/mockserver-ui/package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci --no-audit --no-fund
COPY upstream/mockserver/mockserver-ui ./
RUN npm run build
COPY DASHBOARD-THIRD-PARTY-NOTICES.txt /out/
RUN cp -R build /out/dashboard

# Our own dashboard, on the same node image: `npm ci` from its lockfile, no submodule. Its build writes the notices
# from the bundle's module graph.
FROM node:22.23.1-bookworm-slim@sha256:6c74791e557ce11fc957704f6d4fe134a7bc8d6f5ca4403205b2966bd488f6b3 AS ui-ours
WORKDIR /ui
COPY dashboard-ui/package.json dashboard-ui/package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci --no-audit --no-fund
COPY dashboard-ui ./
RUN npm run build \
    && mkdir -p /out && cp -R dist /out/dashboard && rm -rf /out/dashboard/.vite \
    && cp THIRD-PARTY-NOTICES.txt /out/DASHBOARD-THIRD-PARTY-NOTICES.txt

FROM ui-${MOCK_SERVER_DASHBOARD_UI} AS ui

FROM rust:1-alpine@sha256:18f976945a72e7862f00f6aa3b3c96e4abb0db4316dbb098498b0eb1b936c915 AS build
RUN apk add --no-cache musl-dev
# cargo-auditable embeds the binary's crate list in it, which is how an SBOM of the image (syft) sees the crates in a
# static binary; the release ships one per architecture.
RUN --mount=type=cache,target=/usr/local/cargo/registry \
    cargo install cargo-auditable --version 0.7.7 --locked
WORKDIR /src
COPY Cargo.toml Cargo.lock ./
COPY src ./src
COPY plugins ./plugins
# a workspace member (the admission webhook's crate): cargo reads every member's manifest, builds only the server here
COPY k8s-webhook ./k8s-webhook
COPY spec/mockserver/schema ./spec/mockserver/schema
COPY spec/mockserver/mockserver-openapi.yaml ./spec/mockserver/mockserver-openapi.yaml
COPY build.rs ./
COPY third_party ./third_party
# our Grafana dashboards, embedded for `migrate --replace-dashboards`
COPY grafana ./grafana
COPY --from=ui /out/dashboard /dashboard
ENV MOCK_SERVER_DASHBOARD_DIR=/dashboard
# The commit `mock_server_native_build_info{git_hash}` reports (`make image` passes it; `unknown` without it). build.rs reads
# it from the environment, which a build argument is in for the RUN steps after it.
ARG MOCK_SERVER_GIT_HASH=
# Cargo features, empty for every published image; bench/run.sh's allocation count builds with `alloc-count`.
ARG CARGO_FEATURES=
RUN --mount=type=cache,target=/usr/local/cargo/registry \
    --mount=type=cache,target=/src/target \
    cargo auditable build --profile image --locked ${CARGO_FEATURES:+--features "$CARGO_FEATURES"} \
    && cp target/image/mock-server /mock-server

FROM scratch AS standard
COPY --from=build /mock-server /mock-server
COPY --from=build --chown=65532:65532 /tmp /config
# MockServer's image runs in /home/nonroot, its user's writable home, where `--proxy-setup` and
# `GET /mockserver/proxyConfiguration` write mockserver-ca.pem and a dynamic CA its key pair
# (`directoryToSaveDynamicSSLCertificate` defaults to the working directory).
COPY --from=build --chown=65532:65532 /tmp /home/nonroot
WORKDIR /home/nonroot
COPY LICENSE NOTICE /licenses/
COPY --from=ui /out/DASHBOARD-THIRD-PARTY-NOTICES.txt /licenses/
USER 65532:65532
ENV SERVER_PORT=1080
# Callback plugins mount here, where MockServer's image takes callback jars (`/libs`) and extension jars
# (`/extensions`); the static binary loads WASM ones and names a jar on stderr.
ENV MOCKSERVER_CALLBACK_PLUGINS=/libs:/extensions
# What upstream's image sets (`docker/local/Dockerfile`), so `/mockserver/config` reports it from the environment.
ENV MOCKSERVER_DASHBOARD_ANALYTICS_DISTRIBUTION=docker-standard
EXPOSE 1080
HEALTHCHECK --interval=5s --timeout=3s CMD ["/mock-server", "healthcheck"]
ENTRYPOINT ["/mock-server", "-Dmockserver.propertyFile=/config/mockserver.properties"]
CMD []

# The `clustered-<version>` tags: clustering is in every image , so this differs from the
# standard image only in the distribution upstream's `docker/clustered/Dockerfile` sets. `make image` builds it.
FROM standard AS clustered
ENV MOCKSERVER_DASHBOARD_ANALYTICS_DISTRIBUTION=docker-clustered

# The default target.
FROM standard
