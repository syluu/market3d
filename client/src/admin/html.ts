import { h } from "preact";
import htm from "htm";

/** JSX-like bằng tagged template, không cần cấu hình JSX cho Vite. */
export const html = htm.bind(h);

export const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e));
export const val = (e: Event) => (e.currentTarget as HTMLInputElement).value;
export const hex = (n: number) => "#" + n.toString(16).padStart(6, "0");
