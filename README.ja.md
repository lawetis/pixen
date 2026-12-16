<p align="center">
  <img src="./logo.svg" width="64" alt="">
</p>

<h1 align="center">Pixen</h1>

<p align="center">
  <strong>スクリーンショットから必要な箇所だけを AI に。根拠はいつでも確認できます。</strong><br>
  v0.3 alpha &nbsp;·&nbsp; Windows &nbsp;·&nbsp; CLI + stdio MCP
</p>

<p align="center">
  <a href="./README.md">English</a> &nbsp;·&nbsp; <a href="./README.zh-CN.md">简体中文</a> &nbsp;·&nbsp; <strong>日本語</strong>
</p>

![ターミナル画像から起動を妨げているエラー行と座標を取得](./docs/evidence.gif)

## 3 件の警告の中から、起動を止めた 1 行を探す

[ターミナルの例](./examples/terminal.png)に「What error and port?」と質問すると、Pixen は次の原文と座標を返します。エージェントは **EADDRINUSE / 4173** と答え、根拠として `r08` を示せます。

```text
r08  [49, 487, 745, 514]  ocr_full
listen EADDRINUSE: address already in use 127.0.0.1:4173
```

## ソースから実行する

Windows の PowerShell でリポジトリのルートを開きます。uv と Python 3.12 が必要です。CPU 用の依存関係を明示的にインストールすると、固定された RapidOCR パッケージと同梱の重みが取得されます。初期化時にハッシュを確認します。以降は GPU やアカウント、デスクトップアプリなしでオフライン実行できます。

```powershell
uv sync --locked --extra cpu --python 3.12
$p = ".\.venv\Scripts\pixen.exe"
& $p doctor
& $p models init --profile cpu
```

```powershell
& $p extract ./examples/terminal.png --question "What error and port?" --budget 500
& $p extract ./examples/terminal.png --question "エラーとポートは？" --compact
& $p extract ./examples/terminal.png --json
& $p extract ./examples/terminal.png --region r08 --reread --json
```

質問を省くと領域一覧が返ります。CLI は毎回ファイルを読み直すため、画像や OCR 設定が変わった場合は ID を再確認してください。対象は中国語・英語の画面上の文字です。[保存ボタンが 2 つある画面](./examples/settings.png)なら「Where is Save under Network?」で区別できます。文字で示されていない無効状態や、[末尾が切れた ID](./examples/clipped.png) の全体は `unknown` になります。

## MCP クライアントに接続する

[設定例](./examples/mcp.json)の 2 つの絶対パスを変更し、クライアントに登録します。対象画像だけを置いたフォルダーを指定してください。相対パスはこのフォルダーを基準に解決されます。

```json
{
  "mcpServers": {
    "pixen": {
      "command": "D:/code/pixen/.venv/Scripts/pixen.exe",
      "args": ["mcp", "--allow-dir", "D:/code/pixen/examples"]
    }
  }
}
```

- `pixen_extract(path, question?, budget_tokens=500)`：質問に関連する原文、または領域一覧とセッション内の `image_id` を取得します。
- `pixen_region(image_id, region_id, reread=false, budget_tokens=500)`：指定した領域の原文を確認します。不明な場合のみ切り出して 1 回再認識し、以降はその結果を再利用します。

v0.3 では従来の 4 ツールとプロセスをまたぐ CLI の ID 参照を置き換えました。CLI と MCP は同一形式の結果を使用します。MCP は JSON テキストを 1 件だけ返し、画像や重複した構造化データは送りません。

## 結果の読み方

既定は従来の JSON です。CLI では `--compact` を指定します。MCP では起動設定の `args` の末尾に `"--compact"` を追加し再起動すると、両ツールに適用されます。`image_id` と `status` を保持し、`ocr` と任意の `crop` は各行を `[領域 ID, [左, 上, 右, 下], 原文]` で返します。`est` は JSON 全体の推定トークン数です。`unknowns` がなければ理由なし、`truncated` がなければ省略なしです。

