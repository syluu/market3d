/**
 * Khung giờ cho ánh sáng / không khí, theo đồng hồ máy người xem:
 * trước 12h → trưa, 12h–trước 16h → chiều, từ 16h → tối (như yêu cầu của chủ chợ).
 */
export type DayPeriod = "noon" | "afternoon" | "night";

export function periodAt(d: Date): DayPeriod {
  const h = d.getHours();
  return h < 12 ? "noon" : h < 16 ? "afternoon" : "night";
}

export const PERIOD_LABEL: Record<DayPeriod, string> = { noon: "Trưa", afternoon: "Chiều", night: "Tối" };
