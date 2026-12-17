FROM node:24-alpine

WORKDIR /app

COPY vendor/*.tgz ./vendor/
COPY package.json package-lock.json* ./

RUN corepack enable npm && npm ci

COPY . .

RUN npm run build

CMD ["npm", "run", "start"]
