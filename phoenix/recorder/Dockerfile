FROM node:24-bookworm@sha256:94e2ee3f505eff24c7ce2b866a6df9285f9652c42c9beefd1070ec3effc13e1f AS dependencies
WORKDIR /service
COPY package*.json ./
RUN npm ci --omit=dev --ignore-scripts
COPY recorder.mjs ./
RUN printf '#!/bin/sh\nexec /usr/local/bin/node "$(dirname "$0")/recorder.mjs" "$@"\n' > launch && chmod 755 launch
FROM scratch AS recorder
COPY --from=dependencies /service /service
ENTRYPOINT ["/service/launch"]
