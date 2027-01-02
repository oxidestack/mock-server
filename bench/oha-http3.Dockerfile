# oha with HTTP/3, for bench/run.sh's HTTP=3: upstream's image and release binaries are built without it (the
# `http3` feature, "experimental"), so `oha --http-version 3` there only says so. The same oha version as run.sh's
# pinned image, its dependencies as its own Cargo.lock has them, on a toolchain image pinned by digest.
FROM rust:1.98.0-bookworm@sha256:82150a52ec202c1b14d7817e14516c392bb7f5cfebd88f1ed531cb37ebd39922
RUN cargo install oha --version 1.17.0 --locked --features http3
USER 65535
ENTRYPOINT ["/usr/local/cargo/bin/oha"]
