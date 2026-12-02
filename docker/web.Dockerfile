FROM node:22-alpine AS build

WORKDIR /app
COPY package.json package-lock.json* ./
COPY apps/api/package.json ./apps/api/package.json
COPY apps/web/package.json ./apps/web/package.json

RUN npm install --no-audit --no-fund

COPY apps/web ./apps/web
RUN npm -w @vault/web run build

FROM caddy:2-alpine

COPY docker/Caddyfile /etc/caddy/Caddyfile
COPY LICENSE /srv/LICENSE
COPY NOTICE /srv/NOTICE
COPY --from=build /app/apps/web/dist /srv

EXPOSE 80
