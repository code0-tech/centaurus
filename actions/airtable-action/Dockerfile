FROM node:24.10.0-alpine

WORKDIR /app

COPY package.json package-lock.json* ./

# Pins npm to the version package.json declares, so the lock is read by the
# same npm that wrote it.
RUN corepack enable npm

RUN npm ci

COPY tsconfig.json vite.config.ts ./
COPY src ./src

RUN npm run build

CMD ["npm", "run", "start"]
