FROM gcc:14-bookworm@sha256:5e927c284bf55a7dc796262e311a0703344f62f41f5621eb56843111b1d37e15 AS builder
WORKDIR /src
COPY native/engine.cpp .
RUN --network=none g++ -O3 -static -pthread -std=c++17 engine.cpp -o /runner && /runner selftest
FROM scratch AS binary
COPY --from=builder /runner /runner
FROM node:24-bookworm@sha256:94e2ee3f505eff24c7ce2b866a6df9285f9652c42c9beefd1070ec3effc13e1f AS dependencies
WORKDIR /service
COPY recorder/package*.json ./
RUN npm ci --omit=dev --ignore-scripts
COPY src/recorder.mjs ./
RUN printf '#!/bin/sh\nexec /usr/local/bin/node "$(dirname "$0")/recorder.mjs" "$@"\n' > launch && chmod 755 launch
FROM scratch AS recorder
COPY --from=dependencies /service /service
ENTRYPOINT ["/service/launch"]
