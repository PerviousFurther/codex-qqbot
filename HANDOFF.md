# Current handoff

## Nested XML forward decoder deployment (2026-11-17)

The user explicitly authorized deploying and testing the nested-forward fix. Compose now builds `llm-watch-video-snowluma:xml-forward-v1` with `deploy/Dockerfile.snowluma`, derived from the same pinned upstream manifest. The build checks the original runtime bundle hash, accepts bare UUID as well as `MultiMsg_UUID` XML forward filenames, and runs synthetic checks against the actual decoder and attached-body cache collector. Existing QQ volumes, login files, ports, resource/security settings and application mounts are unchanged. No dependencies are installed. The upstream Node binary retains its runtime capabilities; an ordinary temporary copy runs the patch during the build.

From `/home/YUE___/llm-bot`, build with `docker compose build snowluma`. After obtaining an idle seal through the existing host maintenance lease, recreate only the gateway with `docker compose up -d --no-deps --no-build snowluma`, then release the lease and verify authenticated OneBot/application reconnection. Do not redeploy the application for this gateway-only change. Existing XML-only stored cards are not automatically rewritten; resend a forward after recovery to capture corrected references.

Deployment: the gateway was recreated after an acknowledged idle seal; the application container was not restarted. The patched runtime hash is `6f0fb53e59cf29da95d041bdc0e3d2ae896cc2034055f1e7e8db5dec5d8cbd7e`. The operator subsequently confirmed that QQ was logged in and the model successfully read the nested forward. This supersedes the initial awaiting-readiness/OneBot-unavailable observation. Saved permissions/features/stops were not changed; no test messages, history searches, media downloads, record rewrites or cleanup were performed by the agent. Later regression work uses synthetic data only, without another deployment.

Validation: image build and its pinned-source decoder/cache checks, gateway syntax, Compose configuration, offline content-codec and detail-image checks passed. The detail-image checkpoint now follows both bare-UUID and prefixed-UUID 32-layer chains through the real SDK HTTP response decoder, token-bound IPC, canonical storage and model-visible detail/pixels. With `--snowluma-bundle PATH`, it starts with the actual patched gateway XML decoder, attached-body collector and forward-to-OneBot serializer. Default execution uses synthetic gateway wire responses. Both modes check shallow acquisition, retained-body reuse, image opt-out/pixels and acquisition-key/URL suppression. Missing attached bodies remain unavailable. The operator confirms live nested reading works; a QQ protocol change has not been established.

## Deployment status and validation

The operator supplied successful `docker compose up -d --build --no-deps bot` output after cf232ec on 2026-11-13: the application image built and its container was recreated/started. The build also included the existing working-tree changes. This startup observation supersedes older service-state observations in the host setup notes below; it does not establish live QQ/model/browser behavior. No service action was performed during this cleanup.

Current behavior is documented in [README.md](README.md), module contracts in [architecture](docs/architecture.md), and constraints in [AGENTS.md](AGENTS.md). Git retains implementation history. SystemPromptSettings and the administrator-editable system prompt plus persona own model behavior; shared Markdown notes are untrusted reference data, with no seeded/injected guide. Web approval commands use exact hosts or root URLs, and pending reviews are announced once per source turn. Browser operations continuously await encountered gates without replaying actions. The three-host-per-turn and aggregate sixty-second-per-operation approval limits remain. A notification suppression defect was reproduced/fixed offline; a queue deadlock and the sole cause of the reported live timeout have not been established.

This cleanup removes the retired per-chat JSON cookie importer and its initialization-marker logic. `web-cookies/shared.sqlite` is the only active browser cookie store; existing shared cookies are preserved. Old per-chat JSON jars are left on disk unused and are no longer imported on a fresh installation. An installation with only that obsolete format must explicitly log in again; no automatic migration, rewrite or deletion is provided. Existing SQLite metadata tables may remain unused without being dropped.

