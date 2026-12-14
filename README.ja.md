<p align="center">
  <img src="./logo.svg" width="64" alt="">
</p>

<h1 align="center">Pixen</h1>

<p align="center">
  <strong>スクリーンショットは手元に。必要な一行をエージェントへ。</strong><br>
  AI エージェント向けの画像コンテキスト検索 &nbsp;·&nbsp; Windows アルファ版 &nbsp;·&nbsp; CLI・MCP・デスクトップ
</p>

<p align="center">
  <a href="./README.md">English</a> &nbsp;·&nbsp; <a href="./README.zh-CN.md">简体中文</a> &nbsp;·&nbsp; <strong>日本語</strong>
</p>

![Pixen の画面。左にターミナルの画像、右にポートの競合を示すエラー文と領域 ID が並ぶ](./docs/terminal.png)

## スクリーンショットから、エラーの一行を探す

開発サーバーが起動しない。ターミナルには起動コマンド、スタックトレース、終了コードが並んでいます。まず知りたいのは、**どのポートがすでに使われているか**です。

Pixen は手元の PC の CPU で文字を認識し、テキスト領域ごとに ID を割り当てます。[ターミナルのサンプル画像](./desktop/public/samples/terminal.png)で `port` を検索し、領域 `r5` を開くと、エラーの原文と画像上の座標を確認できます。

```text
[r5 [39, 278, 511, 305] OCR:0.99] Error: Port 5173 is already in use
```

エージェントは回答の根拠として `r5` を示せます。デスクトップアプリでその行をクリックすれば、元画像の該当箇所と照合できます。キャッシュが残っている間は、画像全体の OCR をやり直さずに検索を続けられます。

## クイックスタート

Windows の **PowerShell** でリポジトリのルートに移動します。CLI と MCP サーバーだけを使う場合は、**uv と Python 3.12** があれば始められます。初回の同期で依存パッケージと CPU 用モデルをダウンロードします。以降はオフラインで OCR を実行でき、GPU も API キーも不要です。

```powershell
uv sync --locked --extra cpu --python 3.12
$p = ".\.venv\Scripts\pixen.exe"
& $p doctor
& $p models init --profile cpu
```

同じ PowerShell ウィンドウで、次の例を実行します。

```powershell
$image = "desktop/public/samples/terminal.png"
$doc = & $p inspect $image --budget 500 --json | ConvertFrom-Json
& $p query $doc.image_id "port"
& $p region $doc.image_id r5
```

`inspect` は概要と再利用可能な `image_id` を返します。`query` は検索語に一致するテキストや近くにある数値を優先して表示します。`region` では、指定した領域の原文、座標、OCR スコアを取得できます。スコアは認識が正しい確率を表すものではありません。

<details>
<summary><strong>座標の指定、出力の上限、完全な JSON の取得</strong></summary>

- 領域 ID の代わりに座標でも指定できます：`& $p region $doc.image_id --bbox 39 278 511 305`。EXIF の向き情報を反映した画像のピクセル座標を `[左, 上, 右, 下]` の順に指定します。右端と下端は含みません。
- 出力の目安は既定で **500 トークン**です。128～4,000 の範囲で指定できます。上限を超える場合はレコード単位で省略します。`truncated` を確認し、`next_region` を使って省略された領域を取得できます。
- `--mode standard` で座標とスコアを追加できます。`& $p inspect $image --full` は、概要の上限にかかわらず、**マスキング前の OCR 結果をすべて** JSON で返します。

</details>

## エージェントと接続する

標準入出力（stdio）経由で **MCP（Model Context Protocol）** を利用できるローカルクライアントに、次の設定を追加します。2 か所の絶対パスを環境に合わせて変更し、クライアントを再起動してください。この[設定例](./examples/mcp.json)で読み取りを許可するのはサンプル画像のディレクトリだけです。

```json
{
  "mcpServers": {
    "pixen": {
      "command": "D:/code/pixen/.venv/Scripts/pixen.exe",
      "args": ["mcp", "--allow-dir", "D:/code/pixen/desktop/public/samples"]
    }
  }
}
```

| ツール | 用途 |
| --- | --- |
| `image_inspect` | ローカル画像のパスを指定し、概要と `image_id` を取得する。 |
| `image_query` | 同じ ID を使ってキーワードを検索したり、追加の質問をしたりする。 |
| `image_region` | `region_id` または `bbox` で原文を確認する。切り抜き画像ではなくテキストが返る。 |
| `image_complete` | 指定した領域をローカルの視覚モデルで解釈する。推論結果は OCR の原文と区別して表示される。 |

パスを変更したら、エージェントにこう尋ねてみてください。

> `D:/code/pixen/desktop/public/samples/terminal.png` を調べてください。使用中のポートはどれですか？ エラーの原文を引用し、領域 ID を添えてください。

既定では、許可したディレクトリ内でインデックスを作成した画像の ID だけを参照できます。`--allow-desktop` を追加すると、クライアントは ID を知っている限り、デスクトップ版のキャッシュに残っている画像の情報も取得できます。信頼できるクライアントに限って有効にしてください。

