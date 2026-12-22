# syntax=docker/dockerfile:1
#
# apps/web: the pages, built with Bun on Node and served by Next's standalone
# server.
#
# Seylo builds it from the repo root (context `.`, file apps/web/Dockerfile).
#
# Runtime env: API_INTERNAL_URL, where proxy.ts and the server components reach the api on the project network
# (http://api:4601). The web has no NEXT_PUBLIC_* values: the browser calls the api on this same origin.

# ---------------------------------------------------------------------------
# Same as apps/api/Dockerfile, so both builds share the install layers.
FROM oven/bun:1.4.4-slim AS manifests
WORKDIR /src
COPY . .
RUN mkdir -p /out \
	&& cp package.json bun.lock bunfig.toml /out/ \
	&& find apps packages tools -maxdepth 2 -name package.json -exec cp --parents {} /out/ \;

# ---------------------------------------------------------------------------
FROM oven/bun:1.4.4-slim AS deps
WORKDIR /app
COPY --from=manifests /out/ ./
RUN --mount=type=cache,target=/root/.bun/install/cache,sharing=locked bun install --frozen-lockfile

# ---------------------------------------------------------------------------
# Only here to hand its node binary to the build stage. Next is written for and tested on Node.
FROM node:26.12.1-trixie-slim AS node

# ---------------------------------------------------------------------------
FROM deps AS build
ENV NEXT_TELEMETRY_DISABLED=1
# The oven/bun image's `node` is a symlink to bun. The real Node comes first in PATH. Node 25+ links libatomic,
# which the slim bun image lacks.
RUN apt-get update \
	&& apt-get install -y --no-install-recommends libatomic1 \
	&& rm -rf /var/lib/apt/lists/*
COPY --from=node /usr/local/bin/node /usr/local/bin/node
RUN node -v
COPY . .
# `tsc -b` before `next build`, always (CLAUDE.md): Next type-checks with `tsc -p`, which fails with TS6305 on a
# clean tree while the Eden client's inference quietly degrades to `any`.
RUN cd apps/web && bunx --no-install next typegen && cd ../.. && bunx --no-install tsc -b apps/web
# NODE_ENV=production inline: a NODE_ENV left in the env breaks prerendering.
RUN mkdir -p apps/web/public && cd apps/web && NODE_ENV=production bun run build
RUN mv apps/web/.next/standalone/apps/web/.next /web-next && mkdir -p /web-next/cache

# ---------------------------------------------------------------------------
# outputFileTracingRoot is the repo root (next.config.ts), so the standalone folder mirrors the monorepo:
# apps/web/server.js next to a traced node_modules. static/ and public/ are not part of the trace.
FROM node:26.12.1-trixie-slim AS runtime
WORKDIR /app
COPY --from=build /app/apps/web/.next/standalone ./
COPY --from=build --chown=node:node /web-next ./apps/web/.next
COPY --from=build /app/apps/web/.next/static ./apps/web/.next/static
COPY --from=build /app/apps/web/public ./apps/web/public
# HOSTNAME: Docker sets it to the container id, and the standalone server binds to it. 0.0.0.0 so the node's proxy
# reaches it.
ENV NODE_ENV=production \
	NEXT_TELEMETRY_DISABLED=1 \
	PORT=4600 \
	HOSTNAME=0.0.0.0
WORKDIR /app/apps/web
USER node
EXPOSE 4600
STOPSIGNAL SIGTERM
CMD ["node", "server.js"]
