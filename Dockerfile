# syntax=docker/dockerfile:1
ARG NODE_VERSION=22.16.0

FROM node:${NODE_VERSION}-alpine AS builder
WORKDIR /usr/src/app
COPY package*.json ./
RUN npm ci
COPY prisma/schema.prisma ./prisma/schema.prisma
COPY tsconfig.json ./
COPY src ./src
RUN npx prisma generate
RUN npm run build

FROM node:${NODE_VERSION}-alpine AS production-deps
WORKDIR /usr/src/app
COPY package*.json ./
COPY --from=builder /usr/src/app/node_modules ./node_modules
RUN npm prune --omit=dev --omit=optional --ignore-scripts

FROM node:${NODE_VERSION}-alpine AS production
ENV NODE_ENV=production
WORKDIR /usr/src/app
COPY --from=production-deps /usr/src/app/node_modules ./node_modules
COPY --from=builder /usr/src/app/node_modules/.prisma ./node_modules/.prisma
COPY --from=builder /usr/src/app/dist ./dist
USER node
EXPOSE 3000
CMD ["node", "dist/main.js"]
