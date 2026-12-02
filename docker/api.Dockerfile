FROM node:22-alpine

RUN apk add --no-cache git openssh-client

WORKDIR /app

COPY package.json package-lock.json* ./
COPY apps/api/package.json ./apps/api/package.json
COPY apps/web/package.json ./apps/web/package.json

# NODE_ENV must not be production yet: the TypeScript build needs devDependencies.
RUN npm install --no-audit --no-fund

COPY apps/api ./apps/api
RUN npm -w @vault/api run build \
 && npm prune --omit=dev

ENV NODE_ENV=production
EXPOSE 3000
CMD ["node", "apps/api/dist/index.js"]
