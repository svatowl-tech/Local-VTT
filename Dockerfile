# syntax=docker/dockerfile:1

FROM --platform=$BUILDPLATFORM node:22-bookworm-slim AS builder
WORKDIR /app

COPY package.json ./
RUN npm install --no-audit --no-fund

COPY . .
ENV SKIP_TAURI_ICONS=true
RUN npm run build

# Install target-architecture production dependencies natively on $BUILDPLATFORM
# (avoids running Node/npm under QEMU arm64 emulation which triggers SIGILL)
FROM --platform=$BUILDPLATFORM node:22-bookworm-slim AS prod-deps
ARG TARGETARCH
WORKDIR /prod

COPY package.json ./
RUN case "${TARGETARCH:-}" in \
      amd64) NPM_CPU="x64" ;; \
      arm64) NPM_CPU="arm64" ;; \
      arm)   NPM_CPU="arm" ;; \
      "")    case "$(uname -m)" in \
               x86_64|amd64) NPM_CPU="x64" ;; \
               aarch64|arm64) NPM_CPU="arm64" ;; \
               *) NPM_CPU="$(uname -m)" ;; \
             esac ;; \
      *)     NPM_CPU="${TARGETARCH}" ;; \
    esac && \
    npm install --omit=dev --ignore-scripts --no-audit --no-fund --os=linux --cpu="${NPM_CPU}" --libc=glibc && \
    npm cache clean --force

FROM node:22-bookworm-slim AS runner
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

COPY --chown=1000:1000 package.json ./
COPY --from=prod-deps --chown=1000:1000 /prod/node_modules ./node_modules
COPY --from=builder --chown=1000:1000 /app/dist ./dist

RUN mkdir -p /app/data && chown 1000:1000 /app/data

USER 1000:1000

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 3000) + '/api/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "dist/server.cjs"]
