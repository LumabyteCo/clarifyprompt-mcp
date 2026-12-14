FROM node:22-slim AS builder

WORKDIR /app

# better-sqlite3 needs either prebuilt binaries (prebuild-install, the default)
# or a C++ toolchain. It ships prebuilds for linux-x64/arm64 on Node 22 (the
# current active LTS), so install scripts must run. Node 20 is EOL and its
# prebuilds were dropped by better-sqlite3 12.10.0 — keep the base on 22.
COPY package.json package-lock.json ./
RUN npm ci

COPY tsconfig.json ./
COPY src/ ./src/
COPY scripts/ ./scripts/
# `npm run build` regenerates the platform fallback snapshot from the YAML
# packs, so the packs must exist in the builder stage too (not just runtime).
COPY packs/ ./packs/
# Build, then drop devDependencies in the same layer: the runtime stage copies
# node_modules instead of running a second `npm ci` (faster, smaller image, one
# native-binary download).
RUN npm run build && npm prune --omit=dev && npm cache clean --force

FROM node:22-slim

ENV NODE_ENV=production

WORKDIR /app

# Copy the already-built dependency tree. All deps, including the
# better-sqlite3 native addon and the sqlite-vec loadable extension, are
# resolved for this exact base image.
COPY --from=builder /app/package.json /app/package-lock.json ./
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/dist/ ./dist/
COPY packs/ ./packs/

# The server writes only under $CLARIFYPROMPT_HOME (~/.clarifyprompt), which is
# inside the node user's home. Run unprivileged; the app files stay read-only.
USER node

ENTRYPOINT ["node", "dist/index.js"]