Validation: the offline web-session, web-renderer, web-access-request and MCP-codec checkpoints, changed-module syntax/import checks and whitespace checks pass. Current cookie checks cover persistence, cross-process transactional merges, logout/stale-write protection and renderer synchronization; obsolete-format-only fixtures were removed. No browser/model/QQ call, runtime-data read/mutation, dependency/image cleanup or service restart was performed. The operator validates live sequential approval prompts, website login continuity and QQ replies after deployment. Preserve saved stops/features and do not enable background work during updates.

## Shared dependency mounts

The application runs on Debian 13 amd64 as a non-root user with a read-only filesystem. Main npm packages come from `${WATCH_HOST_NODE_MODULES_DIR:-./node_modules}` mounted read-only at `/app/node_modules`; startup requires versions matching the image lockfile. The separate opt-in audio runtime stays in the image. Coordinate host package upgrades across consumers and preserve the read-only Codex/Playwright/project/model mounts.

MCP, ffprobe and ffmpeg subprocesses forward only their required environment, including PATH and optional LD_LIBRARY_PATH. Keep `/opt/host-libs` and its `blas`, `lapack` and `pulseaudio` search directories; the shared media binaries, fonts and public CA bundle come from read-only host mounts. Do not duplicate dependencies or modify cloudcli/cloudflared as part of bot maintenance.

## Application update

The user deploys from `/home/YUE___/llm-bot`:

```bash
docker compose up -d --build --no-deps bot
```

The cookie-import cleanup requires this next build. Do not recreate the gateway for application-only updates. Preserve volumes, runtime records, credentials, models, grants, preferences, schedules and stopped tasks. Do not run broad Docker prune or remove shared host dependencies. cloudcli/cloudflared remain outside this application's update scope.

## Pending application deployment (2026-11-19)

Source changes awaiting `docker compose up -d --build --no-deps bot` (application only; do not recreate the gateway):

- File publication passes `upload_file=true` after the stream upload, matching the pinned SDK helpers. Previously files and `/debug` TXT exports were archived as accepted without a visible chat file.
- `send_file` jobs are conversation-owned background tasks in the main controller: they outlive the starting turn, are listed by the new `list_background_tasks` tool, report results as `background_task` inbox events and are interrupted (with a recorded cause) by stops, revocation, maintenance, departure and disconnects. The list is in memory only; restarting the service clears it without replaying anything.
- Scheduled sharing turns emit the same run feedback as discussion batches under the source `toolMonitor` switch.
- QQ image download failures now separate redirects (`IMAGE_REDIRECT_REJECTED`) from expiry/rejection and record the HTTP status, including inline `get_message_detail` preview failures (`mcp_image_failed`). Metadata-only inspection of the affected group showed failing JPEG and working PNG pointers share host, appid, rkey length and parameters; after deployment, reproduce one JPEG read and check `/debug` for the code and status before choosing a fix.

- Bot mutes are tracked from `group_ban` notices and a read-only `get_group_member_info` check on startup/reconnect: muted groups keep collecting but start no model work, are never stopped with `SEND_FAILED`, and resume on the next new message after the lift. The gateway's notice and member-info field names are unverified; after a real mute, check `/debug` for `group_mute_changed`, `group_mute_check_failed` or `notice_unhandled` (fixed type tokens only).

Offline checks pass; no service was restarted and no live QQ/model/browser action was taken. The operator validates live file delivery (including `/debug`), cross-turn file notices and scheduled-sharing feedback after deployment.

## Notes and file storage paths

Shared notes (`area=memory`) live in `WATCH_DATA_DIR/notes`; scoped workspace files (`area=workspace`) live in `WATCH_DATA_DIR/files/<scope-hash>` (host `runtime/state/notes` and `runtime/state/files/<scope-hash>`). Scoped and offline cleanup remove `files` and preserve `notes`. The former `memory` and `workspace` storage directories are no longer read or cleared; no automatic migration is provided. This deployment already runs these paths (included in the 2026-11-13 build), and metadata-only inspection found no old directories.

## Deployment ownership and locations

