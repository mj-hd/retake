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

### 選択肢2：Claude Codeプラグイン（macOS・Apple Silicon専用）

スキルとRetake本体を同梱しています。最新版のClaude Codeを利用してください

```bash
claude plugin marketplace add https://github.com/mj-hd/retake/releases/latest/download/retake-claude-marketplace.json
claude plugin install retake@retake
```

Claude Codeを再起動してください。更新には`claude plugin update retake@retake`を使います

### 選択肢3：CLI（macOS / Linux）

CLI版のインストールにはNode.js 22.12以降、npm、curlが必要です。

#### 1. ビルド済みバイナリをインストール

GitHub ReleasesからOS・CPUに合うビルドを取得し、`~/.local/share/retake`へインストールします。macOS（Apple Silicon / Intel）とLinux（arm64 / x86_64）に対応しています

```bash
curl -fsSL https://raw.githubusercontent.com/mj-hd/retake/main/install.sh | sh
```

インストーラーはworkerの依存関係とPlaywright Chromiumもセットアップし、`~/.local/bin/retake`へリンクを作ります。バージョンを指定する場合は、`RETAKE_VERSION`を使います

```bash
export RETAKE_VERSION=v0.1.5
curl -fsSL "https://raw.githubusercontent.com/mj-hd/retake/${RETAKE_VERSION}/install.sh" | sh
```

`~/.local/bin`が`PATH`に含まれていない場合は追加してください

LinuxではChromiumをサンドボックス付きで起動します。Ubuntu 23.10以降は既定でこれを制限しているため、Web・HTML・Markdownの取り込みが`No usable sandbox`で失敗したり、レビュー画面が自動で開かなかったりすることがあります。許可する方法は[Chromiumの案内](https://chromium.googlesource.com/chromium/src/+/main/docs/security/apparmor-userns-restrictions.md)を参照してください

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
(cd workers/web-capture && npm ci --ignore-scripts --legacy-peer-deps && npm run build && npx playwright install chromium)
```

</details>

#### 2. Skillのインストール

手動でCLIをセットアップする場合は、同じRetakeリリースをチェックアウトしたソース内の`.agents/skills/retake/`を、利用するクライアントのユーザー用スキルディレクトリへコピーしてください。同梱スキルは[Agent Skills](https://agentskills.io/)形式です。配置先と、ソースから利用する場合のシンボリックリンクの例は[ローカルSkillをリンク](#ローカルskillをリンク)を参照してください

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

CLI用アーカイブ、DMG、MCPB、ClaudeプラグインZIPとカタログのビルド証明は、[GitHub Artifact Attestations](https://docs.github.com/en/actions/security-for-github-actions/using-artifact-attestations/using-artifact-attestations-to-establish-provenance-for-builds)で確認できます

GitHub CLIで認証し、確認済みのリリースタグと40桁のコミットSHAを指定します

```bash
export RETAKE_VERSION=v0.1.5
RETAKE_COMMIT='<40-character-commit-sha>'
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

`RETAKE_ARTIFACT`は利用するOS・CPUと配布形式に合わせて変更します。CLI用アーカイブは検証後に展開します

Claude Codeプラグインの場合は、同じリリースのプラグインZIPとカタログを検証し、カタログのあるディレクトリで実行します

```bash
claude plugin marketplace add "$PWD/retake-claude-marketplace.json"
claude plugin install retake@retake
```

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

### デスクトップアプリのビルド（macOS）

デスクトップアプリは`ui/src-tauri`にあります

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
cd ui && npm test && npm run build
cargo test --manifest-path src-tauri/Cargo.toml
cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings
cd ../workers/web-capture
npx playwright install chromium-headless-shell
RETAKE_TEST_BROWSER=1 npm test
node --test tests/review-ui.test.mjs
```

### リリース

`v`で始まるタグをpushすると、GitHub ActionsがCLI archiveとSHA-256 checksumに加え、Developer IDで署名・Apple公証したmacOS版DMG（Apple Silicon / Intel）を作成し、GitHub Releaseへ公開します

Apple Siliconのジョブでは、同じアプリからMCPBと本体同梱ClaudeプラグインZIPも作成します。カタログはZIPのSHA-256を含めて生成します。ZIPを再展開した後にアプリの実行権限・署名・公証を検証し、Claude Codeのアーカイブサイズ上限を超えた場合も公開前に失敗させます

梱包とバージョン照合はNode.jsで実装しています。追加のnpmパッケージは不要です。梱包にはmacOS標準の`zip`と`plutil`を使います。ダミーアプリでのテストは次で実行できます（`zip`と`unzip`が必要です）

```bash
node --test scripts/*.test.mjs
```

リリース時にはCargo・UI・Tauriの各バージョンに加え、`.claude-plugin/plugin.json`と`packaging/mcpb/manifest.json`のバージョン、`.claude-plugin/marketplace.json`のリリースタグURLも揃えてください。ソース内のプラグイン設定は梱包用です。プラグインとして読み込むのは、MCPBを含むリリースZIPを使用してください

```bash
git tag v0.1.0
git push origin v0.1.0
```
