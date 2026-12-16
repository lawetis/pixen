import { useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  Braces,
  Check,
  ChevronDown,
  Copy,
  FileText,
  FileSearch,
  Hash,
  LoaderCircle,
  ScanLine,
  Search,
  TextAlignStart,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Evidence, TokenBudget } from "./Evidence";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from "@/components/ui/dropdown-menu";
import { api, type Doc, type Settings, type Output } from "./lib/api";
import { useLanguage, type MessageKey } from "./lib/language";
import { errorKey, preview, notice } from "./lib/feedback";
import type { Selection } from "./Viewer";

type Query = { input: string; question: string };
type Props = {
  query: Query;
  setQuery: (query: Query) => void;
  doc: Doc;
  visible: boolean;
  config?: Settings;
  tab: string;
  setTab: (value: string) => void;
  selected?: Selection;
  select: (s?: Selection) => void;
  locate: (s?: Selection) => void;
  hover: string;
  onHover: (id: string) => void;
};

function Summary({
  doc,
  markdown,
  hover,
  onHover,
  select,
}: Pick<Props, "doc" | "hover" | "onHover" | "select"> & { markdown: string }) {
  const { t, copy } = useLanguage();
  const byId = new Map(doc.regions.map((r) => [r.id, r]));
  return markdown.split("\n").map((line, i) => {
    if (!line || line.startsWith("## ")) return null;
    const parts = line.match(/^\[(r\d+)(?: (\[.*?\] OCR:[\d.]+))?\] (.*)$/);
    const region = parts && byId.get(parts[1]);
    if (!region || !parts)
      return (
        <p key={i} className="inference">
          {line}
        </p>
      );
    const [, id, meta, text] = parts;
    return (
      <div
        className={"snippet " + (hover === id ? "over" : "")}
        key={i}
        onMouseEnter={() => onHover(id)}
        onMouseLeave={() => onHover("")}
      >
        <button onClick={() => select(region)} title={t.selectRegion}>
          <small>{id}</small>
          <span>
            {text}
            {meta && <code>{meta}</code>}
          </span>
        </button>
        <Button
          variant="ghost"
          size="icon-sm"
          title={t.copyLine}
          aria-label={t.copyLine + " " + id}
          onClick={() => copy(text)}
        >
          <Copy />
        </Button>
      </div>
    );
  });
}

