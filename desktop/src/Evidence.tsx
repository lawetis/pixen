import { useEffect, useMemo, useState } from "react";
import {
  ArrowRight,
  Copy,
  FileSearch,
  LoaderCircle,
  MapPin,
  Search,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from "@/components/ui/select";
import { TabsContent } from "@/components/ui/tabs";
import { api, type Doc, type Box, type Settings } from "./lib/api";
import { errorKey } from "./lib/feedback";
import { useLanguage, type MessageKey } from "./lib/language";
import type { Selection } from "./Viewer";

type Packet = {
  image_id: string;
  status: "ok" | "unknown" | "partial";
  ocr: [string, Box, string][];
  unknowns?: string[];
  truncated?: boolean;
  redacted?: boolean;
  est: number;
};

type Props = {
  doc: Doc;
  active: boolean;
  config?: Settings;
  hover: string;
  onHover: (id: string) => void;
  locate: (selection?: Selection) => void;
  selected?: Selection;
};

export function TokenBudget({
  budget,
  setBudget,
  extended = false,
}: {
  budget: string;
  setBudget: (value: string) => void;
  extended?: boolean;
}) {
  const { t } = useLanguage();
  return (
    <Select value={budget} onValueChange={setBudget}>
      <SelectTrigger size="sm" aria-label={t.budget} title={t.budget}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent position="popper">
        {[128, 250, 500, 1000, 2000, ...(extended ? [4000] : [])].map((n) => (
          <SelectItem key={n} value={String(n)}>
            {n} {t.tokens}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

// Same estimate as pixen.render.estimate, for unformatted OCR and matching lines.
function plainTokens(text: string) {
  let quarters = 0;
  for (const ch of text) quarters += ch.charCodeAt(0) < 128 ? 1 : 4;
  return Math.ceil(quarters / 4);
}

export function Evidence({
  doc,
  active,
  config,
  hover,
  onHover,
  locate,
  selected,
}: Props) {
  const { t, copy, regionCount } = useLanguage();
  const [input, setInput] = useState("");
  const [budget, setBudget] = useState("500");
  const [query, setQuery] = useState("");
  const [retry, reload] = useState(0);
  const [response, setResponse] = useState<{
    key: string;
    packet?: Packet;
    error?: MessageKey;
  }>();
  const full = useMemo(
    () => plainTokens(doc.regions.map((r) => r.text).join("\n")),
    [doc],
  );
  const ready = !!config;
  const key = JSON.stringify([
    doc.image_id,
    query,
    budget,
    config?.mask,
    retry,
  ]);
  const current = ready && response?.key === key ? response : undefined;
  const packet = current?.packet;
  useEffect(() => {
    if (!active || !ready) return;
    const ctrl = new AbortController();
    api<Packet>(
      "/evidence/" + doc.image_id,
      "POST",
      { question: query, budget_tokens: Number(budget) },
      ctrl.signal,
    )
      .then((packet) => {
        if (!ctrl.signal.aborted) setResponse({ key, packet });
      })
      .catch((error) => {
        if (!ctrl.signal.aborted) setResponse({ key, error: errorKey(error) });
      });
    return () => ctrl.abort();
  }, [doc.image_id, key, query, budget, active, ready]);

  function submit(value: string) {
    setInput(value);
    setQuery(value.trim());
    locate();
    onHover("");
  }
  const stale = input.trim() !== query;
  // Use the displayed, already masked rows. Never silently discard a warning.
  const matchText =
    query && packet?.status === "ok" && !packet.truncated
      ? packet.ocr.map(([, , text]) => text).join("\n")
      : "";
  const reasons = packet?.unknowns ?? [];
  const note = packet?.truncated
    ? t.evidenceTruncated
    : reasons.includes("clipped")
      ? t.evidenceClipped
      : reasons.includes("low_confidence")
        ? t.evidenceUncertain
        : packet?.status === "unknown"
          ? doc.regions.length
            ? t.noMatch
            : t.emptyText
          : packet?.status === "partial"
            ? t.evidencePartial
            : "";
  if (!active) return null;
  return (
    <TabsContent value="evidence" className="evidence-pane">
      <div className="tools">
        <form
          className="query"
          onSubmit={(e) => {
            e.preventDefault();
            submit(input);
          }}
        >
          <Search />
          <Input
            aria-label={t.evidenceQuestion}
            placeholder={t.evidenceQuestion}
            value={input}
            maxLength={2000}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.preventDefault();
                submit("");
              }
            }}
          />
          {(input || query) && (
            <Button
              size="icon-xs"
              variant="ghost"
              type="button"
              title={t.resetSearch}
              onClick={() => submit("")}
            >
              <X />
            </Button>
          )}
          <Button
            size="icon-xs"
            type="submit"
            title={t.query}
            disabled={!stale}
          >
            <ArrowRight />
          </Button>
        </form>
        {!query && !input && doc.kind === "terminal" && (
          <button
            className="example-query"
            onClick={() => submit(t.portQuestion)}
          >
            <FileSearch />
            {t.portQuestion}
          </button>
        )}
        <div className="result-title">
          <h3>{query ? t.matches : t.evidenceIndex}</h3>
          <TokenBudget budget={budget} setBudget={setBudget} />
        </div>
      </div>
      <div className="output" key={key}>
        {!ready ? (
          <p className="muted">{t.notReady}</p>
        ) : current?.error ? (
          <div className="warning" role="alert">
            {t[current.error]}
            <Button
              size="sm"
              variant="outline"
              onClick={() => reload((n) => n + 1)}
            >
              {t.retry}
            </Button>
          </div>
        ) : !packet ? (
          <LoaderCircle className="animate-spin" aria-label={t.reading} />
        ) : (
          <>
            <div className="evidence-state" role="status">
              <span className={packet.status === "ok" ? "tag" : "tag partial"}>
                {packet.status === "ok"
                  ? t.evidenceFound
                  : packet.status === "unknown"
                    ? t.unknown
                    : t.partial}
              </span>
              <span>{regionCount(packet.ocr.length)}</span>
            </div>
            {note && <p className="warning">{note}</p>}
            {packet.ocr.map(([id, bbox, text]) => (
              <button
                key={id}
                className={"evidence-row " + (hover === id ? "over" : "")}
                aria-pressed={selected?.id === id}
                title={t.locate}
                onMouseEnter={() => onHover(id)}
                onMouseLeave={() => onHover("")}
                onClick={() =>
                  locate(selected?.id === id ? undefined : { id, bbox })
                }
              >
                <small>{id}</small>
                <span>
                  {text}
                  <code>[{bbox.join(", ")}]</code>
                </span>
                <MapPin />
              </button>
            ))}
            {matchText && (
              <Button
                variant="outline"
                size="sm"
                className="mt-3"
                disabled={stale}
                onClick={() => copy(matchText)}
              >
                <Copy />
                {t.copyMatches} · ≈ {plainTokens(matchText)} {t.tokens}
              </Button>
            )}
            {packet.ocr.length > 0 && <p className="muted">{t.evidenceHint}</p>}
          </>
        )}
      </div>
      {config?.mask && <p className="mask">{t.redactionHint}</p>}
      <div className="copybar">
        <div className="cost">
          <strong>
            JSON ≈ {packet?.est ?? "—"} {t.tokens}
          </strong>
          <span>
            OCR ≈ {full} {t.tokens}
          </span>
        </div>
        <div className="spacer" />
        <Button
          disabled={!packet || stale || !packet.ocr.length}
          onClick={() => packet && copy(JSON.stringify(packet))}
        >
          <Copy />
          {t.copyEvidence}
        </Button>
      </div>
    </TabsContent>
  );
}
