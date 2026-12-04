import { useEffect, useRef, useState } from "preact/hooks";
import { ApiError } from "../api.ts";
import { errMsg, html } from "../admin/html.ts";
import { thumbPath, type UploadTarget } from "../../../shared/seller.ts";
import { uploadImage } from "../ui/upload.ts";
import { Lightbox } from "./lightbox.ts";
import { skippedMessage, takeFiles } from "./imageSlots.ts";

interface Job { id: number; file: File; status: "wait" | "run" | "error"; pct: number; error: string }
let jobSeq = 0;

export interface ImageManagerProps {
  paths: string[];
  max: number;
  target: UploadTarget;
  imageBase: string;
  uploadsEnabled: boolean;
  /** Lưu thứ tự mới (hoán vị của `paths`). Lỗi thì throw. */
  onReorder: (paths: string[]) => Promise<void>;
  /** Xóa đúng ảnh này. Lỗi thì throw. */
  onRemove: (path: string) => Promise<void>;
  /** Tải lại dữ liệu: sau khi một ảnh upload xong, hoặc khi server báo danh sách đã đổi (409). */
  onUploaded: () => void;
  /** Ảnh người bán đã chọn ở form thêm sản phẩm: vào hàng đợi upload ngay khi hiện (một lần), rồi gọi onInitialTaken. */
  initialFiles?: File[];
  onInitialTaken?: () => void;
}

/** Ảnh đã có (‹ › đổi thứ tự, ✕ xóa) và hàng đợi upload (tiến độ, thử lại từng ảnh). Upload lần lượt từng ảnh. */
export function ImageManager(p: ImageManagerProps) {
  const [jobs, setJobs] = useState<Job[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [zoom, setZoom] = useState<number | null>(null);
  /** Báo ảnh bị bỏ vì quá số ảnh tối đa. */
  const [note, setNote] = useState("");
  // Props mới nhất cho các job đang chạy nền (tránh closure cũ).
  const latest = useRef(p);
  latest.current = p;
  const chain = useRef<Promise<void>>(Promise.resolve());

  const patch = (id: number, x: Partial<Job>) => setJobs((js) => js.map((j) => (j.id === id ? { ...j, ...x } : j)));
  const run = async (job: Job) => {
    patch(job.id, { status: "run", pct: 0, error: "" });
    try {
      await uploadImage(latest.current.target, job.file, (f) => patch(job.id, { pct: Math.round(f * 100) }));
      setJobs((js) => js.filter((j) => j.id !== job.id));
      latest.current.onUploaded();
    } catch (e) {
      patch(job.id, { status: "error", error: errMsg(e) });
    }
  };
  const enqueue = (job: Job) => {
    patch(job.id, { status: "wait", error: "" });
    chain.current = chain.current.then(() => run(job));
  };

  const free = p.max - p.paths.length - jobs.length;
  /** Đưa file vào hàng đợi, tối đa số chỗ còn trống; chọn thừa thì báo số ảnh bị bỏ (không bỏ lặng lẽ). */
  const add = (files: File[], slots: number) => {
    const { take, skipped } = takeFiles(files, slots);
    setNote(skippedMessage(take.length, skipped, p.max) ?? "");
    const added: Job[] = take.map((file) => ({ id: ++jobSeq, file, status: "wait", pct: 0, error: "" }));
    setJobs((js) => [...js, ...added]);
    for (const j of added) enqueue(j);
  };
  const pick = (e: Event) => {
    const input = e.currentTarget as HTMLInputElement;
    const files = Array.from(input.files ?? []);
    input.value = "";
    add(files, free);
  };
  useEffect(() => {
    if (!p.initialFiles?.length) return;
    add(p.initialFiles, p.max - p.paths.length);
    p.onInitialTaken?.();
  }, []);
  const drop = (id: number) => setJobs((js) => js.filter((j) => j.id !== id));

  // Đang có ảnh chờ/đang upload thì khóa ‹ › ✕: danh sách trên màn hình sắp đổi.
  const uploading = jobs.some((j) => j.status !== "error");
  const lock = busy || uploading;

  const save = async (op: () => Promise<void>) => {
    setBusy(true);
    setErr("");
    try {
      await op();
    } catch (e) {
      setErr(errMsg(e));
      if (e instanceof ApiError && e.status === 409) p.onUploaded(); // danh sách đã đổi → tải lại
    } finally { setBusy(false); }
  };
  const move = (i: number, d: -1 | 1) => {
    const n = [...p.paths];
    [n[i], n[i + d]] = [n[i + d], n[i]];
    void save(() => p.onReorder(n));
  };
  const remove = (i: number) => { if (confirm("Xóa ảnh này?")) void save(() => p.onRemove(p.paths[i])); };

  return html`
    <div class="images">
      ${p.paths.map((path, i) => html`<figure key=${path} class="thumb">
        <img src=${p.imageBase + thumbPath(path)} alt="Xem ảnh lớn" title="Bấm để xem ảnh lớn" loading="lazy" onClick=${() => setZoom(i)} />
        ${i === 0 && p.target.kind === "product" && html`<span class="tag">Ảnh chính</span>`}
        <div class="thumb-act">
          <button type="button" disabled=${lock || i === 0} aria-label="Lên trước" onClick=${() => move(i, -1)}>‹</button>
          <button type="button" disabled=${lock || i === p.paths.length - 1} aria-label="Ra sau" onClick=${() => move(i, 1)}>›</button>
          <button type="button" class="danger" disabled=${lock} aria-label="Xóa ảnh" onClick=${() => remove(i)}>✕</button>
        </div>
      </figure>`)}
      ${jobs.map((j) => html`<figure key=${"job" + j.id} class="thumb job">
        <span class="job-name">${j.file.name}</span>
        ${j.status === "error"
          ? html`<span class="err">${j.error}</span>
              <div class="thumb-act">
                <button type="button" onClick=${() => enqueue(j)}>Thử lại</button>
                <button type="button" onClick=${() => drop(j.id)}>Bỏ</button>
              </div>`
          : html`<progress max="100" value=${j.status === "run" ? j.pct : undefined}></progress>
              <small class="muted">${j.status === "run" ? j.pct + "%" : "Đang chờ…"}</small>`}
      </figure>`)}
    </div>
    ${!p.uploadsEnabled
      ? html`<p class="muted"><small>Server chưa bật upload ảnh (thiếu SUPABASE_SERVICE_ROLE_KEY).</small></p>`
      : free > 0 && html`<label class="pick">+ Thêm ảnh (còn ${free})
          <input type="file" accept="image/*" multiple hidden onChange=${pick} /></label>`}
    ${note && html`<p class="err">${note}</p>`}
    ${err && html`<p class="err">${err}</p>`}
    ${zoom !== null && html`<${Lightbox} imageBase=${p.imageBase} paths=${p.paths} start=${zoom} onClose=${() => setZoom(null)} />`}`;
}
