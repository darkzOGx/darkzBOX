FROM node:24-alpine AS base
WORKDIR /app
RUN apk add --no-cache openssl libc6-compat ca-certificates
ENV NEXT_TELEMETRY_DISABLED=1 PUPPETEER_SKIP_DOWNLOAD=true

FROM base AS deps
COPY package.json package-lock.json ./
RUN npm ci
COPY prisma ./prisma
RUN ./node_modules/.bin/prisma generate

FROM deps AS setup
COPY src/lib/secrets.ts ./src/lib/secrets.ts
USER node
CMD ["sh", "-c", "./node_modules/.bin/prisma migrate deploy && ./node_modules/.bin/tsx prisma/seed.ts"]

FROM deps AS builder
COPY . .
ENV NEXT_OUTPUT=standalone WORKERS_ENABLED=false
RUN npm run build

FROM base AS runner
RUN apk add --no-cache chromium nss freetype harfbuzz ttf-freefont
ENV NODE_ENV=production HOSTNAME=0.0.0.0 PORT=3000 PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium-browser
COPY --from=builder --chown=node:node /app/.next/standalone ./
COPY --from=builder --chown=node:node /app/.next/static ./.next/static
COPY --from=builder --chown=node:node /app/src/lib/dorks ./src/lib/dorks
USER node
EXPOSE 3000
CMD ["node", "server.js"]
