# Printwatch – nach dem ander.systems Blueprint: ein Container, Port 8080, Daten in /data.
FROM node:22-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-fund --no-audit

FROM node:22-alpine
ARG VERSION=0.4.0
LABEL org.opencontainers.image.title="Printwatch" \
      org.opencontainers.image.description="A live dashboard for your 3D printer – self-hosted, in one container." \
      org.opencontainers.image.version="${VERSION}" \
      org.opencontainers.image.source="https://github.com/ander-systems/printwatch" \
      org.opencontainers.image.licenses="MIT" \
      org.opencontainers.image.vendor="ander.systems" \
      systems.ander.project="printwatch"

ENV NODE_ENV=production TZ=Europe/Berlin DATA_DIR=/data
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY package.json ./
COPY src ./src
COPY public ./public
RUN mkdir -p /data && chown node:node /data

USER node
EXPOSE 8080
VOLUME /data
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:8080/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "src/server.js"]
