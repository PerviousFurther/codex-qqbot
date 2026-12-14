# Current handoff

Current behavior is documented in [README.md](README.md), module contracts in [docs/architecture.md](docs/architecture.md), and development constraints in [AGENTS.md](AGENTS.md). Git retains implementation history.

## Deployment ownership and locations

The operator deploys and validates live QQ behavior. SnowLuma is the active transport; official QQBot integration is removed. Keep current-account administrator bindings explicit (`SNOWLUMA_ADMIN_QQS`) and never inherit retained OpenID grants. Preserve volumes, runtime records, credentials, models, grants, preferences, schedules and stopped tasks during updates; do not enable features or resume stopped groups. Leave `cloudcli`/`cloudflared` untouched and avoid broad Docker prune.

- Source and Compose: `/home/YUE___/llm-bot`, project `llm-watch-video`, services `bot` and `snowluma`.
- Runtime directory: `/home/YUE___/llm-bot/runtime` → `/data` (business state `/data/state`, shared notes `/data/state/notes`, workspace files `/data/state/files/<scope-hash>`, shared browser cookies `/data/state/web-cookies/shared.sqlite`, isolated Codex home `/data/codex`, isolated Antigravity CLI home `/data/agy`).
- Host models: `/home/YUE___/llm-bot/models` → `/models` (read-only).
- Shared read-only mounts: `${WATCH_HOST_NODE_MODULES_DIR:-./node_modules}` → `/app/node_modules` (must match `package-lock.json`), `/opt/host-libs` (`blas`, `lapack`, `pulseaudio`), `ffmpeg`/`ffprobe`, fonts, public CA bundle, and Codex/AGY/Playwright/project mounts. Application runs on Debian 13 amd64 as a non-root user with a read-only filesystem.
- Retained external gateway resources: `llm-snowluma-trial_gateway-data`, `llm-snowluma-trial_qq-config`, `llm-snowluma-trial_qq-data` and `llm-snowluma-trial_default`. Never run `down -v` for an ordinary stop.

## Application update

From `/home/YUE___/llm-bot`, rebuild and recreate only the application container (do not recreate `snowluma`):

```bash
docker compose up -d --build --no-deps bot
```

Pending source updates for the next `bot` build include the modular multi-driver LLM layer (`AgentRouter` + `AgentTurnRunner` + `CodexDriver` + `AgyDriver` + optional `ClaudeDriver`), `send_reply` paragraph splitting / backend-injected `turn_id`, background `send_file` jobs with `upload_file=true`, bot-mute tracking (`group_ban` + connect-time `get_group_member_info`), scheduled-sharing run feedback and QQ image redirect diagnostics. Offline checks pass; live QQ/model/browser validation remains with the operator.

To expose Antigravity CLI (`agy`) models in `/models` using the local host OAuth token without sharing the host SQLite conversation DB:

```bash
sudo install -d -o 10001 -g 10001 -m 0700 ./runtime/agy/.gemini/antigravity-cli
sudo install -o 10001 -g 10001 -m 0600 ~/.gemini/antigravity-cli/antigravity-oauth-token ./runtime/agy/.gemini/antigravity-cli/antigravity-oauth-token
```

Optional Claude Code backend (disabled by default). The container reuses the host Claude Code npm install read-only (`WATCH_HOST_ANTHROPIC_DIR` → `/opt/host-anthropic`, `claude-code/bin/claude.exe`, last observed 2.1.332), shared with the host developer CLI, so host upgrades change the bot's CLI too. Its isolated home is `/data/claude` (host `./runtime/claude`); never point it at a developer `~/.claude`. To enable, add to `.env` then rebuild only `bot`:

```text
WATCH_CLAUDE_ENABLED=true
# optional credential; without one the CLI uses its own login in ./runtime/claude
ANTHROPIC_API_KEY=...
CLAUDE_CODE_OAUTH_TOKEN=...   # from `claude setup-token`
# optional: WATCH_CLAUDE_MODELS=claude-opus-5-5,claude-sonnet-5-5,claude-haiku-5-5
```

To use a saved login instead, log in once against the isolated home (not the developer `~/.claude`), then fix ownership for the container user: `CLAUDE_CONFIG_DIR="$PWD/runtime/claude" claude` → `/login`, then `sudo chown -R 10001:10001 ./runtime/claude`. An environment credential takes precedence over the saved login.

AGY likewise accepts an optional `GEMINI_API_KEY`/`GOOGLE_API_KEY` from `.env` (which also enables the backend) and otherwise uses the copied OAuth token below. Which source agy prefers when both exist, and the model list in API-key mode, are unverified. Codex is unchanged: `codex app-server` authenticates only from `auth.json` in its isolated home (`codex login`); its environment API-key support appears limited to `codex exec`.

