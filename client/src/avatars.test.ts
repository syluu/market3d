import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { ACC_CAT_EARS, ACC_GLASSES, POSE_DANCE, BAG_NONE, BAG_SUITCASE, CLOTH_COLORS, HAIR_BALD, HAIR_STYLES, SKIN_COLORS, sanitizeLook, POSE_SIT, POSE_STAND, TOP_ROBE, TOP_SET, TOP_SUIT, randomLook } from "../../shared/config.ts";
import { EMOTE_LAUGH } from "../../shared/emotes.ts";
import { SEAT_TOP, SIT_DROP } from "../../shared/seat.ts";
import { AvatarSystem } from "./avatars.ts";

/** Toạ độ thế giới của điểm local `v` theo ma trận instance `i` của phần `part` (truy cập nội bộ cho test). */
function world(sys: AvatarSystem, part: string, i: number, v: [number, number, number]) {
  const m = new THREE.Matrix4();
  (sys as any).renderer[part].mesh.getMatrixAt(i, m);
  return new THREE.Vector3(...v).applyMatrix4(m);
}

describe("AvatarSystem: tư thế ngồi", () => {
  it("đùi nằm ngang về phía trước, ống chân thẳng đứng, thân hạ SIT_DROP, giày trên mặt đất", () => {
    const sys = new AvatarSystem(new THREE.Scene());
    const a = sys.add(0, 0, randomLook());
    a.grow = 1;
    sys.setPose(a, POSE_SIT, 0); // yaw 0: mặt nhìn +z
    sys.update(0, 0, 0);
    const k = a.slot * 2;
    const hip = world(sys, "thighs", k, [0, 0, 0]);
    const knee = world(sys, "thighs", k, [0, -0.32, 0]);
    expect(hip.y).toBeCloseTo(0.7 - SIT_DROP);
    expect(knee.y).toBeCloseTo(0.7 - SIT_DROP);
    expect(knee.z).toBeCloseTo(0.32);
    const shinTop = world(sys, "shins", k, [0, -0.32, 0]);
    const shinBottom = world(sys, "shins", k, [0, -0.60, 0]);
    expect(shinTop.distanceTo(knee)).toBeLessThan(1e-6);
    expect(shinBottom.z).toBeCloseTo(shinTop.z); // thẳng đứng
    expect(world(sys, "shoes", k, [0, -0.70, 0]).y).toBeGreaterThan(0);
    expect(hip.y - 0.1).toBeCloseTo(SEAT_TOP); // mặt dưới đùi chạm mặt ghế
    expect(world(sys, "head", a.slot, [0, 1.56, 0]).y).toBeCloseTo(1.56 - SIT_DROP);
  });

  it("moveTo khi ngồi đặt thẳng vị trí, không đổi hướng, không chạy animation; đứng lại thì như cũ", () => {
    const sys = new AvatarSystem(new THREE.Scene());
    const a = sys.add(0, 0, randomLook());
    sys.moveTo(a, 0, 0, 0.016);
    sys.setPose(a, POSE_SIT, Math.PI / 2);
    sys.moveTo(a, 8.75, 3, 0.016);
    expect([a.x, a.z, a.yaw, a.speed]).toEqual([8.75, 3, Math.PI / 2, 0]);
    sys.setPose(a, POSE_STAND);
    sys.moveTo(a, 8.75, 4, 0.1);
    expect(a.speed).toBeGreaterThan(0);
  });

  it("hasRoom báo hết chỗ thay vì ném lỗi", () => {
    const sys = new AvatarSystem(new THREE.Scene());
    expect(sys.hasRoom()).toBe(true);
  });
});

