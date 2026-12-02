FROM node:22-alpine

RUN apk add --no-cache git openssh-client

WORKDIR /app
ENV NODE_ENV=production

COPY package.json package-lock.json* ./
COPY apps/api/package.json ./apps/api/package.json
COPY apps/web/package.json ./apps/web/package.json

# Dev dependencies are needed for the TypeScript build; the image is optimised later.
RUN npm install --no-audit --no-fund

COPY apps/api ./apps/api
RUN npm -w @vault/api run build

EXPOSE 3000
CMD ["node", "apps/api/dist/index.js"]
