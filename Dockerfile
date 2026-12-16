FROM node:22-alpine AS builder

# Upgrade Alpine packages to fix busybox and zlib vulnerabilities
# Install python and build tools needed to rebuild SQLite from source for the target platform architecture
RUN apk update && apk upgrade --no-cache && \
    apk add --no-cache python3 make g++

WORKDIR /app
COPY package*.json ./
# Cache mount is shared across platform builds, so arm64 reuses amd64's downloaded tarballs.
# better-sqlite3 v12 ships linuxmusl prebuilds for both arches; prebuild-install picks the
# correct one per platform and falls back to a source build only if no prebuild matches.
RUN --mount=type=cache,target=/root/.npm npm ci --fetch-timeout=600000 --fetch-retries=5
COPY . .

RUN npm run build

FROM node:22-alpine AS runner
WORKDIR /app

# Upgrade Alpine packages to fix busybox and zlib vulnerabilities, and install su-exec for entrypoint perms
RUN apk update && apk upgrade --no-cache && \
    apk add --no-cache su-exec

# Remove npm and yarn completely from the runner stage to fix their vulnerabilities
RUN rm -rf /usr/local/lib/node_modules/npm \
    /usr/local/bin/npm \
    /usr/local/bin/npx \
    /opt/yarn* \
    /usr/local/bin/yarn*

ENV NODE_ENV=production

RUN addgroup --system --gid 1001 nodejs
RUN adduser --system --uid 1001 nextjs

COPY --from=builder /app/public ./public
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static

RUN mkdir -p /app/data && chown nextjs:nodejs /app/data

COPY entrypoint.sh /usr/local/bin/

EXPOSE 3000

ENV PORT=3000
ENV HOSTNAME="0.0.0.0"

ENTRYPOINT ["/usr/local/bin/entrypoint.sh"]
CMD ["node", "server.js"]
