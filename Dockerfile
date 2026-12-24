# syntax=docker/dockerfile:1
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM node:22-alpine AS run
ENV NODE_ENV=production
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY --from=build /app/dist ./dist
COPY LICENSE NOTICE ./
# Optional map layers: an archive you host yourself (docs/DEPLOYMENT.md). The build stops if its checksum differs.
ARG BASEMAP_URL=""
ARG BASEMAP_SHA256=""
RUN mkdir basemap && if [ -n "$BASEMAP_URL" ]; then wget -qO /tmp/map.tgz "$BASEMAP_URL" && echo "$BASEMAP_SHA256  /tmp/map.tgz" | sha256sum -c - && tar -xzf /tmp/map.tgz -C basemap && rm /tmp/map.tgz; fi
ENV BASEMAP_DIR=/app/basemap
USER node
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=3s --retries=3 CMD wget -qO- "http://127.0.0.1:${PORT:-3000}/api/health" || exit 1
CMD ["node", "dist/server.cjs"]
