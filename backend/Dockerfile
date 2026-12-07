FROM node:22-alpine

ENV NODE_ENV=production
WORKDIR /app/backend

COPY backend/package.json backend/package-lock.json ./
RUN npm ci --omit=dev

COPY backend/src ./src
COPY backend/scripts ./scripts
COPY backend/templates ./templates
COPY database /app/database

RUN mkdir -p /app/uploads && chown node:node /app/uploads
USER node

EXPOSE 4000
CMD ["node", "src/server.js"]
