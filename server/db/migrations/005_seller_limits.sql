-- Bước 3: chặn thêm ở DB các giới hạn mà API người bán đã kiểm tra (khớp shared/seller.ts).
alter table products add constraint products_price_max check (price <= 1000000000);
alter table products add constraint products_images_max check (cardinality(image_paths) <= 10);
alter table stalls add constraint stalls_menu_max check (cardinality(menu_paths) <= 5);
