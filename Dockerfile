# Drop-in for mockserver/mockserver: same port, env vars, CLI arguments and /config layout.
# The dashboard (dashboard-ui/): `npm ci` from its lockfile, then its build, which also writes the third-party
# notices from the bundle's module graph. The stage leaves the bundle in /out/dashboard and the notices in
# /out/DASHBOARD-THIRD-PARTY-NOTICES.txt.
FROM node:22.23.1-bookworm-slim@sha256:6c74791e557ce11fc957704f6d4fe134a7bc8d6f5ca4403205b2966bd488f6b3 AS ui
WORKDIR /ui
COPY dashboard-ui/package.json dashboard-ui/package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci --no-audit --no-fund
COPY dashboard-ui ./
RUN npm run build \
    && mkdir -p /out && cp -R dist /out/dashboard && rm -rf /out/dashboard/.vite \
    && cp THIRD-PARTY-NOTICES.txt /out/DASHBOARD-THIRD-PARTY-NOTICES.txt

FROM rust:1-alpine@sha256:8d4d01b8a90fa378730b35ca7a07c6dae02c95a3b4ca5e4905807206f26ae997 AS build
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

# The resources of MockServer's own jar that a user can name in a class-path lookup (its JSON schemas, CA files, JWK set
# and OpenAPI model), as a jar: a lookup, and an error naming the jar, then answer as on MockServer's image.
FROM build AS resources
RUN apk add --no-cache zip
COPY image/mockserver-jar /jar
COPY spec/mockserver/schema /jar/org/mockserver/model/schema
COPY src/tls/CertificateAuthorityCertificate.pem src/tls/PKCS8CertificateAuthorityPrivateKey.pem /jar/org/mockserver/socket/
# fixed times, so that the jar is the same bytes in every build
RUN cd /jar && find . -exec touch -d '2000-01-01 00:00:00' {} + && find org -type f | sort | TZ=UTC zip -q -X /mockserver.jar -@

FROM scratch AS standard
COPY --from=build /mock-server /mock-server
COPY --from=build --chown=65532:65532 /tmp /config
# MockServer's image runs in /home/nonroot, its user's writable home, where `--proxy-setup` and
# `GET /mockserver/proxyConfiguration` write mockserver-ca.pem and a dynamic CA its key pair
# (`directoryToSaveDynamicSSLCertificate` defaults to the working directory).
COPY --from=build --chown=65532:65532 /tmp /home/nonroot
WORKDIR /home/nonroot
# MockServer's image has a `/tmp` (the JVM's `java.io.tmpdir`, where its file tools and scenarios write) and its user's
# password entry (the JVM's `user.name` and `user.home`, which the templates' `systemValue` reads); a scratch image has
# neither without these lines.
COPY --from=build --chown=65532:65532 /tmp /tmp
COPY image/etc/passwd image/etc/group /etc/
COPY LICENSE NOTICE /licenses/
COPY --from=ui /out/DASHBOARD-THIRD-PARTY-NOTICES.txt /licenses/
USER 65532:65532
ENV SERVER_PORT=1080
# The class path as the oracle image's `-cp`: its own jar, then the jars mounted in /libs and /extensions.
COPY --from=resources /mockserver.jar /mockserver.jar
ENV MOCK_SERVER_CLASS_PATH=/mockserver.jar:/libs/*:/extensions/*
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
