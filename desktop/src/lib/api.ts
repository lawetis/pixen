import { invoke, isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { ServiceError, serviceError } from "./feedback";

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
  compact_mcp: boolean;
};
export type Status = {
  cpu_ready: boolean;
  versions: Record<string, string>;
  config: Settings;
  command: string;
  cache: string;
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
  if (!r.ok) throw new ServiceError("serviceFailed");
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
    throw serviceError(e);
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
      canvas.toBlob((b) =>
        b ? resolve(b) : reject(new ServiceError("captureError")),
      ),
    );
  } finally {
    stream.getTracks().forEach((t) => t.stop());
  }
}
