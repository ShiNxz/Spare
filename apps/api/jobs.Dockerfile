# syntax=docker/dockerfile:1
#
# The jobs process: reading banks, supermarket prices, the daily round, the money manager's review and notifications.
# Bun runs jobs.ts; each bank is read by a Node process of its own (packages/banks/worker.mjs) that drives Chromium,
# so this image carries both. Built from the repo root (context `.`, file apps/api/jobs.Dockerfile). Same env as the
# api. It listens on nothing.
#
# Chromium runs with --no-sandbox: a container without extra privileges has no user namespaces for its sandbox. It
# opens only the banks' own sites, as a user with no rights, in a process that is given none of our secrets.

# ---------------------------------------------------------------------------
# Only the files `bun install` reads, so the install layer stays cached across ordinary code changes. Every workspace
# manifest is needed: --frozen-lockfile compares the lockfile with all of them. bunfig.toml keeps the isolated linker.
FROM oven/bun:1.4.4-slim AS manifests
WORKDIR /src
COPY . .
RUN mkdir -p /out \
	&& cp package.json bun.lock bunfig.toml /out/ \
	&& find apps packages tools -maxdepth 2 -name package.json -exec cp --parents {} /out/ \;

# ---------------------------------------------------------------------------
# The full install (dev dependencies too: tsc needs them).
FROM oven/bun:1.4.4-slim AS deps
WORKDIR /app
COPY --from=manifests /out/ ./
RUN --mount=type=cache,target=/root/.bun/install/cache,sharing=locked bun install --frozen-lockfile

# ---------------------------------------------------------------------------
# Bun runs TypeScript without checking it, so a type error fails the image here. The runtime stage copies the marker
# file, which is what makes BuildKit run this stage at all.
FROM deps AS typecheck
COPY . .
RUN bunx --no-install tsc -b apps/api && touch /typecheck.ok

# ---------------------------------------------------------------------------
# Production dependencies of the api and the workspace packages it uses.
FROM oven/bun:1.4.4-slim AS prod-deps
WORKDIR /app
COPY --from=manifests /out/ ./
# No Chromium from puppeteer: Debian's is installed below.
ENV PUPPETEER_SKIP_DOWNLOAD=1
RUN --mount=type=cache,target=/root/.bun/install/cache,sharing=locked \
	bun install --frozen-lockfile --production --filter api

# ---------------------------------------------------------------------------
FROM node:26.12.1-trixie-slim AS runtime
# tini reaps what Chromium leaves behind.
RUN apt-get update \
	&& apt-get install -y --no-install-recommends chromium fonts-noto-core tini ca-certificates \
	&& rm -rf /var/lib/apt/lists/*
COPY --from=oven/bun:1.4.4-slim /usr/local/bin/bun /usr/local/bin/bun
WORKDIR /app
COPY --from=prod-deps /app ./
COPY tsconfig.base.json tsconfig.json ./
COPY packages ./packages
COPY apps/api ./apps/api
COPY --from=typecheck /typecheck.ok /typecheck.ok
ENV NODE_ENV=production \
	CHROMIUM_PATH=/usr/bin/chromium
USER node
STOPSIGNAL SIGTERM
ENTRYPOINT ["tini", "--"]
CMD ["bun", "apps/api/jobs.ts"]