describe("AvatarSystem: kiểu nhân vật", () => {
  const countVisible = (sys: AvatarSystem) => {
    const scene = (sys as any).scene as THREE.Scene;
    let n = 0;
    scene.traverse((o) => { if ((o as THREE.InstancedMesh).isInstancedMesh) n++; });
    return n;
  };

  it("đổi kiểu lúc đang chạy: gỡ hết mesh kiểu cũ, giữ người, vị trí, tư thế", () => {
    const scene = new THREE.Scene();
    const sys = new AvatarSystem(scene, "box");
    const a = sys.add(1, 2, randomLook());
    sys.setPose(a, POSE_SIT, 0);
    const boxMeshes = countVisible(sys);
    expect(boxMeshes).toBe(sys.drawCalls);
    sys.setStyle("chibi");
    expect(sys.style).toBe("chibi");
    expect(countVisible(sys)).toBe(sys.drawCalls); // chỉ còn mesh chibi
    expect(sys.all).toEqual([a]);
    expect([a.x, a.z, a.pose]).toEqual([1, 2, POSE_SIT]);
    sys.setStyle("box");
    expect(countVisible(sys)).toBe(boxMeshes);
  });

  it("chibi: chỉ người mặc váy mới có instance váy; đổi kiểu tóc trả chỗ kiểu cũ", () => {
    const sys = new AvatarSystem(new THREE.Scene(), "chibi");
    const look = { ...randomLook(), topType: 0, hairStyle: 0 };
    const a = sys.add(0, 0, look);
    const r = (sys as any).renderer;
    const skirt = r.parts.find((p: any) => p.show && p.pattern);
    const hair0 = r.parts.filter((p: any) => p.slot === "hair")[0];
    const hair3 = r.parts.filter((p: any) => p.slot === "hair")[3];
    expect(skirt.at.has(a.slot)).toBe(false);
    expect(hair0.at.has(a.slot)).toBe(true);
    sys.setLook(a, { ...look, topType: 1, hairStyle: 3 });
    expect(skirt.at.has(a.slot)).toBe(true);
    expect(hair0.at.has(a.slot)).toBe(false);
    expect(hair3.at.has(a.slot)).toBe(true);
    sys.remove(a);
    expect(skirt.at.size + hair3.at.size).toBe(0);
  });
});

describe("AvatarSystem: kiểu tóc", () => {
  it("chibi: mỗi kiểu (trừ trọc) có đúng một mesh tóc riêng, kể cả các kiểu thêm sau Trọc", () => {
    const sys = new AvatarSystem(new THREE.Scene(), "chibi");
    const r = (sys as any).renderer;
    const hairs = r.parts.filter((p: any) => p.slot === "hair");
    expect(hairs.length).toBe(HAIR_STYLES.length - 1);
    const a = sys.add(0, 0, { ...randomLook(), hairStyle: 0 });
    HAIR_STYLES.forEach((_, i) => {
      sys.setLook(a, { ...a.look, hairStyle: i });
      const on = hairs.filter((p: any) => p.at.has(a.slot));
      expect(on.length).toBe(i === HAIR_BALD ? 0 : 1);
      if (i !== HAIR_BALD) expect(on[0]).toBe(hairs[i < HAIR_BALD ? i : i - 1]);
    });
  });

  it("hình hộp: kiểu mới hiện ở mesh của nó, đổi kiểu thì mesh cũ về 0", () => {
    const sys = new AvatarSystem(new THREE.Scene(), "box");
    const r = (sys as any).renderer;
    expect(r.hair.length).toBe(HAIR_STYLES.length);
    expect(r.hair[HAIR_BALD]).toBeUndefined();
    const a = sys.add(0, 0, { ...randomLook(), hairStyle: 0 });
    a.grow = 1;
    const scaleOf = (i: number) => { const m = new THREE.Matrix4(); r.hair[i].mesh.getMatrixAt(a.slot, m); return m.getMaxScaleOnAxis(); };
    for (let i = HAIR_BALD + 1; i < HAIR_STYLES.length; i++) {
      sys.setLook(a, { ...a.look, hairStyle: i });
      sys.update(0, 0, 0);
      expect(scaleOf(i)).toBeGreaterThan(0.5);
      if (i > HAIR_BALD + 1) expect(scaleOf(i - 1)).toBe(0);
    }
  });

  it("randomLook không ra đầu trọc nhưng có ra các kiểu sau Trọc", () => {
    const seen = new Set<number>();
    for (let k = 0; k < 2000; k++) seen.add(randomLook().hairStyle);
    expect(seen.has(HAIR_BALD)).toBe(false);
    expect(seen.has(HAIR_STYLES.length - 1)).toBe(true);
  });
});

