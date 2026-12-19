FROM node:26.15.0-alpine AS base
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1

FROM base AS workspace
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN npm install --global "$(node -p "require('./package.json').packageManager")"
COPY apps/api/package.json apps/api/
COPY apps/dashboard/package.json apps/dashboard/
COPY e2e/package.json e2e/
COPY packages/attendance-code/package.json packages/attendance-code/
COPY packages/contracts/package.json packages/contracts/
COPY packages/typescript-config/package.json packages/typescript-config/

FROM workspace AS builder
RUN --mount=type=cache,id=basecamp-pnpm,target=/store \
    pnpm install --store-dir=/store --frozen-lockfile
COPY packages/ packages/
RUN pnpm --filter @repo/contracts --filter @repo/attendance-code build

FROM builder AS api-build
COPY apps/api/ apps/api/
RUN pnpm --filter api build && node apps/api/scripts/trace-runtime.ts

FROM builder AS dashboard-build
COPY apps/dashboard/ apps/dashboard/
ENV API_INTERNAL_URL=http://api:8000
RUN BASECAMP_STANDALONE=true pnpm --filter web build

# Keep the Node executable and its Alpine runtime libraries, without npm or a shell.
FROM base AS runtime-files
RUN mkdir -p /runtime/usr/local/bin /runtime/usr/lib /runtime/lib /runtime/etc/ssl/certs /runtime/tmp \
    && chmod 1777 /runtime/tmp \
    && cp /usr/local/bin/node /runtime/usr/local/bin/ \
    && cp /lib/ld-musl-*.so.1 /runtime/lib/ \
    && cp -L /usr/lib/libstdc++.so.6 /usr/lib/libgcc_s.so.1 /usr/lib/libatomic.so.1 /runtime/usr/lib/ \
    && cp /etc/ssl/certs/ca-certificates.crt /runtime/etc/ssl/certs/ \
    && cp /etc/passwd /etc/group /runtime/etc/

FROM scratch AS runtime
COPY --from=runtime-files /runtime/ /
ENV NODE_ENV=production PATH=/usr/local/bin HOME=/tmp
WORKDIR /app
USER 1000:1000
# Fail the build if the minimal filesystem is missing a Node dependency.
RUN ["/usr/local/bin/node", "--version"]

FROM runtime AS api
ENV PORT=8000
COPY --from=api-build /app/runtime/ ./
WORKDIR /app/apps/api
COPY apps/api/drizzle/ drizzle/
EXPOSE 8000
CMD ["node", "--import", "./scripts/migrate.ts", "dist/src/main.js"]

FROM runtime AS dashboard
ENV NEXT_TELEMETRY_DISABLED=1 HOSTNAME=0.0.0.0 PORT=3000 API_INTERNAL_URL=http://api:8000
COPY --from=dashboard-build /app/apps/dashboard/.next/standalone ./
COPY --from=dashboard-build /app/apps/dashboard/.next/static apps/dashboard/.next/static
COPY apps/dashboard/public/ apps/dashboard/public/
EXPOSE 3000
CMD ["node", "apps/dashboard/server.js"]
