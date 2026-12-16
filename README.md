<h1 align="center"><img src="assets/brand/retake-readme-logo.png" alt="Retake" width="875"></h1>

English · [日本語](README.ja.md)

A browser-based review workspace for commenting on and revising designs, documents, and code produced by AI agents

https://github.com/user-attachments/assets/ed6a4a67-906e-4bab-bbe7-f69023da4999

## Features

- Attach comments to selected regions or points
- Follow an agent's revision progress in real time
- Compare an earlier revision with the latest side by side, with a slider, or as a pixel diff
- Review web pages, HTML, Markdown, images, text, Android and macOS windows, code, PDFs, Pencil exports, and video

See [Review targets and renderers](docs/RENDERERS.md) for supported formats and their required tools

## Installation

### Option 1: macOS desktop app (recommended)

1. Download the DMG for your Mac from the [latest GitHub Release](https://github.com/mj-hd/retake/releases/latest):
   - Apple Silicon (`arm64`): `Retake_*_macos-aarch64.dmg`
   - Intel (`x86_64`): `Retake_*_macos-x86_64.dmg`
2. Open the DMG and copy `Retake.app` to the Applications folder
3. Launch Retake from Applications and click **Install** for the agents you use, or **Install all**
4. Restart those agents after installation

When using an approved release, [verify the build attestation](#release-build-attestations) before opening the DMG

### Option 2: Claude Code plugin (macOS, Apple Silicon only)

The plugin includes the Retake skill and an MCPB containing the signed, notarized `Retake.app`, Node.js, worker dependencies, Chromium, and the review UI. There is no need to install the DMG or CLI first, or to run `claude mcp add`. Use a current Claude Code version with support for MCPB servers and archive plugin sources

```bash
claude plugin marketplace add https://github.com/mj-hd/retake/releases/latest/download/retake-claude-marketplace.json
claude plugin install retake@retake
```

Restart Claude Code, then check `/mcp` for `plugin:retake:retake`. To update, run `claude plugin update retake@retake`. Do not also register the DMG/CLI server or install a second copy of the skill for the same client

The release includes `retake-claude-plugin-macos-aarch64.zip` (skill and MCPB) and `retake-macos-aarch64.mcpb` (server bundle). The marketplace catalog selects a release-tagged plugin ZIP and pins its SHA-256. These artifacts are produced by the updated release workflow; they are not added to older releases automatically. Intel Macs and other operating systems should use the DMG or CLI route instead

For an approved installation, download and [verify the build attestations](#release-build-attestations) for both `retake-claude-marketplace.json` and `retake-claude-plugin-macos-aarch64.zip` from the same approved release. Instead of the latest catalog URL above, register the verified catalog from its local absolute path:

```bash
claude plugin marketplace add "$PWD/retake-claude-marketplace.json"
claude plugin install retake@retake
```

Run this in the directory containing the verified catalog. Claude Code downloads the ZIP named in that catalog and checks its SHA-256. This route does not automatically verify GitHub build attestations. Renderer-specific tools such as ADB and ffmpeg are still separate requirements

### Option 3: CLI (macOS and Linux)

Node.js 22.12 or later, npm, and curl are required for the CLI installation.

#### 1. Install a prebuilt binary

The installer downloads the build for your OS and CPU from GitHub Releases and installs it under `~/.local/share/retake`. macOS (Apple Silicon and Intel) and Linux (arm64 and x86_64) are supported

```bash
curl -fsSL https://raw.githubusercontent.com/mj-hd/retake/main/install.sh | sh
```

It also installs the worker dependencies and Playwright Chromium, then links the executable at `~/.local/bin/retake`. When using an approved version, pin both the installation script and the release artifacts to the same version with the following steps. Replace the example `v0.1.2` with your approved release tag

```bash
export RETAKE_VERSION=v0.1.2
curl -fsSL "https://raw.githubusercontent.com/mj-hd/retake/${RETAKE_VERSION}/install.sh" | sh
```

`install.sh` verifies checksums but does not automatically verify build attestations. If attestation verification is required, download and verify an archive using [the steps below](#release-build-attestations), then extract and use that verified file

Add `~/.local/bin` to `PATH` if it is not already included

<details>
<summary>Build from source instead</summary>

### Source build

Install the tools required by the renderers you intend to use. See [Review targets and renderers](docs/RENDERERS.md) for details

```bash
git clone https://github.com/mj-hd/retake.git
cd retake
export RETAKE_ROOT="$(pwd -P)"

cargo build --locked --release -p retake-server
(cd ui && npm ci && npm run build)
(cd workers/web-capture && npm ci --ignore-scripts --legacy-peer-deps && npm run build:mermaid && npx playwright install chromium)
```

The build generates the Mermaid browser bundle from the locked dependencies. The CLI and app include the generated bundle; the worker does not download scripts to render diagrams.

</details>

#### 2. Install the Skill

For manual CLI setup, copy the [Agent Skills](https://agentskills.io/) directory `.agents/skills/retake/` from a checkout of the same Retake release into your client's user-level skills directory. See [Link the local Skill](#link-the-local-skill) for the directories and a symlink alternative when using a source checkout

This installs the instructions only; also register the MCP server below. The desktop app installs both for supported clients, while the Apple Silicon Claude Code plugin above bundles both without a separate CLI installation

#### 3. Register the MCP server

The commands below use the prebuilt binary. For a source build, replace `$HOME/.local/bin/retake` in the command with `$RETAKE_ROOT/target/release/retake`. The UI and worker are discovered automatically from the executable location

#### Claude Code

This is the manual CLI route. Skip it if you installed the Claude Code plugin or registered Retake through the desktop app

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

Add retake under `mcp` in the user config at `~/.config/opencode/opencode.json`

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

Add retake under `mcp.servers` in the user config at `~/.config/opencode/opencode.json`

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

If `retake` is not found, use an absolute path such as `~/.local/bin/retake`. Keep machine-specific paths only in the user config and never in a project's `opencode.json`

## Release build attestations

CLI archives, DMGs, the MCPB, the Claude plugin ZIP, and its marketplace catalog produced by the release workflow containing this configuration receive build attestations through [GitHub Artifact Attestations](https://docs.github.com/en/actions/security-for-github-actions/using-artifact-attestations/using-artifact-attestations-to-establish-provenance-for-builds). Attestations are not automatically added to previously published artifacts

Verification requires an authenticated GitHub CLI supporting the `gh attestation verify` options below. Obtain the version and full 40-character commit SHA from your review and approval records, not solely from information downloaded alongside the artifact. The example `v0.1.2` does not imply that this version has an attestation

```bash
export RETAKE_VERSION=v0.1.2
RETAKE_COMMIT='<approved-40-character-commit-sha>'
RETAKE_ARTIFACT="Retake_${RETAKE_VERSION#v}_macos-aarch64.dmg"
# For the CLI: RETAKE_ARTIFACT=retake-macos-aarch64.tar.gz
# For the plugin: RETAKE_ARTIFACT=retake-claude-plugin-macos-aarch64.zip
# Also verify its catalog: RETAKE_ARTIFACT=retake-claude-marketplace.json
# For the standalone bundle: RETAKE_ARTIFACT=retake-macos-aarch64.mcpb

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

Adjust the filename for your OS and CPU. Only open or extract the file after verification succeeds. Do not use an artifact as an approved release if its attestation is missing or verification fails

Verification checks the artifact digest, issuing repository and workflow, tag, and source commit. It does not guarantee code safety or reproducible builds, nor does it cover npm dependencies or browsers downloaded separately during CLI installation

## Usage

Start your agent in the project you want to review, then name the target

```text
Retake README.md
```

1. A dedicated review window opens
2. Select a region or point, add comments, and submit
3. After the agent makes changes, inspect the new revision in the same window

## Development

See [Architecture](docs/ARCHITECTURE.md) for internals and the review lifecycle

### Link the local Skill

To make local edits available immediately, create user-level symlinks:

```bash
mkdir -p "$HOME/.claude/skills" "$HOME/.codex/skills" \
  "$HOME/.gemini/skills" "$HOME/.config/opencode/skills"
ln -sfn "$RETAKE_ROOT/.agents/skills/retake" "$HOME/.claude/skills/retake"
ln -sfn "$RETAKE_ROOT/.agents/skills/retake" "$HOME/.codex/skills/retake"
ln -sfn "$RETAKE_ROOT/.agents/skills/retake" "$HOME/.gemini/skills/retake"
ln -sfn "$RETAKE_ROOT/.agents/skills/retake" "$HOME/.config/opencode/skills/retake"
```

### Tauri desktop preview (macOS)

The desktop proof of concept in `ui/src-tauri` runs the existing React UI in a Tauri window

```bash
cd ui
npm ci
npm run desktop:build
open src-tauri/target/release/bundle/macos/Retake.app
```

`desktop:build` bundles Playwright's installed headless Chromium as a private app resource. If it is missing, first run `npx playwright install chromium-headless-shell` in `workers/web-capture`

To use the built Retake.app instead of Chrome from a development MCP server, point it at the executable inside the app bundle

```bash
export RETAKE_DESKTOP_BIN="$RETAKE_ROOT/ui/src-tauri/target/release/bundle/macos/Retake.app/Contents/MacOS/retake-desktop"
```

The desktop app receives the review URL over stdin rather than exposing it in process arguments. Without this environment variable, retake falls back to the existing Playwright review window

### Validation

```bash
cargo fmt -- --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
cd ui && npm run build
cargo test --manifest-path src-tauri/Cargo.toml
cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings
cd ../workers/web-capture && npm test
```

### Releasing

Pushing a tag beginning with `v` makes GitHub Actions publish CLI archives and SHA-256 checksums together with Developer ID-signed and Apple-notarized macOS DMGs for Apple Silicon and Intel

The Apple Silicon job also packages the same signed, notarized app into an MCPB and a self-contained Claude plugin ZIP. It generates a catalog with the ZIP's SHA-256, verifies app permissions, signing, and notarization after extracting the ZIP, and fails before publishing if the plugin exceeds Claude Code's archive limits

Packaging and version checks use Node.js without additional npm packages. Packaging uses macOS's built-in `zip` and `plutil`. Run the fixture tests with the following command (`zip` and `unzip` are required):

```bash
node --test scripts/*.test.mjs
```

For each release, keep the Cargo, UI, and Tauri versions aligned with `.claude-plugin/plugin.json`, `packaging/mcpb/manifest.json`, and the release-tag URL in `.claude-plugin/marketplace.json`. The source plugin manifest is a packaging input; load the release ZIP containing the MCPB rather than loading the source directory as a plugin

```bash
git tag v0.1.0
git push origin v0.1.0
```
