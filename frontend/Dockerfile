FROM node:20-alpine AS builder

WORKDIR /app

COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM node:20-alpine

WORKDIR /app

RUN addgroup -g 1001 appuser && adduser -D -u 1001 -G appuser appuser

COPY --from=builder --chown=appuser:appuser /app/.next ./.next
COPY --from=builder --chown=appuser:appuser /app/node_modules ./node_modules
COPY --from=builder --chown=appuser:appuser /app/package*.json ./
# `next start` reads the config at runtime (poweredByHeader, images). Without
# it the server runs with defaults; only build-time headers survive.
COPY --from=builder --chown=appuser:appuser /app/next.config.ts ./

# Safe copy of public folder - won't fail if empty/missing
RUN mkdir -p ./public
COPY --from=builder --chown=appuser:appuser /app/public ./public

USER appuser

ENV PORT=3000

CMD ["npm", "run", "start"]
