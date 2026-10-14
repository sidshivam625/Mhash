# Builds the React app, then runs the Node server that serves it and the API.
#   docker build -t feelfree .
FROM node:22-slim AS web
WORKDIR /web
COPY frontend/package*.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

FROM node:22-slim
WORKDIR /srv
ENV NODE_ENV=production HOST=0.0.0.0 TRUST_PROXY=true
COPY package*.json ./
RUN npm ci --omit=dev
COPY app ./app
COPY --from=web /web/dist ./frontend/dist
# Raw uploads are written under APP_DATA_DIR; the directory must be writable by the unprivileged user.
RUN mkdir -p /srv/.data && chown node:node /srv/.data
USER node
EXPOSE 3000
CMD ["node", "app/server.js"]