Only offline stub checks exist (`scripts/check-claude-driver.mjs`). Live items for the operator: the CLI accepts `--setting-sources ""` and `--json-schema` together with `--tools WebSearch`; the `system/init` tool list contains only `WebSearch`, `StructuredOutput` and `mcp__video__*` (otherwise every turn fails with `RESTRICTED_RUNTIME_REQUIRED`); the `video` MCP server reports `connected`; model switching via `/model`, session resume and `/debug` error codes. The offline cleanup accepts `--claude-home` and clears only session transcripts/caches there.

## SnowLuma gateway

`compose.yaml` builds `llm-watch-video-snowluma:xml-forward-v1` via `deploy/Dockerfile.snowluma` over the pinned upstream manifest `sha256:29536cd34e9c9c3f8a942be4e5cd6a17d366acd9b2096aa56b5863d024a80d23`, patching the XML forward decoder to accept both bare UUID and `MultiMsg_UUID` filenames. The gateway uses dedicated QQ volumes, 1,536-MiB memory limit, 1-GiB `/dev/shm`, `unless-stopped` restart, and private-network OneBot listeners (no host-published OneBot ports).

Gateway rebuild/recreate (only when gateway changes require it; obtain an idle seal via the maintenance lease first):

```bash
docker compose build snowluma
docker compose up -d --no-deps --no-build snowluma
```

To update the full comma-separated list of personal administrator QQ accounts (requires Node 24.22.1+ and a single configured gateway account):

```bash
node scripts/configure-snowluma.mjs --admin YOUR_PERSONAL_QQ
```

SSH tunnel for noVNC (`16081`) and SnowLuma WebUI (`15099`), plus local credential lookup (never paste passwords or QR images into chat):

```bash
ssh -N -L 16081:127.0.0.1:16081 -L 15099:127.0.0.1:15099 YUE___@SERVER_ADDRESS
docker compose logs --no-color snowluma | rg 'remote desktop password:|远程桌面密码:|initial credentials|临时密码'
```

Metadata-only health checks and safe stop:

```bash
docker compose ps
docker stats --no-stream
docker inspect --format '{{.State.Status}} OOMKilled={{.State.OOMKilled}} Restarts={{.RestartCount}}' llm-watch-video-snowluma-1
docker compose stop snowluma
```

Optional host memory watcher (samples Docker memory metadata only; requests an idle drain at >=85% for 5 minutes before restarting the gateway):

```bash
sudo install -m 0644 deploy/snowluma-memory.service /etc/systemd/system/snowluma-memory.service
sudo systemctl daemon-reload
sudo systemctl enable --now snowluma-memory.service
# Stop: sudo systemctl disable --now snowluma-memory.service
```

## Changing the logged-in QQ account

1. Stop the application: `docker compose stop bot`.
2. Sign out and log into the target QQ account via noVNC (`http://127.0.0.1:16081/`), then configure its authenticated private-network HTTP/WS listeners in SnowLuma WebUI (`http://127.0.0.1:15099/`).
3. Sync `SNOWLUMA_ACCOUNT_ID`, `SNOWLUMA_HTTP_URL`, `SNOWLUMA_WS_URL`, `SNOWLUMA_HTTP_TOKEN`, `SNOWLUMA_WS_TOKEN` and `SNOWLUMA_ADMIN_QQS` in `.env` (never print tokens).
4. Recreate `snowluma` only if saved startup settings changed (`docker compose up -d --force-recreate snowluma`), then run `docker compose up -d --build --no-deps bot` and explicitly authorize groups via `/help` and `/groups`. Account-qualified identities isolate prior grants and records; global persona and shared notes remain shared.

## Local audio

Compose enables `WATCH_AUDIO_RUNTIME=true` with defaults:

```text
WATCH_AUDIO_MODEL_DIR=/models/sherpa-onnx-qwen3-asr-0.6B-int8-2026-03-25
WATCH_AUDIO_VAD_MODEL=/models/silero_vad.onnx
```

`scripts/download-audio-models.sh` is only for explicitly requested installation. See [docs/audio-decoder.md](docs/audio-decoder.md) for budgets and configuration.

## Domain snapshot maintenance

Runtime uses committed `lib/web-domains/v2fly.json`, its MIT notice, the curated base (`lib/web-domains/base.json`), and the administrator exact-host overlay. No runtime upstream updater exists.

```bash
# Initial checkout
git submodule update --init --depth 1 vendor/v2fly-domain-list-community

# Explicitly requested database update
git submodule update --remote --checkout --depth 1 vendor/v2fly-domain-list-community
node scripts/update-web-domains.mjs
node scripts/update-web-domains.mjs --check
node scripts/check-web-domains.mjs
node scripts/check-web-access.mjs
git diff --submodule=log
```
