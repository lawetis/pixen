import { useEffect, useState, useRef } from "react";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  PanelsTopLeft,
  History,
  Settings2,
  Keyboard,
  Minus,
  Square,
  X,
  ShieldCheck,
  Clock3,
  Layers3,
  Cpu,
  LoaderCircle,
  RefreshCw,
} from "lucide-react";
import { Toaster, toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  api,
  picture,
  type Doc,
  type Status,
  native,
  message,
  reset,
  screenshot,
} from "./lib/api";
import { Workbook } from "./Workbook";
import { HistoryPage, SettingsPage } from "./Pages";

const pages = [
  ["工作台", PanelsTopLeft],
  ["历史记录", History],
  ["设置", Settings2],
] as const;
type Active = { doc: Doc; url: string; cached: boolean };
const shortcuts = [
  ["导入图片", "Ctrl + O"],
  ["粘贴图片", "Ctrl + V"],
  ["截图", "Ctrl + Shift + X"],
  ["取消解析 / 取消框选", "Esc"],
  ["快捷键帮助", "?"],
];
function WindowControls() {
  if (!native) return null;
  const win = getCurrentWindow();
  return (
    <div className="window-controls">
      <button title="最小化" onClick={() => win.minimize()}>
        <Minus />
      </button>
      <button title="最大化 / 还原" onClick={() => win.toggleMaximize()}>
        <Square size={13} />
      </button>
      <button title="关闭" onClick={() => win.close()}>
        <X />
      </button>
    </div>
  );
}

