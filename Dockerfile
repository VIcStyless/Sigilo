# The game server together with the web version that it serves.
FROM node:26-slim AS build
WORKDIR /src
RUN npm install -g pnpm@9.15.9
ENV PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 CI=1
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/core/package.json packages/core/
COPY packages/tracker/package.json packages/tracker/
COPY apps/server/package.json apps/server/
COPY apps/mobile/package.json apps/mobile/
RUN pnpm install --frozen-lockfile
COPY packages packages
COPY apps apps
ARG APP_VERSION=dev
ENV APP_VERSION=$APP_VERSION
RUN cd apps/mobile && node scripts/models.mjs && WEB=1 npx vite build && cd ../server && npm run build

FROM node:26-slim
WORKDIR /app
ARG APP_VERSION=dev
ENV NODE_ENV=production APP_VERSION=$APP_VERSION PORT=8080 DATA_DIR=/data WEB_DIR=/app/web
COPY --from=build /src/apps/server/dist/server.js ./
COPY --from=build /src/apps/mobile/dist ./web
COPY LICENSE LICENSE-EXCEPTION.md ./
VOLUME /data
EXPOSE 8080
# The volume arrives owned by root: hand it over once and go on without privileges.
CMD ["sh", "-c", "mkdir -p /data; [ \"$(stat -c %U /data)\" = node ] || chown -R node:node /data; exec setpriv --reuid=node --regid=node --init-groups node --disable-warning=ExperimentalWarning server.js"]
