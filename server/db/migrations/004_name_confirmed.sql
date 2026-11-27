-- Người dùng đã xác nhận (hoặc tự đổi) tên hiển thị trong chợ chưa. false → lần đầu vào chợ được hỏi có muốn đổi tên Google không.
alter table users add column name_confirmed boolean not null default false;
