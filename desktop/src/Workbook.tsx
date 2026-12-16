import { useState, useCallback, lazy, Suspense } from "react";
import {
  ArrowLeft,
  ArrowUpRight,
  Clipboard,
  CodeXml,
  LayoutDashboard,
  LoaderCircle,
  Scan,
  ShieldCheck,
  Terminal,
  TriangleAlert,
  Upload,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Artwork, Folder } from "./Artwork";
import { Viewer, type Selection } from "./Viewer";
import type { Doc, Settings } from "./lib/api";
import { useLanguage } from "./lib/language";

// Defer the inspector and its formatting controls until an image is open.
const Results = lazy(() => import("./Results"));

type Props = {
  active?: { url: string; doc: Doc; cached: boolean };
  visible: boolean;
  loading: boolean;
  error: string;
  config?: Settings;
  cancel: () => void;
  dismiss: () => void;
  clear: () => void;
  choose: () => void;
  paste: () => void;
  capture: () => void;
  open: (b: Blob, name: string) => void;
};

function Sources({
  choose,
  capture,
  paste,
  active,
}: Pick<Props, "choose" | "capture" | "paste" | "active">) {
  const { t } = useLanguage();
  const label = active ? t.replace : t.importImage;
  return (
    <div className="actions">
      <Button
        variant={active ? "outline" : "default"}
        title={label + " (Ctrl + O)"}
        aria-label={label}
        onClick={choose}
      >
        <Upload />
        <span>{label}</span>
      </Button>
      <Button
        variant="outline"
        title={t.pasteImage + " (Ctrl + V)"}
        aria-label={t.pasteImage}
        onClick={paste}
      >
        <Clipboard />
        <span>{t.paste}</span>
      </Button>
      <Button
        variant="outline"
        title={t.capture + " (Ctrl + Shift + X)"}
        aria-label={t.capture}
        onClick={capture}
      >
        <Scan />
        <span>{t.capture}</span>
      </Button>
    </div>
  );
}

function Start({
  open,
  choose,
  capture,
  paste,
}: Pick<Props, "open" | "choose" | "paste" | "capture">) {
  const { t } = useLanguage();
  const samples = [
    ["terminal", t.sampleTerminal, Terminal],
    ["dashboard", t.sampleDashboard, LayoutDashboard],
    ["code", t.sampleCode, CodeXml],
  ] as const;
  async function sample(key: string) {
    try {
      const resp = await fetch("/samples/" + key + ".png");
      if (!resp.ok) throw Error();
      open(await resp.blob(), key + ".png");
    } catch {
      toast.error(t.sampleError);
    }
  }
  return (
    <div className="page">
      <div className="wrap home">
        <div className="page-head">
          <div>
            <h1>{t.workspace}</h1>
            <p>{t.workspaceHint}</p>
          </div>
          <div className="private">
            <ShieldCheck />
            {t.localOnly}
          </div>
        </div>
        <section className="uploader center">
          <div className="backdrop">
            <Artwork />
          </div>
          <button
            className="drop-target"
            onClick={choose}
            aria-label={t.dropHere}
          >
            <Folder />
            <strong>{t.dropHere}</strong>
            <span>{t.formats}</span>
          </button>
          <Sources choose={choose} capture={capture} paste={paste} />
        </section>
        <section className="samples">
          <h2>{t.samples}</h2>
          <div>
            {samples.map(([key, label, Icon]) => (
              <button
                className={"sample " + key}
                key={key}
                onClick={() => sample(key)}
              >
                <div className="preview">
                  <img
                    src={"/samples/" + key + ".png"}
                    alt=""
                    draggable={false}
                  />
                </div>
                <span>
                  <Icon />
                  {label}
                  <ArrowUpRight />
                </span>
              </button>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}

export function Workbook(props: Props) {
  const {
    active,
    loading,
    error,
    choose,
    cancel,
    clear,
    dismiss,
    visible,
    config,
  } = props;
  const { t, kind, regionCount } = useLanguage();
  const [selected, setSelected] = useState<Selection>();
  const [hover, onHover] = useState("");
  const [tab, setTab] = useState("summary");
  const [query, setQuery] = useState({ input: "", question: "" });
  const locate = useCallback((value?: Selection) => {
    setQuery({ input: "", question: "" });
    setSelected(value);
    onHover("");
  }, []);
  const select = useCallback(
    (value?: Selection) => {
      locate(value);
      setTab("summary");
    },
    [locate],
  );
  const blocked = loading || !!error;
  return (
    <>
      <div className="workspace" inert={blocked}>
        {!active ? (
          <Start {...props} />
        ) : (
          <>
            <header className="filebar">
              <Button
                size="icon"
                variant="outline"
                title={t.removeImage}
                aria-label={t.removeImage}
                onClick={clear}
              >
                <ArrowLeft />
              </Button>
              <div className="filename">
                <h2 className="truncate" title={active.doc.name}>
                  {active.doc.name}
                </h2>
                <p>
                  {active.doc.size.join(" × ")} px · {kind(active.doc.kind)} ·{" "}
                  {regionCount(active.doc.regions.length)}
                </p>
              </div>
              <Sources {...props} />
            </header>
            <div className="inspect">
              <section className="source panel" aria-label={t.details}>
                <Viewer
                  doc={active.doc}
                  url={active.url}
                  selected={selected}
                  select={select}
                  hover={hover}
                  onHover={onHover}
                />
                <div className="metrics">
                  <ShieldCheck />
                  RapidOCR · CPU
                  <span>{active.doc.elapsed_ms} ms</span>
                  {active.cached && <b>{t.cacheHit}</b>}
                </div>
              </section>
              <Suspense
                fallback={
                  <div className="panel center">
                    <LoaderCircle
                      className="animate-spin"
                      role="status"
                      aria-label={t.reading}
                    />
                  </div>
                }
              >
                <Results
                  doc={active.doc}
                  query={query}
                  setQuery={setQuery}
                  locate={locate}
                  tab={tab}
                  setTab={setTab}
                  visible={visible && !blocked}
                  config={config}
                  selected={selected}
                  select={select}
                  hover={hover}
                  onHover={onHover}
                />
              </Suspense>
            </div>
          </>
        )}
      </div>
      {blocked && (
        <div
          className="loading center"
          onKeyDown={(e) => {
            if (error && e.key === "Escape") dismiss();
          }}
        >
          {loading ? (
            <>
              <LoaderCircle className="animate-spin" />
              <h3 role="status">{t.analyzing}</h3>
              <Button variant="outline" onClick={cancel} autoFocus>
                {t.cancelAnalysis}
              </Button>
            </>
          ) : (
            <>
              <TriangleAlert />
              <h3 role="alert">{error}</h3>
              <div className="flex gap-2">
                <Button variant="outline" onClick={dismiss} autoFocus>
                  {t.close}
                </Button>
                <Button onClick={choose}>
                  <Upload />
                  {t.tryAgain}
                </Button>
              </div>
            </>
          )}
        </div>
      )}
    </>
  );
}
