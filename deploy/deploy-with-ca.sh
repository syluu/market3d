#!/usr/bin/env bash
# Deploy khi mạng của server đi qua firewall giải mã HTTPS (vd. FortiGate): tin CA của firewall
# CHỈ trong lúc pull + build, xong thì gỡ đi, kể cả khi bị lỗi giữa chừng.
#
#   sudo deploy/deploy-with-ca.sh ~/fortinet-ca.crt
#
# Biến môi trường:
#   EXPECTED_FP     fingerprint SHA-256 phải khớp (mặc định: CA FortiGate đã đối chiếu). Khác thì dừng, không cài.
#   RESTART_DOCKER  =1 để restart docker sau khi cài và sau khi gỡ CA. Chỉ cần khi phải kéo image mới
#                   từ Docker Hub (lỗi "x509: certificate signed by unknown authority"); container sẽ khởi động lại.
#   SERVICES        dịch vụ cần build (mặc định: app).
#   PULL            =0 để bỏ qua git pull (code đã đưa lên bằng git bundle, xem deploy/certs/README.md).
set -euo pipefail

# Cả phần dưới nằm trong { ... exit; }: bash đọc hết trước khi chạy, nên `git pull` sửa chính file này cũng không sao.
{

CA_SRC="${1:?Cách dùng: sudo $0 /đường/dẫn/ca.crt}"
EXPECTED_FP="${EXPECTED_FP:-CB:49:38:A7:B2:FA:E3:08:BA:30:F8:4F:0B:9F:AD:3A:6D:A3:31:90:78:7B:B8:9F:EB:6B:F8:65:92:12:9E:5A}"
SERVICES="${SERVICES:-app}"

REPO="$(cd "$(dirname "$0")/.." && pwd)"
SYS_CA=/usr/local/share/ca-certificates/deploy-extra-ca.crt
BUILD_CA="$REPO/deploy/certs/deploy-extra-ca.crt"

[ "$(id -u)" -eq 0 ] || { echo "Cần chạy bằng sudo." >&2; exit 1; }
[ -f "$CA_SRC" ] || { echo "Không thấy file CA: $CA_SRC" >&2; exit 1; }

fp="$(openssl x509 -in "$CA_SRC" -noout -fingerprint -sha256 | cut -d= -f2)"
if [ "$fp" != "$EXPECTED_FP" ]; then
  echo "Fingerprint KHÔNG khớp, dừng lại." >&2
  echo "  file:    $fp" >&2
  echo "  mong đợi: $EXPECTED_FP" >&2
  exit 1
fi
echo "==> CA: $(openssl x509 -in "$CA_SRC" -noout -subject)"

cleanup() {
  echo "==> Gỡ CA, trả hệ thống về như cũ"
  rm -f "$SYS_CA" "$BUILD_CA"
  update-ca-certificates --fresh >/dev/null
  if [ "${RESTART_DOCKER:-0}" = 1 ]; then systemctl restart docker; fi
}
trap cleanup EXIT

echo "==> Cài CA tạm thời"
cp "$CA_SRC" "$SYS_CA"
update-ca-certificates >/dev/null
if [ "${RESTART_DOCKER:-0}" = 1 ]; then systemctl restart docker; fi

if [ "${PULL:-1}" = 1 ]; then
  echo "==> git pull"
  git -C "$REPO" pull
else
  echo "==> Bỏ qua git pull (PULL=0), dùng code hiện có: $(git -C "$REPO" log --oneline -1)"
fi

echo "==> Build + chạy: $SERVICES"
cp "$CA_SRC" "$BUILD_CA"
cd "$REPO/deploy"
# shellcheck disable=SC2086
docker compose up -d --build $SERVICES

echo "==> Xong."
exit 0
}
