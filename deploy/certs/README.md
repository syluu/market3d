# CA bổ sung lúc build

Đặt file `*.crt` (PEM) vào đây khi mạng của server đi qua firewall giải mã HTTPS (vd. FortiGate),
để `npm ci` trong `Dockerfile` tải được package. File `*.crt` bị `.gitignore` bỏ qua, không lên repo,
và chỉ được gắn tạm trong lúc build: không nằm trong image.

Thường dùng qua `deploy/deploy-with-ca.sh`, script tự chép vào rồi xoá đi sau khi build.