describe("AvatarSystem: trang phục đặc biệt", () => {
  const look = (over: Record<string, number>) => ({ ...randomLook(), ...over });

  it("chibi: đầu trọc không có tóc; vest có cổ áo + cà vạt; áo tu có vạt dài", () => {
    const sys = new AvatarSystem(new THREE.Scene(), "chibi");
    const r = (sys as any).renderer;
    const a = sys.add(0, 0, look({ hairStyle: HAIR_BALD, topType: TOP_SUIT }));
    expect(r.parts.filter((p: any) => p.slot === "hair").some((p: any) => p.at.has(a.slot))).toBe(false);
    const tie = r.parts.find((p: any) => p.slot === "tie");
    const shirt = r.parts.find((p: any) => p.slot === "shirt");
    expect(tie.at.has(a.slot) && shirt.at.has(a.slot)).toBe(true);
    const shows = r.parts.filter((p: any) => p.show && p.slot === "top");
    sys.setLook(a, look({ hairStyle: HAIR_BALD, topType: TOP_ROBE }));
    expect(tie.at.has(a.slot)).toBe(false);
    expect(shows.filter((p: any) => p.at.has(a.slot)).length).toBe(1); // chỉ vạt áo tu, không có váy
  });

  it("hình hộp: bộ đồ → quần cùng màu và hoa văn áo; người thường quần trơn; đầu trọc không lỗi", () => {
    const sys = new AvatarSystem(new THREE.Scene(), "box");
    const r = (sys as any).renderer;
    const a = sys.add(0, 0, look({ topType: TOP_SET, topColor: 3, bottomColor: 5, pattern: 5, bottomType: 0, hairStyle: HAIR_BALD }));
    sys.update(0, 0, 0);
    const pat = (part: string, i: number) => r[part].mesh.geometry.getAttribute("aPat").getX(i);
    const col = (part: string, i: number) => { const c = new THREE.Color(); r[part].mesh.getColorAt(i, c); return c.getHex(); };
    expect(pat("thighs", a.slot * 2)).toBe(5);
    expect(pat("shins", a.slot * 2 + 1)).toBe(5);
    expect(col("thighs", a.slot * 2)).toBe(col("torso", a.slot));
    sys.setLook(a, look({ topType: 0, pattern: 5, hairStyle: 0 }));
    expect(pat("thighs", a.slot * 2)).toBe(0);
    expect(pat("torso", a.slot)).toBe(5);
  });

  it("chibi: áo tay dài → bắp tay cùng màu áo; áo thường → màu da", () => {
    const sys = new AvatarSystem(new THREE.Scene(), "chibi");
    const r = (sys as any).renderer;
    const a = sys.add(0, 0, look({ topType: TOP_ROBE, topColor: 2, skin: 0 }));
    const upper = r.parts.find((p: any) => p.slot === "upperArm");
    const col = () => { const c = new THREE.Color(); upper.mesh.getColorAt(a.slot * 2, c); return c.getHex(); };
    expect(col()).toBe(new THREE.Color(CLOTH_COLORS[2]).getHex());
    sys.setLook(a, look({ topType: 0, topColor: 2, skin: 0 }));
    expect(col()).toBe(new THREE.Color(SKIN_COLORS[0]).getHex());
  });

  it("túi: mỗi người chỉ có bộ phận túi mình mang; vali đứng trên đất", () => {
    const sys = new AvatarSystem(new THREE.Scene(), "chibi");
    const r = (sys as any).renderer;
    const bagParts = r.parts.filter((p: any) => ["bag", "strap", "pouch", "pack", "case"].includes(p.slot));
    const mine = (a: any) => bagParts.filter((p: any) => p.at.has(a.slot)).map((p: any) => p.slot).sort();
    const a = sys.add(0, 0, look({ bag: 0 }));
    expect(mine(a)).toEqual(["bag", "strap"]);
    sys.setLook(a, look({ bag: BAG_NONE }));
    expect(mine(a)).toEqual([]);
    sys.setLook(a, look({ bag: BAG_SUITCASE }));
    expect(mine(a)).toEqual(["case"]);
    // Dữ liệu cũ không có trường túi → túi đeo chéo như trước.
    const { bag: _drop, ...old } = look({});
    expect(sanitizeLook(old)?.bag).toBe(0);
    const box = new AvatarSystem(new THREE.Scene(), "box");
    const b = box.add(3, 4, look({ bag: BAG_SUITCASE }));
    box.update(0, 0, 0);
    const m = new THREE.Matrix4();
    (box as any).renderer.suitcase.mesh.getMatrixAt(b.slot, m);
    expect(new THREE.Vector3().setFromMatrixPosition(m).y).toBe(0);
  });

  it("khuôn mặt + phụ kiện: dữ liệu cũ → mặc định; nét mặt đổi theo động tác; chớp mắt; phụ kiện chỉ người đeo mới có", () => {
    // Trang phục lưu trước khi có khuôn mặt / phụ kiện: hợp lệ, lấy mặc định; ngoài phạm vi thì từ chối.
    const { eyes: _e, blush: _b, mouth: _m, accessory: _a, ...old } = look({});
    expect(sanitizeLook(old)).toMatchObject({ eyes: 0, blush: 0, mouth: 0, accessory: 0 });
    expect(sanitizeLook(look({ eyes: 2 }))).toBeNull();
    expect(sanitizeLook(look({ accessory: 9 }))).toBeNull();

    const sys = new AvatarSystem(new THREE.Scene(), "chibi");
    const r = (sys as any).renderer;
    const a = sys.add(0, 0, look({ eyes: 1, blush: 1, mouth: 2, accessory: ACC_CAT_EARS }));
    const m = new THREE.Matrix4();
    const scaleY = (slot: string, nth = 0) => {
      const p = r.parts.filter((x: any) => x.slot === slot)[nth];
      const b = p.show ? p.at.get(a.slot) : a.slot;
      if (b === undefined) return null;
      p.mesh.getMatrixAt(b * p.joints.length, m);
      return new THREE.Vector3().setFromMatrixScale(m).y;
    };
    const visible = (slot: string, nth = 0) => (scaleY(slot, nth) ?? 0) > 0.05;
    sys.update(1, 0, 0); // hết hiệu ứng "mọc lên" (grow)
    // Bình thường: mắt to (bộ phận "black" chỉ số 1; 0 = mắt thường, 2 = ^ ^), không có mắt ^ ^ / sao; có tai mèo, không có nơ.
    expect(visible("black", 1)).toBe(true);
    expect(visible("black", 2)).toBe(false); // ^ ^
    expect(visible("star")).toBe(false);
    expect(r.parts.find((p: any) => p.slot === "ear").at.has(a.slot)).toBe(true);
    expect(r.parts.find((p: any) => p.slot === "bow").at.has(a.slot)).toBe(false);
    expect(r.parts.find((p: any) => p.slot === "blush").at.has(a.slot)).toBe(true);
    // Cười → mắt ^ ^, miệng cười tươi (lưỡi).
    sys.playEmote(a, EMOTE_LAUGH);
    sys.update(0.01, 0, 0);
    expect(visible("black", 2)).toBe(true);
    expect(visible("black", 1)).toBe(false);
    expect(visible("tongue")).toBe(true);
    // Nhảy múa → mắt sao.
    sys.setPose(a, POSE_DANCE);
    sys.update(0.01, 0, 0);
    expect(visible("star")).toBe(true);
    // Đổi phụ kiện → kính, bỏ tai mèo.
    sys.setLook(a, look({ eyes: 1, accessory: ACC_GLASSES }));
    expect(r.parts.find((p: any) => p.slot === "ear").at.has(a.slot)).toBe(false);
  });
});
