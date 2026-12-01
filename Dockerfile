# The service in one image (design §11). The Dart stage compiles lp_engine and
# the H3 C library, the deps stage installs the production Node dependencies,
# and the Node stage runs the service with the engine and libh3.so side by side.

FROM dart:3.11.5 AS engine
RUN apt-get update && apt-get install -y --no-install-recommends cmake build-essential git ca-certificates \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /engine
# Only the H3 build script, so edits to the other tools do not rebuild H3.
COPY packages/index-engine/tool/build_h3.sh tool/build_h3.sh
RUN tool/build_h3.sh build
COPY packages/index-engine/pubspec.yaml packages/index-engine/pubspec.lock ./
RUN dart pub get --enforce-lockfile
COPY packages/index-engine/bin bin
COPY packages/index-engine/lib lib
RUN dart compile exe bin/lp_engine.dart -o build/lp_engine

FROM node:24-slim AS deps
WORKDIR /app
RUN npm install --global pnpm@11.25.0
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --prod --frozen-lockfile

FROM node:24-slim
WORKDIR /app
COPY --from=deps /app/node_modules node_modules
# The engine before the service's own files, so a change to those reuses the
# engine layer without the engine stage.
COPY --from=engine /engine/build/lp_engine /engine/build/libh3.so engine/
COPY package.json ./
COPY config config
COPY migrations migrations
COPY src src
ENV ENGINE_PATH=/app/engine/lp_engine
USER node
EXPOSE 3000
# Healthy while GET /health answers 200: the database and the engine are both up.
# The slim image has no curl, so Node makes the request.
HEALTHCHECK --interval=30s --timeout=10s --start-period=30s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:' + (process.env.PORT ?? 3000) + '/health').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["node", "src/main.ts"]