The user deploys and validates live QQ behavior. SnowLuma is the active transport; official QQBot integration is removed. Keep current-account administrator bindings explicit and never inherit retained OpenID grants. Existing data and credentials remain preserved.

- Source and retained application Compose: `/home/YUE___/llm-bot`, project/service `llm-watch-video` / `bot`. Compose/Dockerfile remain for the reusable application core, with the new SnowLuma adapter; the official adapter remains removed.
- Runtime directory: `/home/YUE___/llm-bot/runtime` → `/data`; business state `/data/state`; isolated Codex home `/data/codex`; former credentials remain untouched. Runtime is excluded from Git and build inputs.
- Host models: `/home/YUE___/llm-bot/models` → `/models`, read-only. Existing Codex/Playwright/project mounts and Debian 13 non-root/read-only application settings remain intact. Do not rebuild duplicate shared dependencies or change cloudcli/cloudflared.
- `.env` is preserved. Official `QQBOT_*` credentials/settings have no reader in the application startup; the example no longer advertises them. `WATCH_ADMIN_OPENIDS` and retained `admin.json` no longer supply administrator authorization. SnowLuma requires account-qualified identities and explicit SNOWLUMA_ADMIN_QQS binding, never automatic reuse of saved OpenID grants.

Keep the external gateway resources `llm-snowluma-trial_gateway-data`, `llm-snowluma-trial_qq-config`, `llm-snowluma-trial_qq-data` and `llm-snowluma-trial_default`. Their retained names do not authorize replacement or deletion. Do not recreate or clear existing storage during updates.

## SnowLuma application migration and deployment

The running gateway restart policy was changed to `unless-stopped` without restarting it. The memory watcher is prepared, not installed or enabled. The operator supplied one personal QQ administrator; the setup helper saved that explicit binding in ignored `.env`, along with existing gateway tokens. Both saved gateway configurations now bind OneBot to the private network, report array messages, suppress self reports and disable `#sl`. The files were verified without printing credentials. The gateway was subsequently recreated and the operator completed QQ login. Both private-network listeners and application connection are now verified. Last metadata-only sample was approximately 898 MiB / 1,536 MiB with no OOM/restart. GPU/software rasterizer/compositing disable flags were present. These observations do not prove long-term memory stability.

From the source directory, use Node 24.22.1 or a newer SDK-supported runtime. Initial binding is already saved. To change or add administrators later, supply the full desired comma-separated list of **personal QQ accounts**, not the logged-in bot account:

```bash
node scripts/configure-snowluma.mjs --admin YOUR_PERSONAL_QQ
```

This operator-only helper reads the single existing account configuration inside the gateway, preserves its HTTP/WS tokens, writes private-network array-format listeners, disables self reporting and the built-in `#sl` responder, and updates ignored `.env` without printing tokens. It rejects missing/ambiguous listeners/accounts. Writes are atomic per file, not a distributed transaction; after any failure rerun the helper before deployment. It never reads chats, connects the bot, starts a model or restarts a service. Existing unrelated `.env` values remain intact. New-channel group/private defaults do not inherit legacy identity grants. Keep retained volumes and runtime state.

Apply the gateway configuration, then deploy the app:

```bash
docker compose up -d --force-recreate snowluma
docker compose up -d --build bot
```

The app joins `llm-snowluma-trial_default`; OneBot ports are not published on the host. Existing read-only/non-root app security and shared mounts remain. Login persistence is retained, but an upstream restart may require operator verification/login again. Send `/help` from the bound administrator account; authorize each new group and its collection/participation switches explicitly. Test private/group text, faces, cards, images/files and nested delivered records manually. Unknown forwarded bodies are still explicit unread references, not automatically fetched. Do not enable old groups or background settings as part of migration.

After the app is configured/running, activate the host memory watcher:

```bash
sudo install -m 0644 deploy/snowluma-memory.service /etc/systemd/system/snowluma-memory.service
sudo systemctl daemon-reload
sudo systemctl enable --now snowluma-memory.service
```

