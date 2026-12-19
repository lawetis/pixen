import { useState, useEffect } from "react";
import { toast } from "sonner";
import {
  History,
  ArrowDownWideNarrow,
  ArrowUpWideNarrow,
  X,
  Save,
  Languages,
  Trash2,
  Search,
  Copy,
  Cpu,
  Database,
  Plug,
  RefreshCw,
  ArrowRight,
  CheckCircle2,
} from "lucide-react";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  api,
  type Status,
  type Entry,
  type Settings,
  picture,
} from "./lib/api";
import { useLanguage } from "./lib/language";
import { errorKey } from "./lib/feedback";
import { LanguageSwitcher } from "./LanguageSwitcher";

function Thumbnail({ id }: { id: string }) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    let alive = true,
      src = "";
    picture("/image/" + id + "?thumb=1")
      .then((b) => {
        if (alive) {
          src = URL.createObjectURL(b);
          setUrl(src);
        }
      })
      .catch(() => {});
    return () => {
      alive = false;
      if (src) URL.revokeObjectURL(src);
    };
  }, [id]);
  return url ? <img src={url} alt="" /> : <div className="blank" />;
}
export function HistoryPage({
  open,
  hours,
  onDelete,
  onBack,
}: {
  hours?: number;
  open: (key: string) => void;
  onDelete: (key?: string) => void;
  onBack: () => void;
}) {
  const { t, locale, kind, regionCount } = useLanguage();
  const [list, setList] = useState<Entry[]>([]),
    [query, setQuery] = useState(""),
    [remove, setRemove] = useState<string>();
  const [oldest, setOldest] = useState(false);
  const [failed, setFailed] = useState(false);
  const [refresh, reload] = useState(0),
    [busy, setBusy] = useState(true);
  useEffect(() => {
    setBusy(true);
    setFailed(false);
    const controller = new AbortController();
    const timer = setTimeout(
      () =>
        api<Entry[]>(
          "/history?q=" + encodeURIComponent(query),
          "GET",
          undefined,
          controller.signal,
        )
          .then((items) => {
            if (!controller.signal.aborted) setList(items);
          })
          .catch((e) => {
            if (!controller.signal.aborted) {
              setFailed(true);
              toast.error(t[errorKey(e)]);
            }
          })
          .finally(() => {
            if (!controller.signal.aborted) setBusy(false);
          }),
      150,
    );
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, refresh, t]);
  async function confirm() {
    if (remove === undefined || (remove === "" && query)) return;
    try {
      await api("/history" + (remove ? "/" + remove : ""), "DELETE");
      onDelete(remove);
      reload((n) => n + 1);
      toast.success(remove ? t.deleted : t.cleared);
    } catch (e) {
      toast.error(t[errorKey(e)]);
    }
  }
  return (
    <main className="page">
      <div className="wrap">
        <div className="page-head">
          <div>
            <h1>{t.history}</h1>
            {hours && <p>{t.historyHint.replace("{hours}", String(hours))}</p>}
          </div>
          <div className="spacer" />
          <Button
            variant="outline"
            disabled={!list.length || busy || failed || !!query}
            onClick={() => setRemove("")}
          >
            <Trash2 />
            {t.clearHistory}
          </Button>
        </div>
        <div className="history-tools">
          <div className="search">
            <Search />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t.searchHistory}
              aria-label={t.searchHistory}
            />
            {query && (
              <Button
                variant="ghost"
                size="icon-xs"
                onClick={() => setQuery("")}
                title={t.resetSearch}
              >
                <X />
              </Button>
            )}
          </div>
          <Button variant="ghost" onClick={() => setOldest(!oldest)}>
            {oldest ? <ArrowUpWideNarrow /> : <ArrowDownWideNarrow />}
            {oldest ? t.oldest : t.newest}
          </Button>
        </div>
        <div className="panel" aria-busy={busy}>
          {failed ? (
            <div className="center no-records">
              <History />
              <h3>{t.serviceFailed}</h3>
              <Button variant="outline" onClick={() => reload((n) => n + 1)}>
                {t.retry}
              </Button>
            </div>
          ) : !list.length ? (
            <div className="center no-records">
              <History />
              <h3>{busy ? t.reading : query ? t.noResults : t.noHistory}</h3>
              {!busy &&
                (query ? (
                  <Button variant="outline" onClick={() => setQuery("")}>
                    {t.resetSearch}
                  </Button>
                ) : (
                  <Button variant="outline" onClick={onBack}>
                    {t.goBack}
                    <ArrowRight />
                  </Button>
                ))}
            </div>
          ) : (
            (oldest ? [...list].reverse() : list).map((item) => (
              <div key={item.image_id} className="record">
                <button onClick={() => open(item.image_id)}>
                  <Thumbnail id={item.image_id} />
                  <div>
                    <strong className="truncate">{item.name}</strong>
                    <p>
                      {item.size.join(" × ")} · {regionCount(item.count)}
                    </p>
                  </div>
                  <span>{kind(item.kind)}</span>
                  <time>
                    {new Date(item.created_at * 1000).toLocaleString(locale, {
                      dateStyle: "medium",
                      timeStyle: "short",
                    })}
                  </time>
                  <span
                    className={item.warnings.length ? "tag partial" : "tag"}
                  >
                    {item.warnings.length ? t.partial : t.done}
                  </span>
                </button>
                <Button
                  size="icon-sm"
                  variant="ghost"
                  title={t.deleteEntry}
                  onClick={() => setRemove(item.image_id)}
                >
                  <Trash2 />
                </Button>
              </div>
            ))
          )}
        </div>
      </div>
      <AlertDialog
        open={remove !== undefined}
        onOpenChange={(b) => {
          if (!b) setRemove(undefined);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {remove ? t.deleteTitle : t.clearTitle}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {remove && (
                <strong className="block break-all">
                  {list.find((item) => item.image_id === remove)?.name}
                </strong>
              )}
              {remove ? t.deleteHint : t.clearHint}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t.cancel}</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={confirm}>
              {t.confirm}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </main>
  );
}

