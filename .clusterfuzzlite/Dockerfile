FROM oven/bun:1.5.0@sha256:01967713f1169462f5d7a800801b3371a1061262bb44b9425a9049cee5d8eed8 AS bun
FROM gcr.io/oss-fuzz-base/base-builder-javascript:ubuntu-24-04@sha256:73d49fea8523e7caaa61ac8f984a43a82a9bf677ffe991f8a252ec690b106664

COPY --from=bun /usr/local/bin/bun /usr/local/bin/bun

# ClusterFuzzLite's GitHub Actions pass SANITIZER=address, while OSS-Fuzz's
# JavaScript compile entrypoint only accepts SANITIZER=none or coverage.
RUN mv /usr/local/bin/compile /usr/local/bin/compile.orig && \
    printf '#!/bin/bash -eu\nif [ "${SANITIZER:-}" != "coverage" ]; then export SANITIZER=none; fi\nexec /usr/local/bin/compile.orig "$@"\n' > /usr/local/bin/compile && \
    chmod +x /usr/local/bin/compile

COPY . $SRC/db-snapshots
WORKDIR $SRC/db-snapshots
COPY .clusterfuzzlite/build.sh $SRC/build.sh
