<h1 align="center"><img src="assets/brand/retake-readme-logo.png" alt="Retake" width="875"></h1>

[English](README.md) · 日本語

AIエージェントが生成したデザイン、文書、コードを、ブラウザ上で確認して修正依頼できるレビュー環境です

https://github.com/user-attachments/assets/ed6a4a67-906e-4bab-bbe7-f69023da4999

## 機能

- 画面上の範囲や位置を指定してコメント
- エージェントによる修正状況をリアルタイムに確認
- 過去リビジョンと最新版を左右比較、スライダー、ピクセル差分で確認
- Web、HTML、Markdown、画像、テキスト、Android、macOSウィンドウ、コード、PDF、Pencil、動画をレビュー

対応形式と必要なツールは [レビュー対象とレンダラー](docs/RENDERERS.ja.md) を参照してください

## インストール

### 選択肢1：macOSデスクトップアプリ（推奨）

1. [GitHub Releasesの最新版](https://github.com/mj-hd/retake/releases/latest)からMacに合うDMGをダウンロードします
   - Apple Silicon（`arm64`）：`Retake_*_macos-aarch64.dmg`
   - Intel（`x86_64`）：`Retake_*_macos-x86_64.dmg`
2. DMGを開き、`Retake.app`を「アプリケーション」フォルダへコピーします
3. 「アプリケーション」からRetakeを起動し、利用するエージェントの「インストール」、または「すべてインストール」をクリックします
4. インストールしたエージェントを再起動します

審査済みの配布物を利用する場合は、DMGを開く前に[ビルド証明を検証](#配布物のビルド証明)してください

### 選択肢2：Claude Codeプラグイン（macOS・Apple Silicon専用）

スキルと、署名・公証済みの`Retake.app`、Node.js、workerの依存関係、Chromium、レビュー画面をまとめたMCPBを同梱します。DMGやCLIの事前インストール、`claude mcp add`は不要です。MCPBサーバーとアーカイブ形式のプラグイン導入に対応した、最新版のClaude Codeを利用してください

```bash
claude plugin marketplace add https://github.com/mj-hd/retake/releases/latest/download/retake-claude-marketplace.json
claude plugin install retake@retake
```

Claude Codeを再起動し、`/mcp`に`plugin:retake:retake`が表示されることを確認してください。更新には`claude plugin update retake@retake`を使います。同じクライアントへDMG・CLI版のMCPやスキルを重複して登録しないでください

リリースには`retake-claude-plugin-macos-aarch64.zip`（スキルとMCPB）と`retake-macos-aarch64.mcpb`（サーバーバンドル）を添付します。カタログはリリースタグ指定のプラグインZIPを参照し、そのSHA-256を固定します。これらは更新後のワークフローで生成する配布物であり、過去のリリースへ自動追加されるものではありません。Intel Macや他のOSではDMG・CLIの導入経路を利用してください

審査済みの配布物を使う場合は、同じ承認済みリリースの`retake-claude-marketplace.json`と`retake-claude-plugin-macos-aarch64.zip`を取得し、両方の[ビルド証明を検証](#配布物のビルド証明)してください。上記の最新版カタログURLではなく、検証済みカタログのローカル絶対パスを登録します

```bash
claude plugin marketplace add "$PWD/retake-claude-marketplace.json"
claude plugin install retake@retake
```

検証済みカタログのあるディレクトリで実行してください。Claude Codeはカタログ内のZIPをダウンロードし、SHA-256を照合します。この導入経路がGitHubのビルド証明まで自動検証するわけではありません。ADBやffmpegなど、特定レンダラー向けの外部ツールは別途必要です

### 選択肢3：CLI（macOS / Linux）

CLI版のインストールにはNode.js 22.12以降、npm、curlが必要です。

#### 1. ビルド済みバイナリをインストール

GitHub ReleasesからOS・CPUに合うビルドを取得し、`~/.local/share/retake`へインストールします。macOS（Apple Silicon / Intel）とLinux（arm64 / x86_64）に対応しています

```bash
curl -fsSL https://raw.githubusercontent.com/mj-hd/retake/main/install.sh | sh
```

インストーラーはworkerの依存関係とPlaywright Chromiumもセットアップし、`~/.local/bin/retake`へリンクを作ります。審査済みバージョンを利用する場合は、次の手順で導入スクリプトと配布物を同じバージョンに固定してください。`v0.1.2`は例です。利用する審査済みリリースのタグに置き換えてください

```bash
export RETAKE_VERSION=v0.1.2
curl -fsSL "https://raw.githubusercontent.com/mj-hd/retake/${RETAKE_VERSION}/install.sh" | sh
```

`install.sh`はチェックサムを検証しますが、ビルド証明は自動検証しません。ビルド証明の検証が必要な場合は、[以下の手順](#配布物のビルド証明)で取得したアーカイブを検証し、その検証済みファイルを展開・利用してください

`~/.local/bin`が`PATH`に含まれていない場合は追加してください

<details>
<summary>ソースからビルドする場合</summary>

### ソースビルド

利用するレンダラーに対応するツールが必要です。詳細は [レビュー対象とレンダラー](docs/RENDERERS.ja.md) を参照してください

```bash
git clone https://github.com/mj-hd/retake.git
cd retake
export RETAKE_ROOT="$(pwd -P)"

cargo build --locked --release -p retake-server
(cd ui && npm ci && npm run build)
(cd workers/web-capture && npm ci --ignore-scripts --legacy-peer-deps && npm run build:mermaid && npx playwright install chromium)
```

Mermaidのブラウザ用バンドルは、ロックファイルで固定した依存関係から生成します。CLIとアプリには生成済みバンドルが含まれ、図の描画時にスクリプトをダウンロードしません。

</details>

#### 2. Skillのインストール

手動でCLIをセットアップする場合は、同じRetakeリリースをチェックアウトしたソース内の`.agents/skills/retake/`を、利用するクライアントのユーザー用スキルディレクトリへコピーしてください。同梱スキルは[Agent Skills](https://agentskills.io/)形式です。配置先と、ソースから利用する場合のシンボリックリンクの例は[ローカルSkillをリンク](#ローカルskillをリンク)を参照してください

これは指示文だけの導入なので、次のMCP登録も必要です。デスクトップアプリは対応クライアントへ両方を導入します。上記のApple Silicon向けClaude Codeプラグインも両方を同梱し、別途CLIをインストールする必要はありません

#### 3. MCPを登録

以下はビルド済みバイナリ版のコマンドです。ソースビルドの場合は、コマンド中の`$HOME/.local/bin/retake`を`$RETAKE_ROOT/target/release/retake`へ置き換えてください。UIとworkerは実行ファイルの位置から自動検出されます

#### Claude Code

以下はCLIを手動登録する場合の手順です。Claude Codeプラグイン、またはデスクトップアプリから登録した場合は実行しないでください

```bash
claude mcp add --scope user \
  retake -- "$HOME/.local/bin/retake" mcp
claude mcp list
```

#### Codex CLI

```bash
codex mcp add retake \
  -- "$HOME/.local/bin/retake" mcp
codex mcp list
```

#### Gemini CLI

```bash
gemini mcp add --scope user \
  retake "$HOME/.local/bin/retake" mcp
gemini mcp list
```

#### OpenCode V1

ユーザー設定 `~/.config/opencode/opencode.json` の `mcp` に追加します

```json
{
  "$schema": "https://opencode.ai/config.json",
  "mcp": {
    "retake": {
      "type": "local",
      "command": ["retake", "mcp"],
      "enabled": true
    }
  }
}
```

#### OpenCode V2

ユーザー設定 `~/.config/opencode/opencode.json` の `mcp.servers` に追加します

```json
{
  "$schema": "https://opencode.ai/config.json",
  "mcp": {
    "servers": {
      "retake": {
        "type": "local",
        "command": ["retake", "mcp"]
      }
    }
  }
}
```

`retake`が見つからない場合は`~/.local/bin/retake`のような絶対パスを指定してください。端末固有のパスを含む設定は、プロジェクトの`opencode.json`ではなくユーザー設定だけに置きます

## 配布物のビルド証明

この設定を含むリリースワークフローで生成するCLI用アーカイブ、DMG、MCPB、ClaudeプラグインZIPとそのカタログには、[GitHub Artifact Attestations](https://docs.github.com/en/actions/security-for-github-actions/using-artifact-attestations/using-artifact-attestations-to-establish-provenance-for-builds)によるビルド証明を付けます。過去の配布物に証明が自動追加されるわけではありません

検証には、`gh attestation verify`の以下のオプションに対応したGitHub CLIとGitHubへの認証が必要です。バージョンと40桁のコミットSHAは審査・承認時の記録から指定してください。配布物と一緒に取得した情報だけを承認の根拠にしないでください。以下の`v0.1.2`は例であり、その版に証明があることを示すものではありません

```bash
export RETAKE_VERSION=v0.1.2
RETAKE_COMMIT='<approved-40-character-commit-sha>'
RETAKE_ARTIFACT="Retake_${RETAKE_VERSION#v}_macos-aarch64.dmg"
# CLI版の場合: RETAKE_ARTIFACT=retake-macos-aarch64.tar.gz
# プラグインの場合: RETAKE_ARTIFACT=retake-claude-plugin-macos-aarch64.zip
# カタログも検証: RETAKE_ARTIFACT=retake-claude-marketplace.json
# 単体のバンドルの場合: RETAKE_ARTIFACT=retake-macos-aarch64.mcpb

gh release download "$RETAKE_VERSION" \
  --repo mj-hd/retake \
  --pattern "$RETAKE_ARTIFACT"

gh attestation verify "$RETAKE_ARTIFACT" \
  --repo mj-hd/retake \
  --signer-workflow mj-hd/retake/.github/workflows/release.yml \
  --source-ref "refs/tags/${RETAKE_VERSION}" \
  --source-digest "$RETAKE_COMMIT" \
  --deny-self-hosted-runners
```

ファイル名は利用するOS・CPUに合わせて変更してください。検証に成功したファイルだけを開く、または展開してください。証明がない場合や検証に失敗した場合は、審査済み配布物として利用しないでください

この検証は配布ファイルのハッシュ、発行元のリポジトリとワークフロー、タグ、ソースのコミットを照合します。コードの安全性や再現可能ビルドを保証するものではなく、CLI版の導入時に別途取得するnpm依存やブラウザまでこの証明でカバーするものでもありません

## 使い方

レビュー対象のプロジェクトでエージェントを起動し、対象を指定して依頼します

```text
README.ja.mdをretakeして
```

1. 専用のレビュー画面が開く
2. 範囲や位置を選んでコメントし、送信する
3. エージェントの修正後、同じ画面で新しいリビジョンを確認する

## 開発者向け

内部構成とレビューのライフサイクルは [アーキテクチャ](docs/ARCHITECTURE.ja.md) を参照してください

### ローカルSkillをリンク

ローカルの変更をすぐ反映したい場合は、ユーザーレベルのSkillへシンボリックリンクを作成します

```bash
mkdir -p "$HOME/.claude/skills" "$HOME/.codex/skills" \
  "$HOME/.gemini/skills" "$HOME/.config/opencode/skills"
ln -sfn "$RETAKE_ROOT/.agents/skills/retake" "$HOME/.claude/skills/retake"
ln -sfn "$RETAKE_ROOT/.agents/skills/retake" "$HOME/.codex/skills/retake"
ln -sfn "$RETAKE_ROOT/.agents/skills/retake" "$HOME/.gemini/skills/retake"
ln -sfn "$RETAKE_ROOT/.agents/skills/retake" "$HOME/.config/opencode/skills/retake"
```

### Tauriデスクトッププレビュー（macOS）

既存のReact UIをTauriウィンドウで動かすデスクトップPoCは`ui/src-tauri`にあります

```bash
cd ui
npm ci
npm run desktop:build
open src-tauri/target/release/bundle/macos/Retake.app
```

`desktop:build`はPlaywrightがインストールしたheadless Chromiumをアプリの非公開リソースとして同梱します。見つからない場合は、先に`workers/web-capture`で`npx playwright install chromium-headless-shell`を実行してください

開発中のMCPサーバーでChromeの代わりにビルド済みRetake.appを使うには、アプリ内の実行ファイルを指定します

```bash
export RETAKE_DESKTOP_BIN="$RETAKE_ROOT/ui/src-tauri/target/release/bundle/macos/Retake.app/Contents/MacOS/retake-desktop"
```

デスクトップアプリはレビューURLをプロセス引数へ出さず、既存のbrowser workerと同じstdinプロトコルで受け取ります。環境変数を指定しない場合は、従来のPlaywrightウィンドウへフォールバックします

### 検証

```bash
cargo fmt -- --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
cd ui && npm run build
cargo test --manifest-path src-tauri/Cargo.toml
cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings
cd ../workers/web-capture && npm test
```

### リリース

`v`で始まるタグをpushすると、GitHub ActionsがCLI archiveとSHA-256 checksumに加え、Developer IDで署名・Apple公証したmacOS版DMG（Apple Silicon / Intel）を作成し、GitHub Releaseへ公開します

Apple Siliconのジョブでは、同じ署名・公証済みアプリからMCPBと本体同梱ClaudeプラグインZIPも作成します。カタログはZIPのSHA-256を含めて生成します。ZIPを再展開した後にアプリの実行権限・署名・公証を検証し、Claude Codeのアーカイブサイズ上限を超えた場合も公開前に失敗させます

梱包とバージョン照合はNode.jsで実装しています。追加のnpmパッケージは不要です。梱包にはmacOS標準の`zip`と`plutil`を使います。ダミーアプリでのテストは次で実行できます（`zip`と`unzip`が必要です）

```bash
node --test scripts/*.test.mjs
```

リリース時にはCargo・UI・Tauriの各バージョンに加え、`.claude-plugin/plugin.json`と`packaging/mcpb/manifest.json`のバージョン、`.claude-plugin/marketplace.json`のリリースタグURLも揃えてください。ソース内のプラグイン設定は梱包用です。プラグインとして読み込むのは、MCPBを含むリリースZIPを使用してください

```bash
git tag v0.1.0
git push origin v0.1.0
```
