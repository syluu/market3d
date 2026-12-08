import type * as THREE from "three";
import type { BodyPose } from "./emotePose.ts";
import type { Avatar } from "./avatars.ts";

/**
 * Phần VẼ nhân vật, tách khỏi AvatarSystem (vị trí, tư thế, động tác). Hai kiểu: hình hộp (avatarBox.ts) và
 * chibi (avatarChibi.ts). Mỗi lúc chỉ một bộ vẽ được tạo; đổi kiểu = dispose bộ cũ, tạo bộ mới, vẽ lại mọi người.
 * Cả hai vẽ bằng một số InstancedMesh CỐ ĐỊNH → số draw call không phụ thuộc số người.
 */
export interface AvatarRenderer {
  readonly drawCalls: number;
  /** Số slot đang dùng (cao nhất + 1) — giới hạn phần buffer được vẽ / upload. */
  setUsed(n: number): void;
  /** Màu, kiểu tóc, váy/quần… theo a.look (gọi khi thêm người và khi đổi trang phục). */
  applyLook(a: Avatar): void;
  /** Ghi ma trận các bộ phận theo tư thế `o`; `gy` = độ cao mặt đất dưới chân. */
  write(a: Avatar, o: BodyPose, gy: number): void;
  /**
   * Giữa hai bàn tay (thế giới) và hướng "lên" của thân trên lúc write() gần nhất của slot này: cầm đồ trên tay
   * (nén hương khi thắp hương, incenseFx.ts). Trả `pos`.
   */
  handAt(slot: number, pos: THREE.Vector3, up: THREE.Vector3): THREE.Vector3;
  /** Ẩn (quá xa) — vẫn giữ chỗ. */
  hide(a: Avatar): void;
  /** Người rời đi: ẩn và trả chỗ. */
  release(a: Avatar): void;
  markDirty(): void;
  /** Gỡ khỏi scene và giải phóng GPU. */
  dispose(): void;
}

/** "Mọc lên" khi vừa vào tầm nhìn: 0 → 1 (ease-out). */
export const growScale = (grow: number) => (grow < 1 ? 1 - (1 - grow) ** 3 : 1);

/** Gỡ các mesh khỏi scene và giải phóng geometry / material / buffer instance. */
export function disposeMeshes(scene: THREE.Scene, meshes: THREE.InstancedMesh[]) {
  const mats = new Set<THREE.Material>();
  for (const m of meshes) {
    scene.remove(m);
    m.geometry.dispose();
    for (const mat of Array.isArray(m.material) ? m.material : [m.material]) mats.add(mat);
    m.dispose();
  }
  for (const mat of mats) mat.dispose();
}