export function SettingsPage({
  status,
  update,
  draft,
  setCfg,
}: {
  draft?: Settings;
  setCfg: (cfg?: Settings) => void;
  status?: Status;
  update: (s: Status) => void;
}) {
  const { t, copy } = useLanguage();
  const [busy, setBusy] = useState(false),
    [show, setShow] = useState(false);
  const cfg = draft ?? status?.config;
  const dirty =
    !!draft &&
    !!status &&
    JSON.stringify(draft) !== JSON.stringify(status.config);
  const invalid =
    cfg &&
    (!Number.isInteger(cfg.cache_mib) ||
    cfg.cache_mib < 1 ||
    cfg.cache_mib > 8192
      ? t.invalidCache
      : !Number.isInteger(cfg.ttl_hours) ||
          cfg.ttl_hours < 1 ||
          cfg.ttl_hours > 720
        ? t.invalidHours
        : "");
  function field<K extends keyof Settings>(key: K, value: Settings[K]) {
    if (cfg) setCfg({ ...cfg, [key]: value });
  }
  async function save() {
    if (!cfg || !status || !dirty || invalid || busy) return;
    setBusy(true);
    try {
      const config = await api<Settings>("/settings", "PUT", cfg);
      update({ ...status, config });
      setCfg(undefined);
      toast.success(t.saved);
    } catch (e) {
      toast.error(t[errorKey(e)]);
    } finally {
      setBusy(false);
    }
  }
  const settings =
    status &&
    JSON.stringify(
      {
        mcpServers: {
          pixen: {
            command: status.command,
            args: [
              "mcp",
              "--allow-dir",
              status.config.directory,
              ...(status.config.compact_mcp ? ["--compact"] : []),
            ],
          },
        },
      },
      null,
      2,
    );
  return (
    <main className="page">
      <div className="wrap settings">
        <div className="page-head">
          <h1>{t.settings}</h1>
          <div className="spacer" />
          {dirty && (
            <>
              <span className="dirty">{t.unsaved}</span>
              <Button
                variant="outline"
                onClick={() => setCfg(undefined)}
                disabled={busy}
              >
                {t.discard}
              </Button>
            </>
          )}
          <Button onClick={save} disabled={!dirty || busy || !!invalid}>
            <Save />
            {t.save}
          </Button>
        </div>
        {invalid && (
          <p className="warning" role="alert">
            {invalid}
          </p>
        )}
        <section className="panel language-settings">
          <div className="setting">
            <div>
              <h2>
                <Languages />
                {t.language}
              </h2>
              <p>{t.languageHint}</p>
            </div>
            <LanguageSwitcher />
          </div>
        </section>
        {status && cfg && (
          <fieldset disabled={busy}>
            <div className="panel">
              <h2>
                <Cpu />
                {t.engine}
              </h2>
              <div className="setting">
                <div>
                  <strong>RapidOCR · CPU</strong>
                  <p>{status.cpu_ready ? t.cpuReady : t.cpuMissing}</p>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={async () => {
                    try {
                      update(await api<Status>("/status"));
                      setShow(true);
                    } catch (e) {
                      toast.error(t[errorKey(e)]);
                    }
                  }}
                >
                  <RefreshCw />
                  {t.check}
                </Button>
              </div>
              {show && (
                <div className="versions">
                  {Object.entries(status.versions).map(([k, v]) => (
                    <span key={k}>
                      {v && <CheckCircle2 size={14} />}
                      {k} · {v || t.notInstalled}
                    </span>
                  ))}
                </div>
              )}
              <label className="setting">
                <div>
                  <strong>{t.enhance}</strong>
                  <p>{t.enhanceHint}</p>
                </div>
                <Switch
                  checked={cfg.enhanced}
                  onCheckedChange={(v) => field("enhanced", v)}
                />
              </label>
              {cfg.enhanced && (
                <>
                  <label className="setting">
                    {t.endpoint}
                    <Input
                      value={cfg.endpoint}
                      onChange={(e) => field("endpoint", e.target.value)}
                    />
                  </label>
                  <label className="setting">
                    {t.model}
                    <Input
                      value={cfg.model}
                      onChange={(e) => field("model", e.target.value)}
                    />
                  </label>
                </>
              )}
            </div>
            <div className="panel">
              <h2>
                <Database />
                {t.privacy}
              </h2>
              <label className="setting">
                <div>
                  <strong>{t.cacheSize}</strong>
                  <p>{status.cache}</p>
                </div>
                <Input
                  type="number"
                  min={1}
                  max={8192}
                  value={cfg.cache_mib || ""}
                  onChange={(e) => field("cache_mib", +e.target.value)}
                />
              </label>
              <label className="setting">
                <div>
                  <strong>{t.retention}</strong>
                  <p>{t.retentionHint}</p>
                </div>
                <Input
                  type="number"
                  min={1}
                  max={720}
                  value={cfg.ttl_hours || ""}
                  onChange={(e) => field("ttl_hours", +e.target.value)}
                />
              </label>
              <label className="setting">
                <div>
                  <strong>{t.mask}</strong>
                  <p>{t.maskHint}</p>
                </div>
                <Switch
                  checked={cfg.mask}
                  onCheckedChange={(v) => field("mask", v)}
                />
              </label>
            </div>
            <div className="panel">
              <h2>
                <Plug />
                {t.mcp}
              </h2>
              <label className="setting">
                <div>
                  <strong>{t.directory}</strong>
                  <p>{t.dirHint}</p>
                </div>
                <Input
                  value={cfg.directory}
                  placeholder={t.noAccess}
                  onChange={(e) => field("directory", e.target.value)}
                />
              </label>
              <label className="setting">
                <div>
                  <strong>{t.compactMcp}</strong>
                  <p>{t.compactMcpHint}</p>
                </div>
                <Switch
                  checked={cfg.compact_mcp}
                  onCheckedChange={(v) => field("compact_mcp", v)}
                />
              </label>
              {status.config.directory &&
                cfg.directory === status.config.directory && (
                  <pre>{settings}</pre>
                )}
              <div className="setting">
                <p>{t.mcpHint}</p>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={
                    !status.config.directory ||
                    cfg.directory !== status.config.directory
                  }
                  onClick={() => copy(settings ?? "")}
                >
                  <Copy />
                  {t.copyConfig}
                </Button>
              </div>
            </div>
          </fieldset>
        )}
      </div>
    </main>
  );
}
