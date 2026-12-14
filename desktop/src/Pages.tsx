import { useState, useEffect } from "react";
import { toast } from "sonner";
import {
  History,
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
  labels,
  picture,
  message,
  copy,
} from "./lib/api";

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
            if (!controller.signal.aborted) toast.error(message(e));
          })
          .finally(() => setBusy(false)),
      150,
    );
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, refresh]);
  async function confirm() {
    try {
      await api("/history" + (remove ? "/" + remove : ""), "DELETE");
      onDelete(remove);
      reload((n) => n + 1);
      toast.success(remove ? "记录已删除" : "历史已清空");
    } catch (e) {
      toast.error(message(e));
    }
  }
  return (
    <main className="page">
      <div className="wrap">
        <div className="page-head">
          <h1>历史记录</h1>
          <div className="spacer" />
          <div className="search">
            <Search />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜索文件名或识别文本"
            />
          </div>
          <Button
            variant="outline"
            disabled={!list.length}
            onClick={() => setRemove("")}
          >
            <Trash2 />
            清空历史
          </Button>
        </div>
        <div className="panel">
          {!list.length ? (
            <div className="center no-records">
              <History />
              <h3>
                {busy
                  ? "正在读取…"
                  : query
                    ? "没有匹配的记录"
                    : "还没有历史记录"}
              </h3>
              <Button variant="outline" onClick={onBack}>
                前往工作台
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
                      {item.size.join(" × ")} · {item.count} 个区域
                    </p>
                  </div>
                  <span>{labels[item.kind]}</span>
                  <time>
                    {new Date(item.created_at * 1000).toLocaleString("zh-CN")}
                  </time>
                  <span className="tag">
                    {item.warnings.length ? "部分完成" : "已完成"}
                  </span>
                </button>
                <Button
                  size="icon-sm"
                  variant="ghost"
                  title="删除记录"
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
              {remove ? "删除这条记录？" : "清空全部历史？"}
            </AlertDialogTitle>
            <AlertDialogDescription>
              将删除{remove ? "该图片" : "所有图片（含 CLI 和 MCP）"}
              的本地缓存、原文和索引，相关 ID 会失效。不会删除外部源文件。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={confirm}>
              确认删除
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
  status: Status;
  update: (s: Status) => void;
}) {
  const [cfg, setCfg] = useState(status.config),
    [busy, setBusy] = useState(false),
    [show, setShow] = useState(false),
    [allow, setAllow] = useState(false);
  function field<K extends keyof Settings>(key: K, value: Settings[K]) {
    setCfg((prev) => ({ ...prev, [key]: value }));
  }
  async function save() {
    setBusy(true);
    try {
      const config = await api<Settings>("/settings", "PUT", cfg);
      update({ ...status, config });
      setCfg(config);
      toast.success("设置已保存");
    } catch (e) {
      toast.error(message(e));
    } finally {
      setBusy(false);
    }
  }
  const settings = JSON.stringify(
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
          <h1>设置</h1>
          <div className="spacer" />
          <Button onClick={save} disabled={busy}>
            保存设置
          </Button>
        </div>
        <div className="panel">
          <h2>
            <Cpu />
            解析引擎
          </h2>
          <div className="setting">
            <div>
              <strong>RapidOCR · CPU</strong>
              <p>
                {status.cpu_ready
                  ? "本地中英文识别可用"
                  : "未找到 CPU 模型，请执行 uv sync --extra cpu"}
              </p>
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={async () => {
                try {
                  update(await api<Status>("/status"));
                  setShow(true);
                } catch (e) {
                  toast.error(message(e));
                }
              }}
            >
              <RefreshCw />
              环境检测
            </Button>
          </div>
          {show && (
            <div className="versions">
              {Object.entries(status.versions).map(([k, v]) => (
                <span key={k}>
                  {v && <CheckCircle2 size={14} />}
                  {k} · {v || "未安装"}
                </span>
              ))}
            </div>
          )}
          <label className="setting">
            <div>
              <strong>语义增强</strong>
              <p>按问题调用本机 Ollama 视觉模型，不自动下载权重。</p>
            </div>
            <Switch
              checked={cfg.enhanced}
              onCheckedChange={(v) => field("enhanced", v)}
            />
          </label>
          {cfg.enhanced && (
            <>
              <label className="setting">
                本地服务地址
                <Input
                  value={cfg.endpoint}
                  onChange={(e) => field("endpoint", e.target.value)}
                />
              </label>
              <label className="setting">
                视觉模型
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
            缓存与隐私
          </h2>
          <label className="setting">
            <div>
              <strong>缓存上限（MiB）</strong>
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
              <strong>保留时长（小时）</strong>
              <p>缩短时长或降低限额可能立即清除旧记录。</p>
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
              <strong>遮盖敏感字段</strong>
              <p>
                尽量隐藏摘要中的邮箱、手机号和密钥，不修改原文。复制前请复核。
              </p>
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
            MCP 连接
          </h2>
          <label className="setting">
            <div>
              <strong>允许目录</strong>
              <p>请填写本机已有目录的绝对路径。</p>
            </div>
            <Input
              value={cfg.directory}
              placeholder="未授权"
              onChange={(e) => field("directory", e.target.value)}
            />
          </label>
          <label className="setting">
            <div>
              <strong>允许通过 ID 查询桌面缓存</strong>
              <p>只影响下方生成的配置。MCP 返回的文字可能进入云端模型。</p>
            </div>
            <Switch checked={allow} onCheckedChange={setAllow} />
          </label>
          {status.config.directory && <pre>{settings}</pre>}
          <div className="setting">
            <p>保存后，将配置粘贴至本地 MCP 客户端。</p>
            <Button
              size="sm"
              variant="outline"
              disabled={
                !status.config.directory ||
                cfg.directory !== status.config.directory
              }
              onClick={() => copy(settings)}
            >
              <Copy />
              复制配置
            </Button>
          </div>
        </div>
      </div>
    </main>
  );
}
