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
import {
  api,
  type Doc,
  type Settings,
  type Output,
  copy,
  labels,
  message,
} from "./lib/api";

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
const samples = [
  ["terminal", "终端日志"],
  ["dashboard", "网页界面"],
  ["code", "代码片段"],
];
const tabs = [
  ["summary", "摘要", FileText],
  ["text", "文本", TextAlignStart],
  ["regions", "区域", ScanLine],
  ["json", "JSON", Braces],
] as const;
const hints: Record<string, string> = {
  summary: "导入图片后，这里将显示解析结果",
  text: "导入图片后，查看按阅读顺序排列的原文",
  regions: "导入图片后，查看文字坐标和识别分数",
  json: "导入图片后，查看完整的结构化数据",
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
  const doc = active?.doc;
  const [tab, setTab] = useState("summary"),
    [budget, setBudget] = useState("500"),
    [mode, setMode] = useState("compact");
  const [out, setOut] = useState<Output>(),
    [queryError, setQueryError] = useState("");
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
      if (e.key === "Escape") select();
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
  useEffect(() => {
    if (!doc || !config) return;
    const controller = new AbortController();
    setOut(undefined);
    setTokens();
    setQueryError("");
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
        if (!controller.signal.aborted) setQueryError(message(e));
      });
    return () => controller.abort();
  }, [doc, question, budget, mode, selected, config]);
  async function sample(key: string) {
    try {
      const resp = await fetch("/samples/" + key + ".png");
      if (!resp.ok) throw Error();
      open(await resp.blob(), key + ".png");
    } catch {
      toast.error("无法载入示例");
    }
  }
  return (
    <>
      <section className="panel source">
        <div className="panel-head">
          <h2>
            <ImageIcon />
            图像输入
          </h2>
          <div className="spacer" />
          {doc && (
            <Button size="sm" variant="outline" onClick={choose}>
              <Upload />
              导入
            </Button>
          )}
          <Button
            size="sm"
            variant="outline"
            onClick={capture}
            title="截图 (Ctrl + Shift + X)"
          >
            <Scan />
            截图
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={paste}
            title="粘贴 (Ctrl + V)"
          >
            <Clipboard />
            粘贴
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
              <h1>拖放图片到这里</h1>
              <p>支持 PNG、JPG、WebP，最大 25 MiB</p>
              <Button className="import" onClick={choose}>
                <Upload />
                导入图片<kbd>Ctrl O</kbd>
              </Button>
            </div>
          )}
          {loading && (
            <div className="center loading">
              <LoaderCircle className="animate-spin" />
              <h3>正在本地解析…</h3>
              <Button variant="outline" size="sm" onClick={cancel}>
                取消解析
              </Button>
            </div>
          )}
          {error && (
            <div className="center loading">
              <TriangleAlert />
              <h3>{error}</h3>
              <div className="flex gap-2">
                <Button size="sm" variant="outline" onClick={dismiss}>
                  关闭
                </Button>
                <Button size="sm" onClick={choose}>
                  <RefreshCcw />
                  重新导入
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
                title="移出工作台"
              >
                <X />
              </Button>
            </>
          ) : (
            <>
              <span>试用示例</span>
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
            视觉上下文
          </h2>
          <div className="spacer" />
          <Select value={budget} onValueChange={setBudget}>
            <SelectTrigger size="sm" aria-label="Token 预算">
              <Coins />
              <SelectValue />
            </SelectTrigger>
            <SelectContent position="popper">
              {[128, 250, 500, 1000, 2000, 4000].map((n) => (
                <SelectItem key={n} value={String(n)}>
                  {n} Tokens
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
              <h3>正在提取视觉上下文</h3>
            </div>
          ) : !doc ? (
            <div className="center waiting">
              <ScanArt />
              <h3>等待解析</h3>
              <p>{hints[tab]}</p>
            </div>
          ) : (
            <>
              {tab === "summary" && (
                <div className="summary">
                  <div className="row">
                    <span className="tag">{labels[doc.kind]}</span>
                    <span>{doc.regions.length} 个文字区域</span>
                    <div className="spacer" />
                    <button
                      onClick={() => copy(doc.image_id)}
                      title="复制 image_id"
                    >
                      {doc.image_id.slice(0, 12)}… <Copy size={13} />
                    </button>
                  </div>
                  {selected && (
                    <button className="selection" onClick={() => select()}>
                      <ScanLine size={15} />
                      {selected.id || "框选"} · {selected.bbox.join(", ")}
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
                      查询：{question}
                      <X size={14} />
                    </button>
                  )}
                  {queryError ? (
                    <p className="warning">{queryError}</p>
                  ) : !out ? (
                    <LoaderCircle className="animate-spin" />
                  ) : (
                    <>
                      {out.warnings?.map((w) => (
                        <p className="warning" key={w}>
                          {w}
                        </p>
                      ))}
                      <h3>
                        {question
                          ? config?.enhanced
                            ? "查询结果"
                            : "相关原文"
                          : "上下文预览"}
                      </h3>
                      {out.markdown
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
                          已按预算省略部分记录，请提高预算或查看区域{" "}
                          {out.next_region}。
                        </p>
                      )}
                      {config?.mask && (
                        <p className="muted">
                          已尝试遮盖敏感字段，请在复制前检查。
                        </p>
                      )}
                    </>
                  )}
                </div>
              )}
              {tab === "text" && (
                <pre>
                  {doc.regions.map((r) => r.text).join("\n") || "未识别到文字"}
                </pre>
              )}
              {tab === "json" && <pre>{JSON.stringify(doc, null, 2)}</pre>}
              {tab === "regions" && (
                <div className="regions">
                  {doc.regions.length === 0
                    ? "未检测到文字区域"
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
                            {r.role}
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
              placeholder={
                config?.enhanced ? "向本地视觉模型提问…" : "按关键词查找原文…"
              }
              maxLength={2000}
            />
            <Button size="icon-xs" type="submit" title="查询">
              <ArrowUp />
            </Button>
          </form>
        )}
        <div className="copybar">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="sm">
                <ChevronsDownUp />
                {mode === "compact" ? "紧凑模式" : "标准模式"}
                <ChevronDown />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              {[
                ["compact", "紧凑 · 原文与 ID"],
                ["standard", "标准 · 包含坐标和分数"],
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
            title="复制 image_id"
            size="icon"
            onClick={() => doc && copy(doc.image_id)}
          >
            <Hash />
          </Button>
          <Button
            variant="outline"
            disabled={!out?.markdown || loading}
            title="复制当前预算下的摘要"
            onClick={() => out && copy(out.markdown)}
          >
            <Copy />
            复制 Markdown
          </Button>
        </div>
      </section>
    </>
  );
}