export default function Results({
  query: { input, question },
  setQuery,
  doc,
  visible,
  config,
  tab,
  setTab,
  selected,
  select,
  locate,
  hover,
  onHover,
}: Props) {
  const { t, copy, kind, regionCount } = useLanguage();
  const tabs = [
    ["summary", t.summary, FileText],
    ["evidence", t.evidence, FileSearch],
    ["text", t.text, TextAlignStart],
    ["regions", t.regions, ScanLine],
    ["json", "JSON", Braces],
  ] as const;
  const [budget, setBudget] = useState("500");
  const [mode, setMode] = useState("compact");
  const [out, setOut] = useState<Output>();
  const [queryError, setQueryError] = useState<MessageKey>();
  const [retry, setRetry] = useState(0);
  // Literal search is local. A model question requires explicit submission.
  useEffect(() => {
    const value = input.trim();
    if (config?.enhanced || value === question) return;
    const timer = setTimeout(() => setQuery({ input, question: value }), 200);
    return () => clearTimeout(timer);
  }, [input, question, config?.enhanced, setQuery]);
  const search = useRef<HTMLInputElement>(null);
  const summary = tab === "summary";
  const evidence = tab === "evidence";
  const prompt = config?.enhanced ? t.ask : t.find;
  function resetQuery() {
    setQuery({ input: "", question: "" });
  }
  useEffect(() => {
    if (!visible) return;
    function keys(e: KeyboardEvent) {
      if (
        e.defaultPrevented ||
        document.querySelector(
          '[role="menu"],[role="dialog"],[role="alertdialog"],[role="listbox"]',
        )
      )
        return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "f") {
        e.preventDefault();
        setTab("summary");
        requestAnimationFrame(() => search.current?.select());
      }
      if (e.key === "Escape") {
        if (summary && (input || question)) resetQuery();
        else if (selected) {
          if (evidence) locate();
          else select();
        }
      }
    }
    window.addEventListener("keydown", keys);
    return () => window.removeEventListener("keydown", keys);
  }, [
    visible,
    summary,
    input,
    question,
    selected,
    select,
    setTab,
    evidence,
    locate,
  ]);

  useEffect(() => {
    setOut(undefined);
    setQueryError(undefined);
    if (!config || !summary) return;
    const controller = new AbortController();
    api<Output>(
      "/context/" + doc.image_id,
      "POST",
      {
        budget_tokens: Number(budget),
        mode,
        question,
        literal: !config.enhanced,
        enhance: config.enhanced && !!question,
        ...(selected?.id
          ? { region_id: selected.id }
          : { bbox: selected?.bbox }),
      },
      controller.signal,
    )
      .then((r) => {
        if (!controller.signal.aborted) setOut(r);
      })
      .catch((e) => {
        if (!controller.signal.aborted) setQueryError(errorKey(e));
      });
    return () => controller.abort();
  }, [doc, question, budget, mode, selected, config, retry, summary]);

  // The Evidence tab copies its own masked packet. Raw tabs are unredacted.
  function content(): [string, string] {
    switch (tab) {
      case "text":
        return [t.copyText, doc.regions.map((r) => r.text).join("\n")];
      case "json":
        return [t.copyJson, JSON.stringify(doc, null, 2)];
      case "regions":
        return [
          t.copyRegions,
          doc.regions.length ? JSON.stringify(doc.regions, null, 2) : "",
        ];
      default:
        return [
          t.copyMarkdown,
          preview(out?.markdown ?? "", t, !!config?.mask),
        ];
    }
  }
  const [label, value] = content();
  // Do not copy placeholder messages or results for a stale search.
  const canCopy =
    !!value &&
    (!summary || (!!config && input.trim() === question && /^\[/m.test(value)));

  return (
    <section className="panel results">
      <Tabs
        value={tab}
        onValueChange={(value) => {
          onHover("");
          setTab(value);
        }}
      >
        <TabsList variant="line">
          {tabs.map(([key, name, Icon]) => (
            <TabsTrigger key={key} value={key}>
              <Icon />
              {name}
            </TabsTrigger>
          ))}
        </TabsList>
        {summary && (
          <div className="tools">
            <form
              className="query"
              role="search"
              onSubmit={(e) => {
                e.preventDefault();
                setQuery({ input, question: input.trim() });
              }}
            >
              <Search />
              <Input
                ref={search}
                value={input}
                onChange={(e) => {
                  const value = e.target.value;
                  setQuery({
                    input: value,
                    question: value.trim() ? question : "",
                  });
                }}
                placeholder={prompt}
                aria-label={prompt}
                maxLength={2000}
              />
              {(input || question) && (
                <Button
                  size="icon-xs"
                  type="button"
                  title={t.resetSearch}
                  variant="ghost"
                  onClick={resetQuery}
                >
                  <X />
                </Button>
              )}
              <Button
                size="icon-xs"
                type="submit"
                title={t.query}
                disabled={!input.trim()}
              >
                <ArrowRight />
              </Button>
            </form>
            {selected && (
              <button
                className="selection"
                onClick={() => select()}
                title={t.resetSelection}
              >
                <ScanLine size={15} />
                {selected.id || t.selection} · {selected.bbox.join(", ")}{" "}
                <X size={14} />
              </button>
            )}
          </div>
        )}
        <Evidence
          doc={doc}
          config={config}
          active={evidence}
          hover={hover}
          onHover={onHover}
          locate={locate}
          selected={selected}
        />
        {!evidence && (
          <TabsContent value={tab} className="output" key={tab}>
            {summary && (
              <div className="summary">
                <div className="result-title">
                  <h3>
                    {question
                      ? config?.enhanced
                        ? t.results
                        : t.matches
                      : t.preview}
                  </h3>
                  <TokenBudget budget={budget} setBudget={setBudget} extended />
                </div>
                {queryError ? (
                  <div className="warning" role="alert">
                    {t[queryError]}
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setRetry((r) => r + 1)}
                    >
                      {t.retry}
                    </Button>
                  </div>
                ) : !config ? (
                  <p className="muted">{t.notReady}</p>
                ) : !out ? (
                  <LoaderCircle className="animate-spin" />
                ) : (
                  <>
                    {out.warnings?.map((w) =>
                      notice(w, t) === t.emptyText ? null : (
                        <p className="warning" key={w}>
                          {notice(w, t)}
                        </p>
                      ),
                    )}
                    <Summary
                      doc={doc}
                      markdown={value}
                      select={select}
                      hover={hover}
                      onHover={onHover}
                    />
                    {out.truncated && (
                      <p className="warning">
                        {t.truncated.replace("{id}", out.next_region ?? "—")}
                      </p>
                    )}
                  </>
                )}
              </div>
            )}
            {tab === "text" && <pre>{value || t.emptyText}</pre>}
            {tab === "json" && <pre>{value}</pre>}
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
                          OCR {r.ocr_score.toFixed(2)}
                          <ArrowRight size={14} />
                        </div>
                        <strong>{r.text}</strong>
                        <code>[{r.bbox.join(", ")}]</code>
                      </button>
                    ))}
              </div>
            )}
          </TabsContent>
        )}
      </Tabs>
      {!evidence && (
        <>
          {config?.mask && (
            <p className="mask">{summary ? t.redactionHint : t.rawHint}</p>
          )}
          <div className="copybar">
            {summary ? (
              <div className="mode">
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="ghost" size="sm">
                      {mode === "compact" ? t.compact : t.standard}
                      <ChevronDown />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start">
                    {[
                      ["compact", t.compactHint],
                      ["standard", t.standardHint],
                    ].map(([key, name]) => (
                      <DropdownMenuItem key={key} onSelect={() => setMode(key)}>
                        {name}
                        {mode === key && <Check />}
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>
                {out && (
                  <span>
                    ≈ {out.estimated_tokens} {t.tokens}
                  </span>
                )}
              </div>
            ) : (
              <span>{regionCount(doc.regions.length)}</span>
            )}
            <div className="spacer" />
            <Button
              variant="outline"
              title={t.imageId}
              aria-label={t.imageId}
              size="icon"
              onClick={() => copy(doc.image_id)}
            >
              <Hash />
            </Button>
            <Button
              disabled={!canCopy}
              title={summary ? t.copySummary : label}
              onClick={() => copy(value)}
            >
              <Copy />
              {label}
            </Button>
          </div>
        </>
      )}
    </section>
  );
}
