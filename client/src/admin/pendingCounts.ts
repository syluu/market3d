import { useEffect, useState } from "preact/hooks";
import { api } from "../api.ts";
import type { PendingCounts } from "../../../shared/admin.ts";
import type { AdminTab } from "./panel.ts";

const POLL_MS = 30_000;

/** Số việc đang chờ (GET /api/admin/pending-counts): tải khi đổi tab và mỗi 30 giây khi trang đang hiện. */
export function usePendingCounts(tab: string, enabled = true): PendingCounts | null {
  const [counts, setCounts] = useState<PendingCounts | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    const load = () => { api<PendingCounts>("/api/admin/pending-counts").then((c) => { if (live) setCounts(c); }, () => {}); };
    load();
    const t = setInterval(() => { if (document.visibilityState === "visible") load(); }, POLL_MS);
    return () => { live = false; clearInterval(t); };
  }, [tab, enabled]);
  return enabled ? counts : null;
}

/** "Duyệt banner (2)" khi tab có việc đang chờ. */
export function tabLabel(id: AdminTab, label: string, c: PendingCounts | null): string {
  const n = c && (id === "banners" || id === "rentals" || id === "donations" || id === "orders" || id === "auctions") ? c[id] : 0;
  return n > 0 ? `${label} (${n})` : label;
}
