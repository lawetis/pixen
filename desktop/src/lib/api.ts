import { invoke, isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { toast } from "sonner";

export type Box = [number, number, number, number];
export type Region = {
  id: string;
  bbox: Box;
  text: string;
  role: string;
  ocr_score: number;
};
export type Entry = {
  image_id: string;
  name: string;
  kind: string;
  size: [number, number];
  elapsed_ms: number;
  created_at: number;
  expires_at: number;
  warnings: string[];
  count: number;
};
export type Doc = Omit<Entry, "count"> & { regions: Region[] };
export type Output = {
  estimated_tokens: number;
  markdown: string;
  truncated: boolean;
  warnings?: string[];
  next_region?: string;
};
export type Settings = {
  enhanced: boolean;
  model: string;
  endpoint: string;
  directory: string;
  cache_mib: number;
  ttl_hours: number;
  mask: boolean;
};
export type Status = {
  cpu_ready: boolean;
  versions: Record<string, string>;
  config: Settings;
  command: string;
  cache: string;
};
export const labels: Record<string, string> = {
  terminal: "终端",
  code: "代码",
  ui: "界面",
  document: "文档",
  unknown: "未分类",
};
export const native = isTauri();
type Connection = { url: string; token: string };
let ready: Promise<Connection> | undefined;
export const reset = () => {
  ready = undefined;
};
async function connect(): Promise<Connection> {
  if (native) return invoke("connection");
  const r = await fetch("/__pixen", { headers: { "X-Pixen-UI": "1" } });
  if (!r.ok) throw Error("无法启动本地引擎，请检查 Python 环境");
  return r.json();
}
async function request(
  path: string,
  method: string,
  data?: unknown,
  signal?: AbortSignal,
) {
  const { url, token } = await (ready ??= connect());
  const file = data instanceof Blob;
  const res = await fetch(url + path, {
    method,
    body: file ? data : JSON.stringify(data),
    headers: {
      Authorization: "Bearer " + token,
      ...(file || !data ? {} : { "Content-Type": "application/json" }),
    },
    signal,
  });
  if (!res.ok) {
    const e = await res.json().catch(() => ({}));
    throw Error(e.message || e.detail?.[0]?.msg || "本地服务异常，请重试");
  }
  return res;
}
export async function api<T>(
  path: string,
  method = "GET",
  data?: unknown,
  signal?: AbortSignal,
): Promise<T> {
  return (await request(path, method, data, signal)).json();
}
export const picture = async (path: string, method = "GET") =>
  (await request(path, method)).blob();
export const message = (e: unknown) =>
  e instanceof Error ? e.message : String(e);
export async function copy(value: string) {
  try {
    await navigator.clipboard.writeText(value);
    toast.success("已复制到剪贴板");
  } catch {
    toast.error("无法写入剪贴板，请检查系统权限");
  }
}
export async function screenshot(): Promise<Blob> {
  if (native) {
    const w = getCurrentWindow();
    await w.hide();
    try {
      await new Promise((r) => setTimeout(r, 300));
      return await picture("/capture", "POST");
    } finally {
      await w.show();
      await w.setFocus();
    }
  }
  const stream = await navigator.mediaDevices.getDisplayMedia({ video: true });
  try {
    const player = document.createElement("video");
    player.srcObject = stream;
    await player.play();
    const canvas = document.createElement("canvas");
    canvas.width = player.videoWidth;
    canvas.height = player.videoHeight;
    canvas.getContext("2d")!.drawImage(player, 0, 0);
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((b) => (b ? resolve(b) : reject(Error("截图失败")))),
    );
  } finally {
    stream.getTracks().forEach((t) => t.stop());
  }
}
