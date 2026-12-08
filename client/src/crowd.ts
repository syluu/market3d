// Va chạm người với người (chỉ ở client, cho nhân vật của mình): không đi xuyên qua người khác, trượt dọc theo họ.
// Server không chặn: vị trí người khác trên máy mình trễ ~150 ms (nội suy) nên chặn cứng ở server sẽ giật,
// và vài người đứng chắn cổng / sạp sẽ làm người khác kẹt. Mỗi khung chỉ so với tối đa AOI_MAX người gần → rất rẻ.

export interface XZ { x: number; z: number }

/** Khoảng cách tối thiểu giữa tâm hai người (m). Nhỏ hơn khoảng cách chỗ đứng xem sạp (0.8 m) để không đẩy nhau ở đó. */
export const PERSON_GAP = 0.6;

/**
 * Chỉnh bước đi (dx, dz) từ (x, z) để không lấn vào người khác: phần bước đâm vào người bị bỏ, phần đi ngang vẫn giữ
 * (trượt quanh họ). Đang chồng lên ai đó (vừa vào chợ, người kia đi vào mình) thì đi ra xa vẫn được, chỉ không lún sâu thêm.
 */
export function avoidPeople(x: number, z: number, dx: number, dz: number, others: readonly XZ[], gap = PERSON_GAP): { dx: number; dz: number } {
  let tx = x + dx, tz = z + dz;
  const reach = gap + Math.hypot(dx, dz);
  // Hai lượt: đẩy khỏi người này có thể đẩy vào người kia đứng sát bên.
  for (let pass = 0; pass < 2; pass++) {
    let moved = false;
    for (const o of others) {
      if (Math.abs(o.x - x) > reach || Math.abs(o.z - z) > reach) continue;
      const cur = Math.hypot(x - o.x, z - o.z);
      const limit = Math.min(gap, cur);
      let nx = tx - o.x, nz = tz - o.z;
      const d = Math.hypot(nx, nz);
      if (d >= limit) continue;
      if (d < 1e-6) {
        // Đích trùng tâm người kia: đẩy về phía mình đang đứng (hoặc một hướng cố định nếu cũng trùng).
        nx = x - o.x; nz = z - o.z;
        const c = Math.hypot(nx, nz);
        if (c < 1e-6) { nx = 1; nz = 0; } else { nx /= c; nz /= c; }
      } else { nx /= d; nz /= d; }
      tx = o.x + nx * limit;
      tz = o.z + nz * limit;
      moved = true;
    }
    if (!moved) break;
  }
  return { dx: tx - x, dz: tz - z };
}
