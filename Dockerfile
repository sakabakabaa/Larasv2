# syntax=docker/dockerfile:1
# Build: docker build -t larasv2 .
# Run:   docker run --env-file .env -p 3000:3000 larasv2
# The lockfile is bun.lock, so dependencies are installed with Bun; the server runs on Node through tsx.

FROM oven/bun:1 AS build
WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile
COPY . .
RUN bun run build

FROM node:24-slim AS runtime
ENV NODE_ENV=production \
    PORT=3000
WORKDIR /app
# The server runs through tsx (a dev dependency), so the full install is copied, not a pruned one.
COPY --from=build /app/node_modules ./node_modules
COPY package.json tsconfig.json server.ts ./
COPY scripts ./scripts
COPY server ./server
COPY src ./src
COPY drizzle ./drizzle
COPY --from=build /app/dist ./dist
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "--import", "tsx", "server.ts"]
