-- Ô tối đa 127 (khớp MAX_SLOT ở shared/admin.ts).
alter table stalls add constraint stalls_slot_max check (slot <= 127);
