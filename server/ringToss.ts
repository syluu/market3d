import type { Sql } from "./db/index.ts";
import { EMPTY_TOSS_BOARD, TOSS_RECENT, addToBoard, type TossBoard, type TossEntry } from "../shared/ringToss.ts";

/**
 * Bảng điểm ném vòng (shared/ringToss.ts): giữ trong RAM, nạp từ DB lúc khởi động, ghi DB mỗi lượt chơi xong.
 * Không có DB (chạy thử) thì chỉ giữ trong RAM. Room đăng ký onTossBoard để gửi bảng mới cho mọi người (~1 KB, chỉ khi đổi).
 */

let db: Sql | null = null;
let board: TossBoard = EMPTY_TOSS_BOARD;
const listeners = new Set<(b: TossBoard) => void>();

interface Row { name: string; score: number; hits: number; at: Date }
const toEntry = (r: Row): TossEntry => ({ name: r.name, score: r.score, hits: r.hits, at: r.at.toISOString() });

export function tossBoard(): TossBoard { return board; }

export function onTossBoard(fn: (b: TossBoard) => void): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

function changed() { for (const fn of listeners) fn(board); }

/** Nạp bảng từ DB (gọi sau khi migration xong). */
export async function initRingToss(sql: Sql): Promise<void> {
  db = sql;
  const top = await sql<Row[]>`select name, score, hits, at from ring_toss_games order by score desc, at asc limit 1`;
  const recent = await sql<Row[]>`select name, score, hits, at from ring_toss_games order by at desc limit ${TOSS_RECENT}`;
  board = { top: top[0] ? toEntry(top[0]) : null, recent: recent.map(toEntry) };
  changed();
}

/**
 * Một lượt vừa chơi xong: thêm vào bảng (RAM ngay, DB ghi sau). Trả về có lập kỷ lục mới của chợ không.
 * Ghi DB lỗi thì chỉ log: bảng trong RAM vẫn đúng tới lần khởi động lại.
 */
export function recordToss(userId: string | null, name: string, score: number, hits: number): boolean {
  const e: TossEntry = { name: name.slice(0, 60) || "Khách", score, hits, at: new Date().toISOString() };
  const r = addToBoard(board, e);
  board = r.board;
  changed();
  if (db) {
    db`insert into ring_toss_games (user_id, name, score, hits) values (${userId}, ${e.name}, ${score}, ${hits})`
      .catch((err: Error) => console.warn(`[ringToss] không ghi được lượt chơi: ${err.message}`));
  }
  return r.top;
}

/** Chỉ cho test: xóa bảng trong RAM, bỏ DB. */
export function resetRingTossForTest() { db = null; board = EMPTY_TOSS_BOARD; }
