# CA bổ sung lúc build

Đặt file `*.crt` (PEM) vào đây khi mạng của server đi qua firewall giải mã HTTPS (vd. FortiGate),
để `npm ci` trong `Dockerfile` tải được package. File `*.crt` bị `.gitignore` bỏ qua, không lên repo,
và chỉ được gắn tạm trong lúc build: không nằm trong image.

Thường dùng qua `deploy/deploy-with-ca.sh`, script tự chép vào rồi xoá đi sau khi build.

## Khi server không pull được từ GitHub

Đóng gói trên máy dev rồi chép lên server:

```bash
git fetch origin && git bundle create /tmp/market3d.bundle origin/main
scp /tmp/market3d.bundle <user>@<server>:~/
```

Trên server:

```bash
cd /opt/market3d
sudo git fetch ~/market3d.bundle refs/remotes/origin/main && sudo git merge --ff-only FETCH_HEAD
sudo PULL=0 deploy/deploy-with-ca.sh ~/fortinet-ca.crt
```