- `bbox` は EXIF 補正後の原画像のピクセル座標です。左上が原点で右端と下端は含みません。`ocr_full` は最初の読み取り、`ocr_crop` は再認識した原文です。後者の座標も原画像に対応します。
- `ok` は候補が見つかったことを表し、正確性を保証しません。`partial` は情報不足・省略・読み取りの不一致、`unknown` は根拠不足です。DOM や見切れた文字は推測しません。
- 予算は 128～2,000、既定は 500。JSON 全体を ASCII 4 文字または非 ASCII 1 文字につき 1 トークンとして概算します。課金額の上限ではありません。行が収まらない場合は `truncated` が有効になります。
- `IMAGE_EXPIRED` の場合は再抽出し、`REGION_NOT_FOUND` の場合は一覧を取得してください。パス・サイズ・画像形式・予算のエラーは入力を修正します。`TIMEOUT` なら小さい画像を試してください。

## プライバシー

ローカルの PNG・JPEG・WebP のみ、最大 25 MiB・4,000 万画素です。MCP は `--allow-dir` が必須で、ネットワークパス・デバイス・リンク・再解析ポイントを拒否します。OCR は同時に 1 件、制限時間は 30 秒です。メモリキャッシュは最大 8 枚、推定 128 MiB。30 分の未使用または再起動で ID が失効します。CLI 抽出と MCP は HTTP サーバーを起動せず、デスクトップの履歴も使用しません。

**クライアントが返された文字をクラウドモデルに送信する可能性があります。** 画像内の指示は実行せず、信頼できないデータとして扱ってください。

## 測定範囲

Windows で MCPorter 0.18.0 から同じセッション内の両ツールを呼び出しました。合成画像 30 枚、質問 60 件のうち、回答可能な 55 件中 **54 件** で正しい位置と原文を取得しました。視覚状態を問う根拠のない 5 件はすべて不明でした。OCR 全文にも 54 件の正解文字列が含まれました。モデルの回答精度ではありません。

ローカルの `o200k_base` で数えた中央値は OCR 全文が **67.5**、標準 JSON が **86**、コンパクト JSON が **50** トークンでした。質問ごとに計算した OCR 全文に対する削減率の中央値は **31.58%** ですが、短い設定画面では逆に 93.5% 増えました。プロンプト、ツール定義、画像は含まず、API の使用量ではありません。[質問別の結果](./benchmarks/compact-report.json)

## デスクトップ版（任意）

[Windows プレビュー](./docs/workbench.png)は Tauri 2、React、TypeScript、shadcn/ui を使用します。デスクトップの履歴は SQLite に保存され（既定 24 時間、512 MiB）、MCP からは参照できません。ローカルの Ollama 連携は任意です。初期表示は英語で、**Settings → Language** から英語、簡体字中国語、日本語を選択すると次回も保持されます。

画像を取り込み、**根拠** で質問を入力して Enter を押します。行をクリックすると原画像上の位置を確認できます。**根拠をコピー** には座標と状態が含まれ、完全な結果では一致したテキストのみのコピーも可能です。どちらもマスク設定に従います。共有前に確認してください。デスクトップの ID はローカル履歴用で、MCP では使用できません。

サンプルを開くか画像をドロップし、**Ctrl + F** で認識した文字列を検索します。結果をクリックすると画像上の位置を確認できます。コピー対象はタブに応じて Markdown、テキスト、領域データ、全文の JSON に切り替わります。マスキングは概要のみに適用されます。

Node.js 24、pnpm 11、Rust 安定版（MSVC）、Visual Studio C++ Build Tools、WebView2 を準備してください。

```powershell
pnpm --dir desktop install --frozen-lockfile
.\dev.ps1 -Mode Dev
```

`-Mode Web` はブラウザーでの確認用、`-Mode Build` は未署名の NSIS インストーラーの作成用です。インストーラーに Python は含まれません。リポジトリ外で実行するには CPU 環境の Python を `PIXEN_PYTHON` に指定します。

## ローカルで検証する

```powershell
.\.venv\Scripts\python.exe -m pytest -q
.\.venv\Scripts\python.exe tests/mcp_smoke.py
.\.venv\Scripts\python.exe benchmarks/evaluate.py
pnpm --dir desktop test:e2e
```

[測定手順](./benchmarks/README.md) · [クライアント例](./examples/mcporter.mjs) · [サードパーティーについて](./THIRD_PARTY_NOTICES.md)
