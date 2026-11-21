FROM node:24-alpine AS dependencies
WORKDIR /app
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --no-audit --no-fund

FROM node:24-alpine AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY --from=dependencies /app/node_modules ./node_modules
COPY frontend/ ./
RUN npm run build

FROM node:24-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=8080 HOSTNAME=0.0.0.0
RUN apk upgrade --no-cache \
 && apk add --no-cache 'libcrypto3>=3.5.9-r1' 'libssl3>=3.5.9-r1' \
 && rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx /opt/yarn-* /usr/local/bin/yarn /usr/local/bin/yarnpkg
RUN addgroup -S -g 10001 castyar && adduser -S -u 10001 -G castyar castyar
COPY --from=build --chown=castyar:castyar /app/.next/standalone ./
COPY --from=build --chown=castyar:castyar /app/.next/static ./.next/static
COPY --from=build --chown=castyar:castyar /app/public ./public
USER castyar
EXPOSE 8080
CMD ["node", "server.js"]
