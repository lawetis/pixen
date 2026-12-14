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
  reset,
  screenshot,
} from "./lib/api";
import { Workbook } from "./Workbook";
import { HistoryPage, SettingsPage } from "./Pages";

import { useLanguage, type MessageKey } from "./lib/language";
import { errorKey, ServiceError } from "./lib/feedback";
type Active = { doc: Doc; url: string; cached: boolean };
function WindowControls() {
  const { t } = useLanguage();
  if (!native) return null;
  const win = getCurrentWindow();
  return (
    <div className="window-controls">
      <button title={t.minimize} onClick={() => win.minimize()}>
        <Minus />
      </button>
      <button title={t.maximize} onClick={() => win.toggleMaximize()}>
        <Square size={13} />
      </button>
      <button title={t.close} onClick={() => win.close()}>
        <X />
      </button>
    </div>
  );
}

export default function App() {
  const { t } = useLanguage();
  const pages = [
    [t.workspace, PanelsTopLeft],
    [t.history, History],
    [t.settings, Settings2],
  ] as const;
  const shortcuts = [
    [t.importImage, "Ctrl + O"],
    [t.pasteImage, "Ctrl + V"],
    [t.capture, "Ctrl + Shift + X"],
    [t.escapeHint, "Esc"],
    [t.showHelp, "?"],
  ];
  const [page, setPage] = useState(0),
    [help, setHelp] = useState(false),
    [drag, setDrag] = useState(false);
  const [active, setActive] = useState<Active>(),
    [job, setJob] = useState(""),
    [status, setStatus] = useState<Status>(),
    [failureKey, setFailure] = useState<MessageKey>();
  const failure = failureKey ? t[failureKey] : "";
  const [tokens, setTokens] = useState<number>();
  const input = useRef<HTMLInputElement>(null),
    flight = useRef("");
  const [error, setError] = useState<MessageKey>();
  async function check() {
    reset();
    setFailure(undefined);
    try {
      setStatus(await api<Status>("/status"));
    } catch (e) {
      setStatus(undefined);
      setFailure(errorKey(e));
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
    toast(t.cancelled);
  }
  function clear() {
    setActive(undefined);
    setTokens(undefined);
    setError(undefined);
  }
  async function openImage(file: Blob | string, name?: string) {
    if (flight.current) return;
    if (!status?.cpu_ready) {
      toast.error(failure || t.notReady);
      return;
    }
    const id = crypto.randomUUID();
    flight.current = id;
    setJob(id);
    setPage(0);
    setError(undefined);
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
        if (file.size > 25 * 1024 ** 2) throw new ServiceError("tooLarge");
        blob = file;
        const result = await api<{ document: Doc; cached: boolean }>(
          "/import/" + id + "?name=" + encodeURIComponent(name || t.pasteFile),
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
      if (flight.current === id) setError(errorKey(e));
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
      await openImage(await screenshot(), t.captureFile);
    } catch (e) {
      if (!(e instanceof DOMException && e.name === "NotAllowedError"))
        toast.error(t.captureError);
    }
  }
  async function paste() {
    try {
      for (const clip of await navigator.clipboard.read()) {
        const mime = clip.types.find((t) => t.startsWith("image/"));
        if (mime) return openImage(await clip.getType(mime));
      }
      toast(t.noClipboard);
    } catch {
      toast.error(t.pasteError);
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
        void openImage(f, t.pasteFile);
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
              setFailure("paused");
            } else void check();
          }),
        ]
      : [];
    return () => {
      document.removeEventListener("keydown", key);
      document.removeEventListener("paste", pasted);
      events.forEach((p) => p.then((unlisten) => unlisten()));
    };
  }, [status, failure, t]);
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
          title={failure || t.checkSettings}
          onClick={() => setPage(2)}
        >
          <i className={loaded ? "online" : ""} />
          {loaded
            ? t.ready
            : failure
              ? t.offline
              : status
                ? t.missing
                : t.loading}
        </button>
        <Button
          size="icon-sm"
          variant="ghost"
          className="keys"
          aria-label={t.shortcuts}
          title={t.shortcuts + " (?)"}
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
            {t.retry}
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
          error={error ? t[error] : ""}
          dismiss={() => setError(undefined)}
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
      {page === 2 && <SettingsPage status={status} update={setStatus} />}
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
          {tokens === undefined ? "—" : "≈ " + tokens} {t.tokens}
        </span>
        {active?.cached && <span>{t.cacheHit}</span>}
        <div className="spacer" />
        <span>
          <ShieldCheck />
          {t.localOnly}
        </span>
      </footer>
      {drag && <div className="drop">{t.release}</div>}
      <Dialog open={help} onOpenChange={setHelp}>
        <DialogContent className="max-w-sm" closeLabel={t.close}>
          <DialogHeader>
            <DialogTitle>{t.shortcuts}</DialogTitle>
            <DialogDescription>{t.shortcutHelp}</DialogDescription>
          </DialogHeader>
          {shortcuts.map(([text, key]) => (
            <div className="row" key={key}>
              {text}
              <kbd>{key}</kbd>
            </div>
          ))}
        </DialogContent>
      </Dialog>
      <Toaster
        position="bottom-center"
        richColors
        closeButton
        toastOptions={{ closeButtonAriaLabel: t.close }}
        containerAriaLabel={t.notifications}
      />
    </div>
  );
}
