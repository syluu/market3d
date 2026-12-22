# Chợ 3D: một image chạy server Node (Colyseus + API) và phục vụ client đã build.
# Dùng cho deploy/docker-compose.yml (server tự dựng). Render KHÔNG dùng file này (render.yaml chạy runtime node).

# CA bổ sung cho npm ci (vd. firewall FortiGate giải mã HTTPS): đặt file *.crt vào deploy/certs/ trước khi build.
# Thư mục chỉ được gắn tạm (bind mount) trong lúc chạy npm ci, CA KHÔNG nằm trong image. Thư mục trống thì build như cũ.
# Xem deploy/deploy-with-ca.sh.

# ---- Build client (cần devDependencies: vite, typescript) ----
FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN --mount=type=bind,source=deploy/certs,target=/tmp/certs \
    if ls /tmp/certs/*.crt >/dev/null 2>&1; then cat /tmp/certs/*.crt > /tmp/extra-ca.pem; export NODE_EXTRA_CA_CERTS=/tmp/extra-ca.pem; fi; \
    npm ci --include=dev; rc=$?; rm -f /tmp/extra-ca.pem; exit $rc
COPY . .
RUN npm run build

# ---- Chạy: chỉ dependencies (tsx chạy thẳng TypeScript của server) ----
FROM node:22-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production PORT=2567
COPY package.json package-lock.json ./
RUN --mount=type=bind,source=deploy/certs,target=/tmp/certs \
    if ls /tmp/certs/*.crt >/dev/null 2>&1; then cat /tmp/certs/*.crt > /tmp/extra-ca.pem; export NODE_EXTRA_CA_CERTS=/tmp/extra-ca.pem; fi; \
    npm ci --omit=dev; rc=$?; npm cache clean --force; rm -f /tmp/extra-ca.pem; exit $rc
COPY tsconfig.json ./
COPY shared shared
COPY server server
COPY --from=build /app/client/dist client/dist
USER node
EXPOSE 2567
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:2567/healthz').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node_modules/.bin/tsx", "server/index.ts"]
