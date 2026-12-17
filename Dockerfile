# syntax=docker/dockerfile:1
# Stage 1: build the client and bundle the server into dist/ (needs npm; the final image has none).
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
# Readable by the app's user whatever the clone's umask was (owned by root, so the app can't
# change its own code).
RUN npm run build && chmod -R a+rX,go-w dist

# What runs: Alpine's latest fixes, no package managers, read-only code. (Docker Hub only,
# is enough.)
FROM node:22-alpine
RUN apk upgrade --no-cache \
 && rm -rf /usr/local/lib/node_modules /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack \
           /usr/local/bin/yarn /usr/local/bin/yarnpkg /opt/yarn-*
WORKDIR /app
COPY --from=build /app/dist ./dist
ENV NODE_ENV=production PORT=8080
# A numeric id no account on the server has (1000 is usually the first login).
USER 10005:10005
EXPOSE 8080
CMD ["node", "dist/server.js", "serve"]