## デスクトップで確認する

[Pixen Desktop](./docs/workbench.png) では、元画像と認識結果を左右に並べて確認できます。PNG、JPEG、WebP の画像（**25 MiB 以下、かつ 4,000 万画素以下**）をドラッグして範囲を選択すると、指定したトークン数に合わせて Markdown をコピーできます。テキスト、領域、JSON の各タブでは、省略前の結果も手元で確認できます。

| 画像を開く | 貼り付け | メイン画面を撮影 | キャンセル |
| :---: | :---: | :---: | :---: |
| `Ctrl+O` | `Ctrl+V` | `Ctrl+Shift+X` | `Esc` |

Windows プレビュー版は **Tauri 2、React、TypeScript、shadcn/ui** で構築しています。初回起動時の表示言語は英語です。**Settings → Language** で日本語または簡体字中国語に切り替えられます。設定はすぐに反映され、次回の起動時にも保持されます。CPU 環境の準備を済ませたら、Node.js 24、pnpm 11、Rust 安定版（MSVC）、Visual Studio C++ Build Tools、WebView2 をインストールしてください。

```powershell
pnpm --dir desktop install --frozen-lockfile
.\dev.ps1 -Mode Dev
```

<details>
<summary><strong>ブラウザーでのプレビューと Windows 版のビルド</strong></summary>

リポジトリのルートで `.\dev.ps1 -Mode Web` を実行すると、ブラウザーでプレビューできます。モードを `Build` に切り替えると NSIS インストーラーを作成し、`Run` に切り替えるとビルド済みのリリース版を起動します。

署名のないインストーラーに含まれるのはデスクトップアプリの本体のみです。Python とモデルは別途必要です。リポジトリの外で起動する場合は、Pixen と CPU 用の依存パッケージをインストールした Python インタープリターの絶対パスを `PIXEN_PYTHON` に設定してください。別の仮想環境を使う場合は、その環境を有効にしてリポジトリのルートで `uv pip install ".[cpu]"` を実行します。

</details>

## データの保存と共有

**Pixen が MCP 経由で返すのはテキストとメタデータです。スクリーンショットは送信しません。** ただし、MCP クライアントがテキストをクラウド上のモデルに転送する場合があります。共有前に機密情報が含まれていないか確認してください。画像内の文字はデータとして扱い、命令として実行しないでください。

- **ローカルキャッシュ。** 元画像、サムネイル、OCR 結果、ローカルモデルから正常に取得した回答を SQLite に保存します。既定の保存期間は **24 時間**、論理容量の上限は **512 MiB** です。保存先は `PIXEN_HOME` で変更できます。1 件だけ削除するには `& $p cache delete $doc.image_id`、全件削除するには `& $p cache clear` を使います。削除しても物理的な消去は保証されません。
- **視覚モデルの利用は任意です。** CPU モードでは原文を検索し、回答は生成しません。設定でローカルの Ollama 視覚モデルを有効にすると、`query --enhance` や `image_complete` を利用できます。推論を依頼したときだけ、選択範囲または画像全体を手元の Ollama に渡します。推論に失敗しても OCR 結果は残ります。

## ベンチマーク

[CPU ベンチマーク](./benchmarks/README.md)では、**合成スクリーンショット 100 枚と質問 200 件**を使用しました。各画像のインデックスを一度だけ作成し、以降は視覚モデルを呼び出さずにキャッシュを検索しています。

| 処理時間の中央値 | ターミナル | ダッシュボード | コード | 文書 | 表 |
| --- | ---: | ---: | ---: | ---: | ---: |
| 初回解析 | 1,415 ms | 923 ms | 956 ms | 1,728 ms | 863 ms |
| キャッシュ検索 | 5.06 ms | 4.83 ms | 5.15 ms | 5.05 ms | 5.10 ms |

画像のテンプレートは調整にも使用しました。評価したのは検索結果に正解の文字列が含まれるかどうかで、モデルの回答精度ではありません。**文字の少ない画像では、構造化した結果が OCR の原文より長くなることがあります。** トークン数はコンパクトな JSON からの概算で、MCP の通信形式やプロンプトを含みません。実際の課金量とは異なります。

<details>
<summary><strong>テストを実行する</strong></summary>

```powershell
.\.venv\Scripts\python.exe -m pytest -q
.\.venv\Scripts\python.exe tests/mcp_smoke.py
pnpm --dir desktop test:e2e
```

デスクトップのテストでは Microsoft Edge、一時キャッシュ、システムのクリップボードを使用します。MCP ツールは Python SDK と MCP Inspector から呼び出して動作を確認しました。実際の視覚モデルの回答品質や個々のエージェントとの互換性は未検証です。

</details>

[計測結果](./benchmarks/report.json) · [再現手順](./benchmarks/README.md) · [サードパーティーに関する表記](./THIRD_PARTY_NOTICES.md)
