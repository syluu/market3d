/**
 * Gian bắn bia ở đầu chợ, bên trái lối đi (đối diện gian ném vòng, giữa bàn thờ và sạp hàng 1), quay mặt ra lối đi.
 * Trò chơi (client/src/shootingGame.ts) chạy trên một lớp canvas 2D phủ kín màn hình, chơi một mình ở máy mình;
 * gian 3D (client/src/shootingGallery.ts) chỉ là chỗ để bước tới và bấm "Bắn bia".
 *
 * Toạ độ cục bộ của gian: gốc = chỗ đứng bắn, +z = hướng nhìn vào gian (yaw = −π/2 → +z cục bộ là −x thế giới).
 */
export const SHOOT_BOOTH = { x: -6.0, z: -8.5, yaw: -Math.PI / 2 };
/** Nửa bề ngang gian (theo x cục bộ = theo z thế giới). */
export const SHOOT_HALF_W = 1.7;
/** Mặt trước quầy và vách sau, tính từ chỗ đứng (theo +z cục bộ). */
export const SHOOT_COUNTER_Z = 0.55;
export const SHOOT_BACK_Z = 2.3;
/** Đứng cách chỗ bắn không quá chừng này thì hiện nút "Bắn bia". */
export const SHOOT_NEAR = 3.2;
