FROM node:24.10.0-alpine

WORKDIR /app

COPY vendor/*.tgz ./vendor/
COPY package.json package-lock.json ./

RUN corepack enable npm && npm ci

COPY tsconfig.json vite.config.ts ./
COPY src ./src

RUN npm run build

CMD ["npm", "run", "start"]
