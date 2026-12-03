# Container sao lưu: pg_dump (postgres:16-alpine, cùng bản với DB) + mc (sao lưu MinIO, chép S3 ngoài máy)
# + rclone (chép ra Google Drive / S3 / SFTP… nếu đặt BACKUP_RCLONE_REMOTE) + curl (cảnh báo Google Chat).
FROM postgres:16-alpine
# mc lấy từ đúng image MinIO đang chạy (đã ghim bản trong docker-compose.yml): không tải thêm gì từ ngoài.
COPY --from=minio/minio:RELEASE.2025-06-13T11-33-47Z /usr/bin/mc /usr/local/bin/mc
RUN apk add --no-cache rclone curl
COPY backup.sh /backup.sh
ENTRYPOINT ["sh", "/backup.sh"]
