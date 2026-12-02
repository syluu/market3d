# Chợ 3D: một image chạy server Node (Colyseus + API) và phục vụ client đã build.
# Dùng cho deploy/docker-compose.yml (server tự dựng). Render KHÔNG dùng file này (render.yaml chạy runtime node).

# ---- Build client (cần devDependencies: vite, typescript) ----
FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --include=dev
COPY . .
RUN npm run build

# ---- Chạy: chỉ dependencies (tsx chạy thẳng TypeScript của server) ----
FROM node:22-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production PORT=2567
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY tsconfig.json ./
COPY shared shared
COPY server server
COPY --from=build /app/client/dist client/dist
USER node
EXPOSE 2567
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:2567/healthz').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node_modules/.bin/tsx", "server/index.ts"]
