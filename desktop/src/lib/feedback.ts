import type { Messages, MessageKey } from "./language";

// Keep failures as keys so a visible error changes language with the rest of the UI.
export class ServiceError extends Error {
  constructor(readonly key: MessageKey) {
    super(key);
  }
}
const codes: Record<string, MessageKey> = {
  SERVICE_PAUSED: "paused",
  PYTHON_START_FAILED: "startFailed",
  CORE_FAILED: "coreFailed",
  IMAGE_EXPIRED: "expired",
  INVALID_IMAGE: "invalidImage",
  IMAGE_TOO_LARGE: "tooLarge",
  MODEL_UNAVAILABLE: "cpuMissing",
  REGION_NOT_FOUND: "regionMissing",
  CANCELLED: "cancelled",
  BUSY: "busy",
  PATH_DENIED: "pathDenied",
  OCR_FAILED: "ocrFailed",
  CAPTURE_FAILED: "captureError",
};
const fields: Record<string, MessageKey> = {
  endpoint: "invalidEndpoint",
  model: "invalidModel",
  cache_mib: "invalidCache",
  ttl_hours: "invalidHours",
  directory: "pathDenied",
};
export function errorKey(error: unknown): MessageKey {
  if (error instanceof ServiceError) return error.key;
  if (typeof error === "string") return codes[error] ?? "serviceFailed";
  return "serviceFailed";
}

export function serviceError(data: {
  code?: string;
  message?: string;
  detail?: { loc?: string[] }[];
}) {
  const field = data.detail?.[0]?.loc?.at(-1);
  if (field) return new ServiceError(fields[field] ?? "invalidInput");
  if (data.code === "IMAGE_TOO_LARGE") {
    if (data.message?.includes("缓存上限"))
      return new ServiceError("cacheExceeded");
    if (data.message?.includes("像素") || data.message?.includes("解码限制"))
      return new ServiceError("tooManyPixels");
  }
  return new ServiceError(errorKey(data.code));
}

// The CPU core also serves CLI/MCP clients. Translate its system notices only,
// never filenames, query text, or text recognized in the user's image.
export function notice(value: string, t: Messages) {
  switch (value) {
    case "未识别到文字":
      return t.emptyText;
    case "没有匹配的区域":
      return t.noMatch;
    case "语义增强未启用":
      return t.visionOff;
    case "语义增强不可用，已保留 OCR 结果":
    case "MODEL_UNAVAILABLE":
      return t.visionFailed;
    default:
      return value;
  }
}

export function preview(markdown: string, t: Messages, masked: boolean) {
  return markdown
    .split("\n")
    .map((line) => {
      if (line.startsWith("## ")) return line;
      if (!line.startsWith("[")) return notice(line, t);
      const original = masked ? line.replaceAll("[已遮盖]", t.masked) : line;
      return original.replace(
        /^\[(inferred|unknown) · vlm · /,
        (_, status) =>
          "[" + (status === "inferred" ? t.inferred : t.unknown) + " · vlm · ",
      );
    })
    .join("\n");
}
