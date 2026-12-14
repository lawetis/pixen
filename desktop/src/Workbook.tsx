import { useState, useEffect } from "react";
import {
  Image as ImageIcon,
  ScanText,
  Scan,
  Clipboard,
  Upload,
  LoaderCircle,
  Copy,
  Braces,
  TextAlignStart,
  ScanLine,
  FileText,
  Hash,
  ChevronDown,
  ArrowUp,
  ChevronsDownUp,
  X,
  RefreshCcw,
  TriangleAlert,
  Coins,
  Check,
  ArrowRight,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from "@/components/ui/dropdown-menu";
import { Artwork, ScanArt } from "./Artwork";
import { Viewer, type Selection } from "./Viewer";
import { api, type Doc, type Settings, type Output } from "./lib/api";
import { useLanguage, type MessageKey } from "./lib/language";
import { errorKey, preview, notice } from "./lib/feedback";

type Props = {
  active?: { url: string; doc: Doc };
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
  setTokens: (t?: number) => void;
};
export function Workbook({
  active,
  loading,
  error,
  cancel,
  dismiss,
  clear,
  choose,
  paste,
  capture,
  open,
  setTokens,
  config,
}: Props) {
  const { t, copy, kind, regionCount } = useLanguage();
  const samples = [
    ["terminal", t.sampleTerminal],
    ["dashboard", t.sampleDashboard],
    ["code", t.sampleCode],
  ];
  const tabs = [
    ["summary", t.summary, FileText],
    ["text", t.text, TextAlignStart],
    ["regions", t.regions, ScanLine],
    ["json", "JSON", Braces],
  ] as const;
  const hints: Record<string, string> = {
    summary: t.summaryHint,
    text: t.textHint,
    regions: t.regionsHint,
    json: t.jsonHint,
  };
  const doc = active?.doc;
  const [tab, setTab] = useState("summary"),
    [budget, setBudget] = useState("500"),
    [mode, setMode] = useState("compact");
  const [out, setOut] = useState<Output>(),
    [queryError, setQueryError] = useState<MessageKey>();
  const markdown = preview(out?.markdown ?? "", t, !!config?.mask);
  const [selected, setSelect] = useState<Selection>(),
    [hover, onHover] = useState("");
  const [input, setInput] = useState(""),
    [question, ask] = useState("");
  function select(s?: Selection) {
    setSelect(s);
    ask("");
    setInput("");
    setTab("summary");
  }
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (
        !e.defaultPrevented &&
        e.key === "Escape" &&
        !document.querySelector(
          '[role="menu"], [role="dialog"], [role="alertdialog"]',
        )
      )
        select();
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
  useEffect(() => {
    if (!doc || !config) return;
    const controller = new AbortController();
    setOut(undefined);
    setTokens();
    setQueryError(undefined);
    api<Output>(
      "/context/" + doc.image_id,
      "POST",
      {
        budget_tokens: Number(budget),
        mode,
        question,
        enhance: config.enhanced && !!question,
        ...(selected?.id
          ? { region_id: selected.id }
          : { bbox: selected?.bbox }),
      },
      controller.signal,
    )
      .then((r) => {
        setOut(r);
        setTokens(r.estimated_tokens);
      })
      .catch((e) => {
        if (!controller.signal.aborted) setQueryError(errorKey(e));
      });
    return () => controller.abort();
  }, [doc, question, budget, mode, selected, config]);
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
    <>
      <section className="panel source">
        <div className="panel-head">
          <h2>
            <ImageIcon />
            {t.source}
          </h2>
          <div className="spacer" />
          {doc && (
            <Button size="sm" variant="outline" onClick={choose}>
              <Upload />
              {t.import}
            </Button>
          )}
          <Button
            size="sm"
            variant="outline"
            onClick={capture}
            title={t.capture + " (Ctrl + Shift + X)"}
          >
            <Scan />
            {t.capture}
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={paste}
            title={t.paste + " (Ctrl + V)"}
          >
            <Clipboard />
            {t.paste}
          </Button>
        </div>
        <div className="canvas">
          {active ? (
            <Viewer
              doc={active.doc}
              url={active.url}
              selected={selected}
              select={select}
              hover={hover}
              onHover={onHover}
            />
          ) : (
            <div className="center uploader">
              <Artwork />
              <h1>{t.dropHere}</h1>
              <p>{t.formats}</p>
              <Button className="import" onClick={choose}>
                <Upload />
                {t.importImage}
                <kbd>Ctrl O</kbd>
              </Button>
            </div>
          )}
          {loading && (
            <div className="center loading">
              <LoaderCircle className="animate-spin" />
              <h3>{t.analyzing}</h3>
              <Button variant="outline" size="sm" onClick={cancel}>
                {t.cancelAnalysis}
              </Button>
            </div>
          )}
          {error && (
            <div className="center loading">
              <TriangleAlert />
              <h3>{error}</h3>
              <div className="flex gap-2">
                <Button size="sm" variant="outline" onClick={dismiss}>
                  {t.close}
                </Button>
                <Button size="sm" onClick={choose}>
                  <RefreshCcw />
                  {t.tryAgain}
                </Button>
              </div>
            </div>
          )}
        </div>
        <div className="samples">
          {doc ? (
            <>
              <ImageIcon size={17} />
              <strong className="truncate">{doc.name}</strong>
              <span>{doc.size.join(" × ")} px</span>
              <div className="spacer" />
              <Button
                variant="ghost"
                size="icon-sm"
                onClick={clear}
                title={t.removeImage}
              >
                <X />
              </Button>
            </>
          ) : (
            <>
              <span>{t.samples}</span>
              {samples.map(([key, label]) => (
                <button
                  className="sample"
                  key={key}
                  onClick={() => sample(key)}
                >
                  <img src={"/samples/" + key + ".png"} alt="" />
                  {label}
                </button>
              ))}
            </>
          )}
        </div>
      </section>
      <section className="panel results">
        <div className="panel-head">
          <h2>
            <ScanText />
            {t.context}
          </h2>
          <div className="spacer" />
          <Select value={budget} onValueChange={setBudget}>
            <SelectTrigger size="sm" aria-label={t.budget}>
              <Coins />
              <SelectValue />
            </SelectTrigger>
            <SelectContent position="popper">
              {[128, 250, 500, 1000, 2000, 4000].map((n) => (
                <SelectItem key={n} value={String(n)}>
                  {n} {t.tokens}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <Tabs value={tab} onValueChange={setTab}>
          <TabsList variant="line">
            {tabs.map(([key, label, Icon]) => (
              <TabsTrigger value={key} key={key}>
                <Icon />
                {label}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
        <div className="output">
          {loading ? (
            <div className="center waiting">
              <LoaderCircle className="animate-spin" />
              <h3>{t.extracting}</h3>
            </div>
          ) : !doc ? (
            <div className="center waiting">
              <ScanArt />
              <h3>{t.waiting}</h3>
              <p>{hints[tab]}</p>
            </div>
          ) : (
            <>
              {tab === "summary" && (
                <div className="summary">
                  <div className="row">
                    <span className="tag">{kind(doc.kind)}</span>
                    <span>{regionCount(doc.regions.length)}</span>
                    <div className="spacer" />
                    <button
                      onClick={() => copy(doc.image_id)}
                      title={t.imageId}
                    >
                      {doc.image_id.slice(0, 12)}… <Copy size={13} />
                    </button>
                  </div>
                  {selected && (
                    <button className="selection" onClick={() => select()}>
                      <ScanLine size={15} />
                      {selected.id || t.selection} · {selected.bbox.join(", ")}
                      <X size={14} />
                    </button>
                  )}
                  {question && (
                    <button
                      className="selection"
                      onClick={() => {
                        ask("");
                        setInput("");
                      }}
                    >
                      {t.queryTitle.replace("{query}", () => question)}
                      <X size={14} />
                    </button>
                  )}
                  {queryError ? (
                    <p className="warning">{t[queryError]}</p>
                  ) : !out ? (
                    <LoaderCircle className="animate-spin" />
                  ) : (
                    <>
                      {out.warnings?.map((w) => (
                        <p className="warning" key={w}>
                          {notice(w, t)}
                        </p>
                      ))}
                      <h3>
                        {question
                          ? config?.enhanced
                            ? t.results
                            : t.matches
                          : t.preview}
                      </h3>
                      {markdown
                        .split("\n")
                        .filter((x) => x && !x.startsWith("## "))
                        .map((line, i) => {
                          const parts = line.match(/^\[(r\d+)(.*?)\] (.*)$/);
                          if (!parts)
                            return (
                              <p className="inference" key={i}>
                                {line}
                              </p>
                            );
                          const r = doc.regions.find((r) => r.id === parts[1]);
                          return (
                            <button
                              key={i}
                              className={
                                "snippet " + (hover === r?.id ? "over" : "")
                              }
                              onMouseEnter={() => onHover(parts[1])}
                              onMouseLeave={() => onHover("")}
                              onClick={() => select(r)}
                            >
                              <small>{parts[1]}</small>
                              <span>
                                {line
                                  .slice(parts[1].length + 1)
                                  .replace(/^\] /, "")
                                  .replace(/(OCR:\d\.\d{2})\]/, "$1")}
                              </span>
                            </button>
                          );
                        })}
                      {out.truncated && (
                        <p className="warning">
                          {t.truncated.replace("{id}", out.next_region ?? "—")}
                        </p>
                      )}
                      {config?.mask && (
                        <p className="muted">{t.redactionHint}</p>
                      )}
                    </>
                  )}
                </div>
              )}
              {tab === "text" && (
                <pre>
                  {doc.regions.map((r) => r.text).join("\n") || t.emptyText}
                </pre>
              )}
              {tab === "json" && (
                <pre>
                  {JSON.stringify(
                    { ...doc, warnings: doc.warnings.map((w) => notice(w, t)) },
                    null,
                    2,
                  )}
                </pre>
              )}
              {tab === "regions" && (
                <div className="regions">
                  {doc.regions.length === 0
                    ? t.emptyRegions
                    : doc.regions.map((r) => (
                        <button
                          key={r.id}
                          className={hover === r.id ? "over" : ""}
                          onMouseEnter={() => onHover(r.id)}
                          onMouseLeave={() => onHover("")}
                          onClick={() => select(r)}
                        >
                          <div className="row">
                            <small>{r.id}</small>
                            {kind(r.role)}
                            <div className="spacer" />
                            OCR {r.ocr_score.toFixed(2)}{" "}
                            <ArrowRight size={14} />
                          </div>
                          <strong>{r.text}</strong>
                          <p>[{r.bbox.join(", ")}]</p>
                        </button>
                      ))}
                </div>
              )}
            </>
          )}
        </div>
        {tab === "summary" && doc && !loading && (
          <form
            className="query"
            onSubmit={(e) => {
              e.preventDefault();
              ask(input.trim());
            }}
          >
            <Input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={config?.enhanced ? t.ask : t.find}
              maxLength={2000}
            />
            <Button size="icon-xs" type="submit" title={t.query}>
              <ArrowUp />
            </Button>
          </form>
        )}
        <div className="copybar">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="sm">
                <ChevronsDownUp />
                {mode === "compact" ? t.compact : t.standard}
                <ChevronDown />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              {[
                ["compact", t.compactHint],
                ["standard", t.standardHint],
              ].map(([key, label]) => (
                <DropdownMenuItem key={key} onSelect={() => setMode(key)}>
                  {label}
                  {mode === key && <Check />}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
          <div className="spacer" />
          <Button
            variant="outline"
            disabled={!doc || loading}
            title={t.imageId}
            size="icon"
            onClick={() => doc && copy(doc.image_id)}
          >
            <Hash />
          </Button>
          <Button
            variant="outline"
            disabled={!out?.markdown || loading}
            title={t.copySummary}
            onClick={() => out && copy(markdown)}
          >
            <Copy />
            {t.copyMarkdown}
          </Button>
        </div>
      </section>
    </>
  );
}
