# syntax=docker/dockerfile:1
# The public demonstration for a free Render web service: the app and its road-routing engine in one container (512 MB of memory).
# FILES_URL is a public folder holding the parts written by scripts/demo/split-file.mjs and the map archive (docs/DEPLOYMENT.md).
FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build && npm prune --omit=dev

# Only the routing program and the libraries it needs, not its 900 MB of build tools.
FROM ghcr.io/valhalla/valhalla:latest AS streets
RUN mkdir -p /out/lib && cp "$(command -v valhalla_service)" /out/ \
 && ldd /out/valhalla_service | awk '$3 ~ "^/" { print $3 }' | xargs -I{} cp -L {} /out/lib/

FROM ubuntu:24.04 AS files
ARG FILES_URL
ARG BASEMAP_SHA256
ARG STREETS_SHA256
RUN apt-get update -qq && apt-get install -y -qq curl ca-certificates >/dev/null
RUN mkdir -p /files/basemap /files/streets && cd /tmp \
 && curl -fsS -o map.tgz "$FILES_URL/resqnet-basemap-1.2.0.tar.gz" \
 && echo "$BASEMAP_SHA256  map.tgz" | sha256sum -c - && tar -xzf map.tgz --no-same-owner -C /files/basemap && rm map.tgz \
 && for i in 0 1 2 3 4 5 6; do curl -fsS --retry 3 "$FILES_URL/valhalla-tiles.tar.gz.$i" >> streets.gz; done \
 && echo "$STREETS_SHA256  streets.gz" | sha256sum -c - && gunzip -c streets.gz > /files/streets/tiles.tar && rm streets.gz

FROM ubuntu:24.04
ENV NODE_ENV=production BASEMAP_DIR=/app/basemap SCIENCE_DIR=/app/basemap/science LD_LIBRARY_PATH=/opt/valhalla/lib NODE_EXTRA_CA_CERTS=/app/supabase-ca.crt
WORKDIR /app
COPY --from=build /usr/local/bin/node /usr/local/bin/node
COPY --from=streets /out /opt/valhalla
COPY --from=files /files/streets /streets
COPY --from=files /files/basemap ./basemap
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY LICENSE NOTICE package.json ./
COPY infra/render/supabase-ca.crt /app/supabase-ca.crt
COPY infra/render/valhalla.json /streets/valhalla.json
COPY infra/render/start.sh /start.sh
RUN mkdir -p /app/open-cache && chown nobody /app/open-cache
USER nobody
EXPOSE 10000
CMD ["sh", "/start.sh"]
