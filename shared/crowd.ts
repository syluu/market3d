/**
 * Chế độ "chợ đông": lúc mở chợ hàng trăm người vào cùng lúc, một lúc sau chỉ còn vài chục. Server tự giảm tải khi đông
 * và tự trả lại khi vắng, admin không phải chỉnh tay. Ngưỡng có trễ (bật ở mức cao, tắt ở mức thấp hơn) để số người dao
 * động quanh ngưỡng không làm bật / tắt liên tục.
 *
 *  - Đông (≥ CROWD_ON người thật): mỗi người chỉ thấy tối đa CROWD_AOI_MAX người gần nhất (nếu admin đặt cao hơn) →
 *    băng thông và CPU server gần như không tăng thêm theo số người; trở lại số admin đặt khi < CROWD_OFF.
 *  - Bot dạo chợ (nếu admin bật) rút hết khi ≥ BOTS_OFF_AT người thật, quay lại khi < BOTS_ON_AT: chợ đã có người thật
 *    thì bot chỉ tốn CPU và chiếm chỗ trong tầm nhìn.
 */
export const CROWD_ON = 150;
export const CROWD_OFF = 100;
export const CROWD_AOI_MAX = 20;
export const BOTS_OFF_AT = 50;
export const BOTS_ON_AT = 40;

export class CrowdMode {
  crowded = false;
  botsPaused = false;
  /** Gọi mỗi nhịp AOI với số kết nối thật (không tính bot). */
  update(real: number): void {
    if (this.crowded ? real < CROWD_OFF : real >= CROWD_ON) this.crowded = !this.crowded;
    if (this.botsPaused ? real < BOTS_ON_AT : real >= BOTS_OFF_AT) this.botsPaused = !this.botsPaused;
  }
  /** Số người tối đa mỗi người thấy, từ số admin đặt. */
  aoiMax(adminMax: number): number {
    return this.crowded ? Math.min(adminMax, CROWD_AOI_MAX) : adminMax;
  }
}
