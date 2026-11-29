FROM node:22-alpine AS web-builder
WORKDIR /build
COPY web/package.json web/package-lock.json* ./web/
RUN cd web && (npm ci || npm install)
COPY shared ./shared
COPY web ./web
RUN cd web && npm run build

FROM node:22-alpine AS runtime
WORKDIR /app
RUN mkdir -p /data/state
COPY package.json package-lock.json* ./
RUN npm install --omit=dev
COPY server ./server
COPY shared ./shared
COPY --from=web-builder /build/web/dist ./web/dist

ENV NODE_ENV=production
ENV PORT=3000
ENV TZ=UTC
ENV NODE_OPTIONS="--max-old-space-size=192 --no-warnings=ExperimentalWarning"

EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --retries=3 --start-period=15s CMD wget -qO- http://127.0.0.1:3000/api/health >/dev/null || exit 1
CMD ["node", "server/index.mjs"]