export default function App() {
  const [page, setPage] = useState(0),
    [help, setHelp] = useState(false),
    [drag, setDrag] = useState(false);
  const [active, setActive] = useState<Active>(),
    [job, setJob] = useState(""),
    [status, setStatus] = useState<Status>(),
    [failure, setFailure] = useState("");
  const [tokens, setTokens] = useState<number>();
  const input = useRef<HTMLInputElement>(null),
    flight = useRef("");
  const [error, setError] = useState("");
  async function check() {
    reset();
    setFailure("");
    try {
      setStatus(await api<Status>("/status"));
    } catch (e) {
      setStatus(undefined);
      setFailure(message(e));
    }
  }
  useEffect(() => {
    void check();
  }, []);
  useEffect(
    () => () => {
      if (active) URL.revokeObjectURL(active.url);
    },
    [active],
  );

  function cancel() {
    const id = flight.current;
    if (!id) return;
    flight.current = "";
    setJob("");
    api("/jobs/" + id, "DELETE").catch(() => {});
    toast("已取消解析");
  }
  function clear() {
    setActive(undefined);
    setTokens(undefined);
    setError("");
  }
  async function openImage(file: Blob | string, name?: string) {
    if (flight.current) return;
    if (!status?.cpu_ready) {
      toast.error(failure || "请等待 CPU 引擎就绪，或在设置中检查环境");
      return;
    }
    const id = crypto.randomUUID();
    flight.current = id;
    setJob(id);
    setPage(0);
    setError("");
    try {
      let blob: Blob,
        doc: Doc,
        cached = true;
      if (typeof file === "string") {
        [doc, blob] = await Promise.all([
          api<Doc>("/document/" + file),
          picture("/image/" + file),
        ]);
      } else {
        if (file.size > 25 * 1024 ** 2)
          throw Error("图片超过 25 MiB，请先压缩或裁剪");
        blob = file;
        const result = await api<{ document: Doc; cached: boolean }>(
          "/import/" +
            id +
            "?name=" +
            encodeURIComponent(name || "粘贴图片.png"),
          "POST",
          file,
        );
        doc = result.document;
        cached = result.cached;
      }
      if (flight.current === id) {
        setTokens(undefined);
        setActive({
          doc: { ...doc, name: name || doc.name },
          url: URL.createObjectURL(blob),
          cached,
        });
      }
    } catch (e) {
      if (flight.current === id) setError(message(e));
    } finally {
      if (flight.current === id) {
        flight.current = "";
        setJob("");
      }
    }
  }
  async function capture() {
    if (!status || flight.current) return;
    try {
      await openImage(await screenshot(), "屏幕截图.png");
    } catch (e) {
      if (!(e instanceof DOMException && e.name === "NotAllowedError"))
        toast.error(
          "截图失败，请检查屏幕录制权限或使用 Win + Shift + S 后粘贴",
        );
    }
  }
  async function paste() {
    try {
      for (const clip of await navigator.clipboard.read()) {
        const mime = clip.types.find((t) => t.startsWith("image/"));
        if (mime) return openImage(await clip.getType(mime));
      }
      toast("剪贴板里没有图片");
    } catch {
      toast.error("无法读取剪贴板，请授权或按 Ctrl + V 粘贴");
    }
  }
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (document.querySelector('[role="dialog"],[role="alertdialog"]'))
        return;
      if (e.key === "Escape" && flight.current) cancel();
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement
      )
        return;
      if (e.key === "?") setHelp(true);
      if (e.ctrlKey || e.metaKey) {
        if (e.key.toLowerCase() === "o") {
          e.preventDefault();
          input.current?.click();
        }
        if (!native && e.shiftKey && e.key.toLowerCase() === "x") {
          e.preventDefault();
          void capture();
        }
      }
    }
    function pasted(e: ClipboardEvent) {
      const f = e.clipboardData?.files[0];
      if (f?.type.startsWith("image/")) {
        e.preventDefault();
        void openImage(f, "粘贴图片.png");
      }
    }
    document.addEventListener("keydown", key);
    document.addEventListener("paste", pasted);
    const events = native
      ? [
          listen("capture", capture),
          listen<boolean>("paused", (e) => {
            if (e.payload) {
              cancel();
              setStatus(undefined);
              setFailure("服务已暂停，请从系统托盘恢复");
            } else void check();
          }),
        ]
      : [];
    return () => {
      document.removeEventListener("keydown", key);
      document.removeEventListener("paste", pasted);
      events.forEach((p) => p.then((unlisten) => unlisten()));
    };
  }, [status, failure]);
  const loaded = !!status?.cpu_ready;
  return (
    <div
      className="app"
      onDragOver={(e) => {
        e.preventDefault();
        if (e.dataTransfer.types.includes("Files")) setDrag(true);
      }}
      onDragLeave={(e) => {
        if (!e.relatedTarget) setDrag(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setDrag(false);
        const file = e.dataTransfer.files[0];
        if (file) void openImage(file, file.name);
      }}
    >
      <header className="top" data-tauri-drag-region>
        <div className="brand" data-tauri-drag-region>
          <img src="/logo.svg" alt="" />
          Pixen
        </div>
        <nav>
          {pages.map(([label, Icon], i) => (
            <button
              key={label}
              aria-current={page === i ? "page" : undefined}
              onClick={() => setPage(i)}
            >
              <Icon />
              {label}
            </button>
          ))}
        </nav>
        <div className="spacer" data-tauri-drag-region />
        <button
          className="health"
          title={failure || "查看环境与设置"}
          onClick={() => setPage(2)}
        >
          <i className={loaded ? "online" : ""} />
          {loaded
            ? "本地引擎就绪"
            : failure
              ? "连接失败"
              : status
                ? "缺少 CPU 模型"
                : "加载引擎中"}
        </button>
        <Button
          size="icon-sm"
          variant="ghost"
          className="keys"
          aria-label="键盘快捷键"
          title="键盘快捷键 (?)"
          onClick={() => setHelp(true)}
        >
          <Keyboard />
        </Button>
        <WindowControls />
      </header>
      <input
        ref={input}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void openImage(file, file.name);
          e.target.value = "";
        }}
      />
      {failure && (
        <div className="warning">
          {failure}
          <Button size="sm" variant="outline" onClick={check}>
            <RefreshCw />
            重试
          </Button>
        </div>
      )}
      <main
        className={page === 0 ? "work" : "page"}
        style={page === 0 ? undefined : { display: "none" }}
      >
        <Workbook
          key={active?.url || "empty"}
          active={active}
          loading={!!job}
          cancel={cancel}
          clear={clear}
          error={error}
          dismiss={() => setError("")}
          choose={() => input.current?.click()}
          paste={paste}
          capture={capture}
          open={openImage}
          setTokens={setTokens}
          config={status?.config}
        />
      </main>
      {page === 1 && (
        <HistoryPage
          open={openImage}
          onDelete={(key) => {
            if (!key || key === active?.doc.image_id) clear();
          }}
          onBack={() => setPage(0)}
        />
      )}
      {page === 2 &&
        (status ? (
          <SettingsPage status={status} update={setStatus} />
        ) : (
          <main className="center flex-1">
            {failure || (
              <>
                <LoaderCircle className="animate-spin" />
                正在加载本地引擎…
              </>
            )}
          </main>
        ))}
      <footer className="statusline">
        <span>
          <Cpu />
          RapidOCR <b>·</b> CPU
        </span>
        <em />
        <span>
          <Clock3 />
          {active ? active.doc.elapsed_ms + " ms" : "— ms"}
        </span>
        <em />
        <span>
          <Layers3 />
          {tokens === undefined ? "—" : "≈ " + tokens} Tokens
        </span>
        {active?.cached && <span>缓存命中</span>}
        <div className="spacer" />
        <span>
          <ShieldCheck />
          本地处理，图片不上传
        </span>
      </footer>
      {drag && <div className="drop">松开以导入图片</div>}
      <Dialog open={help} onOpenChange={setHelp}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>键盘快捷键</DialogTitle>
            <DialogDescription>
              在工作台中快速导入和处理图片。
            </DialogDescription>
          </DialogHeader>
          {shortcuts.map(([text, key]) => (
            <div className="row" key={key}>
              {text}
              <kbd>{key}</kbd>
            </div>
          ))}
        </DialogContent>
      </Dialog>
      <Toaster position="bottom-center" richColors closeButton />
    </div>
  );
}
