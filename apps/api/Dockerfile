# syntax=docker/dockerfile:1
#
# apps/api: the Elysia API on Bun, run from TypeScript source. The jobs process has an
# image of its own (jobs.Dockerfile): it needs Node and Chromium.
#
# Seylo builds it from the repo root (context `.`, file apps/api/Dockerfile). Runtime env comes from the service's
# env in Seylo, never from the image.
#
# With NODE_ENV=production the api applies pending migrations (packages/db/drizzle) before it listens, under an
# advisory lock (app.ts, packages/db/src/migrate.ts). A failed migration exits without listening, so a rolling
# deploy keeps the old container serving.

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
RUN --mount=type=cache,target=/root/.bun/install/cache,sharing=locked \
	bun install --frozen-lockfile --production --filter api

# ---------------------------------------------------------------------------
FROM oven/bun:1.4.4-slim AS runtime
WORKDIR /app
# node_modules at the root and inside each workspace (the isolated linker's per-package links), then the sources over
# them. All of packages/: the filtered install decides what resolves. packages/db/drizzle comes with it for the boot
# migration. The tsconfigs stay: Bun reads them when it transpiles.
COPY --from=prod-deps /app ./
COPY tsconfig.base.json tsconfig.json ./
COPY packages ./packages
COPY apps/api ./apps/api
COPY --from=typecheck /typecheck.ok /typecheck.ok
ENV NODE_ENV=production \
	API_PORT=4601
USER bun
EXPOSE 4601
STOPSIGNAL SIGTERM
# Bun is the main process, so SIGTERM reaches app.ts. Never `bun run start`: the shell in between eats it.
CMD ["bun", "apps/api/app.ts"]
