# syntax=docker/dockerfile:1

FROM --platform=$BUILDPLATFORM node:22-alpine AS builder
WORKDIR /app

COPY package.json ./
RUN npm install --no-audit --no-fund

COPY . .
ENV SKIP_TAURI_ICONS=true
RUN npm run build

FROM node:22-alpine AS runner
WORKDIR /app

ARG APP_VERSION=1.0.0
ARG APP_COMMIT=
ARG APP_BUILD_TIME=
ARG GITHUB_REPO=svatowl-tech/Local-VTT

ENV NODE_ENV=production \
    PORT=3000 \
    DATA_DIR=/app/data \
    APP_VERSION=${APP_VERSION} \
    APP_COMMIT=${APP_COMMIT} \
    APP_BUILD_TIME=${APP_BUILD_TIME} \
    GITHUB_REPO=${GITHUB_REPO}

COPY package.json ./
RUN npm install --omit=dev --no-audit --no-fund && npm cache clean --force

COPY --from=builder /app/dist ./dist

RUN mkdir -p /app/data && chown -R 1000:1000 /app

USER 1000:1000

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD wget -qO- http://127.0.0.1:${PORT}/api/health >/dev/null 2>&1 || exit 1

CMD ["node", "dist/server.cjs"]
