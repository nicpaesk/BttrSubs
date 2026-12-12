FROM node:22-bookworm-slim AS base
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates python3 && rm -rf /var/lib/apt/lists/*

FROM base AS build
WORKDIR /app
COPY package*.json ./
# CPU runtime is bundled. Skip the optional CUDA download.
RUN --mount=type=secret,id=proxy_ca if [ -f /run/secrets/proxy_ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/proxy_ca; fi && ONNXRUNTIME_NODE_INSTALL=skip npm ci
# Keep compilation and pruning in one layer to avoid duplicating node_modules on VFS.
# CI runs the tests natively before cross-building release images.
ARG RUN_TESTS=true
RUN --mount=type=bind,target=/source cp -R /source/tsconfig*.json /source/vitest.config.ts \
  /source/src /source/adapters /source/test /source/scripts /source/assets /source/CHANGELOG.md ./ \
  && if [ "$RUN_TESTS" = "true" ]; then python3 -m unittest discover -s test -p '*_test.py' && npx vitest run test; fi \
  && npm run build && npm prune --offline --omit=dev --ignore-scripts \
  && arch="$(node -p process.arch)" && cd node_modules/onnxruntime-node/bin/napi-v6 \
  && find . -mindepth 1 -maxdepth 1 -type d ! -name linux -exec rm -rf {} + \
  && find linux -mindepth 1 -maxdepth 1 -type d ! -name "$arch" -exec rm -rf {} +

FROM base
# ffmpeg/ffprobe read the anchor windows of the playing file. The header probe's bounded range requests
# (-initial_request_size) need FFmpeg 8, which Debian doesn't package, so a static build is copied in;
# its HTTPS reads check certificates against the system's store.
COPY --from=mwader/static-ffmpeg:8.1.2 /ffmpeg /ffprobe /usr/local/bin/
WORKDIR /app
ENV NODE_ENV=production PORT=7000 CACHE_DIR=cache
# glibc keeps freed memory per thread; these hand it back after the speech model's batches.
# Calibration (4-core ARM server, 57 stored 40 s samples): program memory after the run 100-104 MB with them,
# 153-161 MB without; time 24.3-24.6 s against 23.1-23.8 s.
ENV MALLOC_TRIM_THRESHOLD_=131072 MALLOC_ARENA_MAX=2
# ONNX Runtime sends usage events to Microsoft unless told not to (src/vad.ts sets it too).
ENV ORT_DISABLE_TELEMETRY=1
# Copy the pruned runtime once. Preserve bundled licenses and optional revision.
# Restricted checkout permissions must not prevent the node user reading public assets.
RUN --mount=type=bind,from=build,source=/app,target=/compiled --mount=type=bind,target=/source \
  cp -R /compiled/package*.json /compiled/node_modules /compiled/dist /compiled/adapters /compiled/assets ./ \
  && cp -R /source/LICENSE /source/THIRD_PARTY_NOTICES.md /source/CHANGELOG.md /source/licenses ./ \
  && if [ -f /source/REVISION ]; then cp /source/REVISION ./; fi \
  && chmod -R a+rX assets adapters licenses LICENSE THIRD_PARTY_NOTICES.md CHANGELOG.md package*.json \
  && chmod 755 node_modules/@openai/codex-linux-*/vendor/*/bin/codex \
  && mkdir -p cache && chown node:node cache
USER node
VOLUME ["/app/cache"]
EXPOSE 7000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 7000) + '/manifest.json').then(r => process.exit(r.ok ? 0 : 1), () => process.exit(1))"
CMD ["node", "dist/server.js"]