The unit uses this checkout and the existing host Node path. It samples only Docker memory metadata. At >=85% for five minutes, it asks the app to drain and waits up to ten minutes. Existing work may finish; new background starts pause. Incoming traffic cancels an unsealed attempt. Only an acknowledged idle seal permits a gateway restart. Failed/busy attempts wait one hour; no forced task cancellation. A renewable two-minute socket lease releases admission if the watcher fails. The socket is 0600 and contains no message bodies or credentials. The application has no Docker socket or host restart permission. Stop automatic high-memory recovery with `sudo systemctl disable --now snowluma-memory.service`; Docker crash recovery remains separate. Do not intentionally trigger a live memory restart for automated testing.

## SnowLuma gateway deployment

The root `compose.yaml` owns both `bot` and `snowluma`. The gateway retains its independent security/resource settings, loopback desktop/WebUI ports and dedicated existing QQ volumes; it does not mount project/runtime/model directories or inherit application credentials. The former separate trial Compose file is removed. The retained external network and volumes must already exist; ordinary updates must not replace them.

The upstream multi-platform image manifest is pinned to `sha256:29536cd34e9c9c3f8a942be4e5cd6a17d366acd9b2096aa56b5863d024a80d23` (resolved 2026-10-29). Its amd64 compressed layers total approximately 702 MiB; installed size is larger and has not been measured. Configuration follows [upstream Docker deployment](https://snowluma.github.io/zh/docs/guide/deploy/docker) and framework source commit `3f388b17f8baf47b4c2c9606b8a3121eb8599fef`. This upstream image uses Bookworm and a root bootstrap/supervisor, with QQ and SnowLuma running as UID 1000. Its writable filesystem, SYS_PTRACE and unconfined seccomp belong only to this isolated third-party trial. The existing Debian 13 non-root/read-only application is unchanged. Do not apply these settings to the application bot. No Docker socket, host PID namespace or host process injection is configured.

The trial has a 1,536-MiB memory limit, 1-GiB shared-memory capacity (usage counts toward container memory), `unless-stopped` container restart, bounded logs, independent Compose-scoped persistent volumes and no published OneBot ports. At preparation the host had about 2.9 GiB available RAM, no swap and 25 GiB free disk. This is a trial budget, not a verified QQ memory requirement; peak usage and long-term compatibility remain untested. The user subsequently deployed this trial and reports successful QQ login and process injection. Metadata-only inspection found no OOM or restart; the observed idle container usage was approximately 865 MiB after login.

From `/home/YUE___/llm-bot`, start only the gateway when explicitly required:

```bash
docker compose up -d snowluma
```

On the operator's own computer, open an SSH tunnel using the normal server address:

```bash
ssh -N -L 16081:127.0.0.1:16081 -L 15099:127.0.0.1:15099 YUE___@SERVER_ADDRESS
```

The operator opens `http://127.0.0.1:16081/` locally for noVNC. Retrieve initial passwords locally on the server (do not paste passwords, QR codes or full logs into chat):

```bash
docker compose logs --no-color snowluma | rg 'remote desktop password:|远程桌面密码:|initial credentials|临时密码'
```

Use the remote-desktop password to view the QQ window, scan its QR code with the intended phone QQ account, and complete any verification in QQ yourself. This logs in a regular QQ account; the official bot AppID/secret cannot be used. Then open `http://127.0.0.1:15099/` for SnowLuma WebUI, using the initial credentials shown in the local log. Upstream documents automatic hook loading after login. The application uses the authenticated direct WebSocket and HTTP listeners configured above; no reverse reports, extra plugins or model integrations are needed. Login persistence uses the three dedicated volumes; never run `down -v` for an ordinary stop.

Metadata-only checks after startup:

```bash
docker compose ps
docker stats --no-stream
docker inspect --format '{{.State.Status}} OOMKilled={{.State.OOMKilled}} Restarts={{.RestartCount}}' llm-watch-video-snowluma-1
```

Stop the trial while retaining login state:

```bash
docker compose stop snowluma
```

Compose configuration and static isolation/resource checks passed. Login and injection were performed/confirmed by the user. Application integration is deployed with an explicit new-channel administrator binding and authenticated private OneBot access. No real chat inspection or test message send was performed during startup validation. The upstream `#sl` responder is disabled in both saved gateway configurations; its live behavior remains operator-validated.

## Local audio

The user reports local speech recognition and the visual asynchronous media flow work. Model weights are already installed; no download or live recognition test is pending. Detailed native resource measurements and the newer QQ-video speech branch still need user validation. The user has requested general website integration. Browser HTML video/audio reading and checked public-file decoding are implemented in source; authenticated/segmented browser stream capture for ASR is not supported. Live compatibility and native-resource validation remain with the user.

Compose enables `WATCH_AUDIO_RUNTIME=true` and defaults to:

```text
WATCH_AUDIO_MODEL_DIR=/models/sherpa-onnx-qwen3-asr-0.6B-int8-2026-03-25
WATCH_AUDIO_VAD_MODEL=/models/silero_vad.onnx
```

Explicit environment values override these defaults. The opt-in native audio package is installed during image build; ffmpeg and system libraries use the read-only host mounts, and weights are separate. `scripts/download-audio-models.sh` is only for explicitly requested installation. See [audio decoder](docs/audio-decoder.md) for budgets and configuration. Last reported host resources were about two CPU threads/3.8 GiB RAM; the default container limit is 2 GiB. These are historical observations, not a current capacity measurement.

## Domain snapshot maintenance

Runtime uses committed `lib/web-domains/v2fly.json` and its MIT notice, plus the curated base and administrator exact-host overlay. The pinned upstream revision is recorded in Git and generated snapshot metadata. The selected snapshot contains forum/social grants and adult exclusions; domain filtering and model guidance do not classify every page on mixed-content sites.

Initialize the pinned source after cloning:

```bash
git submodule update --init --depth 1 vendor/v2fly-domain-list-community
```

Only for an explicitly requested database update:

```bash
git submodule update --remote --checkout --depth 1 vendor/v2fly-domain-list-community
node scripts/update-web-domains.mjs
node scripts/update-web-domains.mjs --check
node scripts/check-web-domains.mjs
node scripts/check-web-access.mjs
git diff --submodule=log
```

Review and commit the pointer, snapshot and license together. The compiler requires clean official-origin inputs, resolves includes/filters/affiliations, excludes unsupported or overly broad grants and preserves adult denials. Invalid input fails before atomic publication. Updating the submodule alone does not change runtime access. No runtime upstream updater is supported.

## Changing the logged-in QQ account

The operator performs login and service changes. Stop the application with `docker compose stop bot`, then use the existing noVNC page to sign out and log into the intended QQ account. Configure that account’s authenticated HTTP/WS listeners in SnowLuma WebUI on the private Compose network. Synchronize `.env` values `SNOWLUMA_ACCOUNT_ID`, `SNOWLUMA_HTTP_URL`, `SNOWLUMA_WS_URL`, `SNOWLUMA_HTTP_TOKEN` and `SNOWLUMA_WS_TOKEN` with the selected account. `SNOWLUMA_ADMIN_QQS` lists the separate personal QQ accounts allowed to administer it. Do not print tokens or paste login QR images into chat. Apply listener changes through the gateway’s supported controls; if saved startup settings require recreation, use `docker compose up -d --force-recreate snowluma` and complete login again if requested. Finally run `docker compose up -d --build bot`, then use administrator `/help` and `/groups` to discover and explicitly authorize the new account’s groups.

Retain all volumes/runtime data. Account-qualified identities isolate prior grants, records and scoped preferences; changing account does not migrate them. Global persona/public notes and other global settings remain shared application state. `configure-snowluma.mjs` currently requires exactly one account configuration; do not run it blindly after adding another saved account. Merely changing administrators requires updating `SNOWLUMA_ADMIN_QQS` and recreating the application, without changing the gateway login.
