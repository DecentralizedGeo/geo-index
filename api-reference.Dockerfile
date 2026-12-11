# The API reference in its own image: the build stage writes the page and the Scalar bundle
# (scripts/build-api-reference.ts), and nginx serves the two files on port 80. Coolify's proxy routes /docs on the
# service's host here, with the prefix stripped (docs/deploy.md). The build needs the dev dependencies, where
# @scalar/server-side-rendering is, so it installs them here and never in the service's image.

FROM node:24-slim AS build
WORKDIR /app
RUN npm install --global pnpm@11.25.0
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile
COPY scripts/build-api-reference.ts scripts/
RUN node scripts/build-api-reference.ts dist

FROM nginx:1.30-alpine
COPY --from=build /app/dist /usr/share/nginx/html
