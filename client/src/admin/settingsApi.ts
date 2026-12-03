import { api } from "../api.ts";
import type { MarketSettings } from "../../../shared/settings.ts";

/** Phiên bản từng cài đặt lúc tải (server so khi lưu: người khác vừa sửa → 409 "hãy tải lại"). */
export type SettingVersions = Partial<Record<keyof MarketSettings, string>>;
export interface SettingsWithVersions { settings: MarketSettings; versions: SettingVersions }

export const fetchSettings = () => api<SettingsWithVersions>("/api/admin/settings");

/**
 * Lưu các khóa trong patch, gửi kèm phiên bản đã tải của đúng các khóa đó. `versions` là phiên bản component đang giữ;
 * lưu xong dùng `versions` trong kết quả cho lần lưu sau.
 */
export function saveSettings(patch: Partial<MarketSettings>, versions?: SettingVersions): Promise<SettingsWithVersions> {
  const keys = Object.keys(patch) as (keyof MarketSettings)[];
  const _versions = versions ? Object.fromEntries(keys.filter((k) => versions[k] !== undefined).map((k) => [k, versions[k]])) : undefined;
  return api<SettingsWithVersions>("/api/admin/settings", { method: "PUT", body: JSON.stringify({ ...patch, ...(_versions ? { _versions } : {}) }) });
}
