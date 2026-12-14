import { useState, useEffect } from "react";
import { toast } from "sonner";
import {
  History,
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
  onDelete,
  onBack,
}: {
  open: (key: string) => void;
  onDelete: (key?: string) => void;
  onBack: () => void;
}) {
  const { t, locale, kind, regionCount } = useLanguage();
  const [list, setList] = useState<Entry[]>([]),
    [query, setQuery] = useState(""),
    [remove, setRemove] = useState<string>();
  const [refresh, reload] = useState(0),
    [busy, setBusy] = useState(true);
  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(
      () =>
        api<Entry[]>(
          "/history?q=" + encodeURIComponent(query),
          "GET",
          undefined,
          controller.signal,
        )
          .then(setList)
          .catch((e) => {
            if (!controller.signal.aborted) toast.error(t[errorKey(e)]);
          })
          .finally(() => setBusy(false)),
      150,
    );
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, refresh, t]);
  async function confirm() {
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
          <h1>{t.history}</h1>
          <div className="spacer" />
          <div className="search">
            <Search />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t.searchHistory}
            />
          </div>
          <Button
            variant="outline"
            disabled={!list.length}
            onClick={() => setRemove("")}
          >
            <Trash2 />
            {t.clearHistory}
          </Button>
        </div>
        <div className="panel">
          {!list.length ? (
            <div className="center no-records">
              <History />
              <h3>{busy ? t.reading : query ? t.noResults : t.noHistory}</h3>
              <Button variant="outline" onClick={onBack}>
                {t.goBack}
                <ArrowRight />
              </Button>
            </div>
          ) : (
            list.map((item) => (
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
                  <span className="tag">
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
}: {
  status?: Status;
  update: (s: Status) => void;
}) {
  const { t, copy } = useLanguage();
  const [draft, setCfg] = useState<Settings>(),
    [busy, setBusy] = useState(false),
    [show, setShow] = useState(false),
    [allow, setAllow] = useState(false);
  const cfg = draft ?? status?.config;
  function field<K extends keyof Settings>(key: K, value: Settings[K]) {
    if (cfg) setCfg({ ...cfg, [key]: value });
  }
  async function save() {
    if (!cfg || !status) return;
    setBusy(true);
    try {
      const config = await api<Settings>("/settings", "PUT", cfg);
      update({ ...status, config });
      setCfg(config);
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
              ...(allow ? ["--allow-desktop"] : []),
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
          <Button onClick={save} disabled={!status || busy}>
            {t.save}
          </Button>
        </div>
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
          <>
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
                  <strong>{t.grant}</strong>
                  <p>{t.grantHint}</p>
                </div>
                <Switch checked={allow} onCheckedChange={setAllow} />
              </label>
              {status.config.directory && <pre>{settings}</pre>}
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
          </>
        )}
      </div>
    </main>
  );
}
