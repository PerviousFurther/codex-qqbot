# Current handoff

## Continuous browser approval chain (2026-11-11; deployment pending)

Browser operations now await encountered authorization gates before returning evidence, including additional host gates joining the same wait. Screenshot/text reads refresh their read-only observation if approval occurred during capture; clicks, uploads and submissions are never replayed. The proxy waits only on authorization, not open streams, response bodies or network idle. Removed the superseded pending_hosts/access_guidance output. Existing blocked_hosts metadata, exact-host grants, public-address checks, per-turn three-host review cap, aggregate 60-second approval budget and cancellation remain. The turn-owned review callback uses the current operation budget; resource approvals between operations no longer reuse a closed budget. No stored data or authorization is rewritten.

Validation: offline web-renderer, web-session, web-access-requests and MCP-codec checkpoints passed, including real local proxy connections joining one approval chain, no DNS/connect before approval, rejection/cancellation, open-stream independence, fresh screenshot/text observations and token-bound sequential approvals after an earlier operation finished. Changed-module syntax/import and whitespace checks passed. The synthetic approval-barrier prototype was removed. No Chromium/model/QQ call, runtime mutation or restart was performed. The user deploys from `/home/YUE___/llm-bot` with `docker compose up -d --build bot --no-deps`; live Claude/Cloudflare behavior remains operator-validated.

## Direct menu identifiers and bot output guidance (2026-11-10; deployment pending)

Removed the auto-incrementing menu-reference owner, persistence, counter allocation, #number substitution/lookup and obsolete allocator checkpoints. A smaller stateless GroupCommands adapter retains only current-account group-number translation. File/media/record/content/website commands now retain their existing owner-generated IDs or tokens. Stop uses current, qq:NUMBER, group:NUMBER or all, with shared known-target selection also used by scheduled sharing; group settings link to the typed group selector. Owner-level administrator/scope/retention/existence checks and single-use ten-minute deletion confirmations remain. Previously saved #number commands stop working; reopen their menus. Existing reference/counter files are unused, not migrated or deleted. Preferences, records, files, schedules and saved stops are preserved.

The bot-injected lib/memory/AGENTS.md now explicitly says to omit reasoning summaries and end-of-turn prose because QQ participants generally cannot see them, to send intended chat output through send_reply, and to keep the required sharedState JSON final output. Removed the duplicated chat/final-output sentence from the base prompt. The repository root AGENTS.md is unchanged, and seeded runtime guide files/notes are not rewritten.

Validation: seven offline checkpoints passed (administrator UI, group behavior, web access requests, file management, reply routing, shared memory/public history and Codex lifecycle). Fixtures retain native menu IDs/tokens, current-account group resolution, ordinary group slash handling, authorization, file/media/confirmation checks, known private/group stopping and scheduling behavior. Changed-module syntax/import, injected-guide and whitespace checks passed. The synthetic group-command prototype was validated and removed. No model/QQ/browser call, runtime data mutation, cleanup or restart was performed. The user deploys from `/home/YUE___/llm-bot` with `docker compose up -d --build bot --no-deps`; live menu and model-output behavior remain operator-validated.

## Numeric scheduled-sharing selectors (2026-11-10; deployment pending)

Scheduled-sharing menus and group-settings links now use `/sharing group:NUMBER` and `/sharing qq:NUMBER`, including interval/window and on/off edits. Group and private selectors remain distinct when their numbers match. `/sharing current` remains available. Selection requires a known target admitted by the existing current-channel directory; retained OpenIDs are never interpreted as QQ numbers. CommandReferences no longer converts or resolves sharing selectors. Old `/sharing #N` and internal-hash commands must be replaced by newly opened menu commands. Saved schedules/scopes/preferences/stops are unchanged, with no migration or cleanup.

Offline group-behavior and administrator-UI checkpoints, four changed-module syntax/import checks, two checkpoint syntax checks and whitespace checks passed. Fixtures cover numeric list/group entry points, private/group number collision, edits, unknown/malformed/old selectors without mutation, retained-identity exclusion, reference passthrough, cancellation and existing scheduling behavior. A disposable synthetic selector prototype was removed. No live QQ/model/browser call, runtime data mutation or restart was performed. The user deploys from `/home/YUE___/llm-bot` with `docker compose up -d --build bot --no-deps`; live menus remain operator-validated.

## Readable model message input (2026-11-10; deployed by operator)

The operator supplied a successful `docker compose up -d --build bot --no-deps` result after commit feeabbd: the bot image was built and its container recreated/started. This also built the pre-existing uncommitted source changes in the working tree. No live reply or independent container-health check was performed here.

Private messages, group batches and additional messages returned by check_pending_events/wait_reply now use readable text blocks instead of a serialized record/components JSON body. Headers retain supplied speaker/time and message IDs; inline markers retain child relations, folded card/detail references, attachments/image IDs and unverified transcripts. Rendering never acquires media or referenced bodies. Initial turn guidance follows the chat blocks; event status remains JSON with bodies in separate text blocks. Stored graphs, explicit detail/content-page JSON, authorization, receipt semantics and existing preview limits remain unchanged. Existing records need no migration or clearing. Existing model threads retain previously supplied JSON; an operator may refresh the relevant conversation to start clean without deleting records.

Validation: six offline checkpoints passed (content codecs, message detail/images, conversation events, group behavior, Codex lifecycle and MCP codecs), including the mixed card/GIF/file matrix, private/group model references, actual detail pixels, text order/whitespace, opaque reference leaves, missing metadata, event-tool encoding and exact input receipts. Changed-module syntax/import and whitespace checks passed. A synthetic renderer prototype was validated and removed. No runtime records, model/QQ/browser call, cleanup or restart was used. The user deploys from `/home/YUE___/llm-bot` with `docker compose up -d --build bot --no-deps`, preserving volumes, preferences, permissions and stopped tasks; live model behavior remains operator-validated.

## Whole-batch attention and optional participation (2026-11-10; deployment pending)

Base instructions now ask the model to consider every supplied QQ message, its speaker and its relation to the conversation before choosing what merits a response, rather than allowing the last message to eclipse earlier questions. Participation explicitly includes available memes/images and message interactions; ordinary code/file/number help is optional. Internal orchestration is described only as calling provided tools. Tool capabilities, backend permissions and delivery behavior are unchanged.

Validation: the offline Codex lifecycle checkpoint, base-instruction import and whitespace checks passed. No model, QQ or browser call, runtime mutation or restart was performed; model attention and expression remain operator-validated after deployment. The user deploys from `/home/YUE___/llm-bot` with `docker compose up -d --build bot --no-deps`, preserving volumes, notes, credentials, settings and stopped tasks.

## Proactive memory and independent judgment (2026-11-10; deployment pending)

The shared-memory guide is shortened from 318 to 213 English words. It encourages selective notes without reminders for lasting points, meaningful corrections and supported lessons from mistakes or deception, including what to check next time. Lessons remain revisable evidence rather than permanent labels about people. Shared-note privacy and authorization boundaries remain in place; no stored notes or seeded guide files are rewritten. Base instructions remove duplicated memory guidance and distinguish bot administrators from QQ group administrators/owners in one sentence. Reply guidance encourages evidence-based judgment instead of deference to status, insistence or flattery, while avoiding reflexive disagreement.

Validation: offline shared-memory/public-history and Codex lifecycle checkpoints, prompt imports/current-guide injection and whitespace checks passed. These checks do not establish model willingness to take notes or resistance to deception; live conversational behavior remains operator-validated. No model, QQ or browser call, runtime-data mutation or service restart was performed. The user deploys from `/home/YUE___/llm-bot` with `docker compose up -d --build bot --no-deps`, preserving volumes, notes, credentials, settings and stopped tasks.

## SnowLuma send-error diagnostics (2026-11-08; deployment pending)

Send diagnostics now retain the actual HTTP status (including HTTP 200 with a failed OneBot envelope), action, upload/submission stage, API/transport/timeout classification and numeric retcode. The adapter recognizes fixed SnowLuma send-rejection and missing-response templates; recognized rejection results retain the bounded inner numeric result code. Unknown wording is explicitly classified as UNKNOWN. Raw SDK wording, messages, response bodies, endpoints, paths, recipient identifiers and credentials are not retained. The group channel now forwards the complete safe delivery metadata instead of dropping HTTP/platform codes; persisted diagnostics, the report summary/appendix and saved group-error descriptions retain the same fields. Existing records cannot recover previously discarded details. Send deadlines, retries, archival, failure/uncertainty policy and existing group stops are unchanged.

Validation: eight affected offline checkpoints passed (send limits, diagnostic summary, group behavior, reply parts, reply routing, feedback routing, content codecs and detail/images), plus nine changed-module syntax checks, six library imports and whitespace checks. Synthetic SDK HTTP/stream responses cover retcode=100 under HTTP 200, a recognized inner result, missing-response and unknown wording, private/group/interaction/upload errors, one attempt, stopped later parts, group-owner forwarding, persistence/reload and diagnostic summary/export with private-field exclusion. A disposable synthetic classification prototype was removed after validation. No live QQ/model/browser call, restart, runtime mutation or automatic task resume was performed.

The user deploys from `/home/YUE___/llm-bot` with `docker compose up -d --build bot --no-deps`, preserving all volumes, credentials, settings and stopped tasks. Subsequent real failures can supply the new metadata; live QQ behavior remains operator-validated.

## Cross-chat nickname and memory matching (2026-11-07; deployment pending)

Shared retained-record previews now preserve observed speaker nicknames alongside their existing turn-local pseudonyms, including folded records. Retained-context keyword queries match top-level text or speaker names, never backend identity fields. Names remain unverified conversational labels: equal names do not establish identity across chats, and temporary chat/speaker aliases are not durable memory identifiers. Base instructions distinguish backend/account identities from conversational nicknames. Shared-context/history tool descriptions now agree with the memory guide: suitable non-sensitive group anecdotes, jokes and expressed preferences can be summarized with observed nicknames, distinctive topic words and approximate dates. Private-message details, sensitive/account data and transcripts remain excluded. The guide and retained-read description explain explicit time ranges for older notes, literal keyword matching, incomplete/no-match evidence and seven-day record expiry. No data rewrite, nickname reconstruction or automatic note update is performed; authorization, sharing revisions, stops, receipts, opaque record references and private acquisition URLs retain their existing guards.

Validation: a disposable in-memory SQLite prototype and seven offline checkpoints passed (`check-chat-context`, `check-content-codecs`, `check-message-detail-images`, `check-memory`, `check-mcp-codecs`, `check-reply-routing`, `check-codex-lifecycle`). Fixtures check actual MCP nickname results, new-turn name continuity with different temporary aliases, same-name participants remaining distinct, nickname-only matching, older time windows, folded references, detail-page names and backend-ID suppression, alongside existing media, sharing revocation and receipt checks. Changed JavaScript syntax/import checks and whitespace checks passed. Task-owned prototypes were removed. No runtime chat bodies, model/browser/QQ calls, settings changes or service restart were used.

The user deploys from `/home/YUE___/llm-bot` with `docker compose up -d --build bot --no-deps`, preserving volumes, credentials, notes, settings and stopped tasks. Live nickname-based recall remains operator-validated.

## Application deployment observed (2026-11-07 12:35 UTC)

At the user's explicit instruction, `docker compose up -d --build bot` completed successfully from /home/YUE___/llm-bot. Only bot was rebuilt/recreated in the command output. The image was built from the current working tree at b0db456, including the pre-existing uncommitted notes/workspace-path source changes. This deploys the native browser transport and the subsequent explicit-save, canonical-content-ID and model-input simplifications; the deployment-pending labels below are superseded by this observation.

Passive inspection found llm-watch-video-bot-1 running, started at 2026-11-07T12:35:33Z, restart count zero and OOMKilled=false. Sanitized startup metadata included connected, paused and idle states. Existing volumes, credentials, settings, schedules and stops were not manually changed; no gateway/cloudcli/cloudflared restart or test model/browser/QQ action was invoked. Container/channel startup does not establish successful live replies or webpage compatibility; those remain operator-validated.

## Explicit public recall and canonical-only model input (2026-11-07; deployment pending)

Ordinary model preparation no longer reads activity selection, scoped public summaries or global public history. Removed their automatic merged injection and the memory argument through Controller/CodexAdapter/agentInput. Public facts remain available through recall_content; operator history/status and previously supplied thread context remain intact. Removed the parallel private image-reference argument: attachment/image references are supplied only through the canonical message projection. Group input no longer reconstructs bodies or speakers from index text/images/member fields. record_ref values pass unchanged; materialized records preserve canonical speaker metadata and unknown timestamps. Source receipts, batching, explicit history/compaction, scoped media reads and authorization retain their existing owners. Stored originals/files/preferences are not rewritten or deleted.

Ten affected offline checkpoints passed: content codecs, message detail/images, conversation events, cross-chat context, group behavior, Codex lifecycle, memory/public recall, MCP codecs, send limits and reply routing. Fixtures cover the existing mixed share-card/GIF/file matrix, private/group model references and actual tool pixels, shallow paging, opaque references, missing canonical bodies, unknown speaker/time, explicit public recall without turn-time history scans, receipt isolation, cancellation and source revocation. All 177 modules passed syntax checks and changed libraries passed imports; whitespace checks passed. Synthetic prototypes were removed. No model/browser/QQ call, production-data experiment, maintenance action or service restart was used.

The user deploys from /home/YUE___/llm-bot with `docker compose up -d --build bot --no-deps`, preserving volumes, credentials, authorization, preferences, schedules and stopped tasks. This changes future input supply only; it does not erase facts already supplied to an existing model thread. The operator validates live private/group turns and on-demand recall after deployment.

## Canonical public-content IDs without legacy scans (2026-11-07; deployment pending)

Store.remember now uses the canonical URL digest directly; saving no longer enumerates public history to preserve retired BV IDs. Removed BV filename/command alternatives, bvid fallbacks and the old body-to-URL converter from public-content reads/publication/cleanup. Current URL-keyed records retain their IDs, facts, scoped observations and public projection. Startup indexing still repairs interrupted current-format publication under the shared content lock.

Compatibility: BV-named scoped summaries and public-history records, including URL-bearing records previously saved under retained BV IDs, stop listing/reading. Existing legacy files and activity metadata are not migrated, rewritten or deleted. They remain available for manual operator handling; current cleanup ignores unsupported filenames. Existing image/chat records, credentials, source permissions and saved cleanup settings are unaffected.

Offline memory/history and administrator-UI checkpoints passed, with synthetic current-format restart indexing, identical IDs across scopes, repeated-save deduplication without history enumeration, source privacy and the existing cleanup/confirmation checks. Changed-module syntax/import and whitespace checks passed. No production-data read/mutation, model, QQ, browser or service restart was used. The user deploys from /home/YUE___/llm-bot with `docker compose up -d --build bot --no-deps`; preserve volumes, preferences, schedules, grants and stops.

## File saving without implicit conversion (2026-11-07; deployment pending)

save_file now defaults to format=original for public downloads, QQ attachments and assets. Extensions select signature/format validation only. Encoding requires explicit gif/video/audio; bitrate without a conversion format is rejected before acquisition. Removed auto mode, extension-driven MP4 compression, the QQ passthrough exception and its stream-header probe. Existing saved bytes, source authorization, format/size bounds, atomic overwrite/cancellation and shared-source publication checks are unchanged. No stored files were converted or deleted.

Five offline checkpoints passed: files, file management, media streams, MCP codecs and feedback routing. Synthetic fixtures verify identical default public/QQ bytes, no default encoder invocation, explicit conversion for both origins, conversion-option validation, schema defaults and existing source/atomic-publication guards. Changed-module syntax/import and whitespace checks passed. No model, real media process, browser, QQ call, production-data experiment or service restart was used. The user deploys from /home/YUE___/llm-bot with `docker compose up -d --build bot --no-deps`, preserving volumes, credentials, settings, schedules and stops. Only explicit conversion calls may now alter media bytes; format=auto is no longer accepted.

## Native Chromium loading (2026-11-07; source change, deployment pending)

Browser traffic now uses native Chromium transport through a random-credential loopback proxy that authorizes destination hosts and pins public IPv4/IPv6 addresses. HTTPS/WSS stays end-to-end TLS; HTTP streams with backpressure. Removed response interception, complete-response buffering, browser MIME/resource/body caps, fake redirects, worker/service-worker/WebSocket disabling, network-idle drains, the complete-file request-body matcher and the separate WebReader static HTML/cache implementation. read_webpage now reads rendered text from the same turn-owned context as screenshots and interactions. Navigation retains this turn's local/session storage; popups become active and closing one returns to another open page. Ordinary tool errors preserve page state. Normal active work allows 120 seconds and observation waits 0..60 seconds; media readiness keeps its explicit loading result. Browser URLs support public nonstandard ports and hash navigation. HTTP/3 and direct UDP remain unavailable through the gateway. Domain grants, adult denials, public-address checks, scoped evidence, shared cookie merging, source/turn guards, explicit file limits and acknowledged cancellation/cleanup remain. No stored-data conversion or automatic deletion is required. The existing host mounts and dependencies are unchanged.

Ten offline checkpoints passed: web-renderer, web-session, web-access, web-access-requests, web-domains, MCP codecs, files, image limits, feedback routing and Codex lifecycle. The renderer checkpoint now uses only local synthetic origins and fake browser objects, without launching Chromium. It covers streaming before EOF, responses over the old 4-MiB limit, larger PATCH bodies, arbitrary MIME, intact headers/cookies/redirects, HTTP upgrades, CONNECT tunnels, DNS/public-address checks, grant revocation, proxy authentication, cancellation, popup selection and late context creation. Session/tool fixtures cover shared rendered-text input, source revocation before evidence return, retained error state and shared-cookie merges. All 177 tracked/new JavaScript modules passed syntax checks and changed modules passed import checks; whitespace checks passed. No real browser, model, QQ call, production-data experiment, service restart or deployment was performed.

The user deploys only the application from /home/YUE___/llm-bot with `docker compose up -d --build bot --no-deps`. Preserve gateway, runtime/model mounts, credentials, grants, settings, schedules and stopped tasks; leave cloudcli/cloudflared untouched. The operator validates actual comic/live/video sites after deployment. Native browser transport, proxy authentication and website-specific compatibility remain unverified in real Chromium; do not interpret offline success as live site success.

## Retired browsing path and canonical group records (2026-11-05)

Removed the private-only 30-second autobrowse timer, settings toggle, restart hooks, lane flags and pauseBrowsing model-output control. ScheduledSharing is now the sole automatic browsing mechanism, using each chat's explicit switch, processing-end wait and Beijing window. Existing enabled schedules and stops are preserved; old private autobrowse flags are ignored and never mapped into an enabled schedule. The model's final JSON contains only nullable sharedState. Administrator stop controls remain backend-owned. Removed the GroupPush wrapper; SnowLumaChannel composes GroupReplies directly through the existing ChatDelivery boundary. The unused lastPushAt writer is gone. QQ acceptance, uncertainty, rate-limit handling and operator notifications retain their owners.

MessageRecords is the only complete-message-graph owner. GroupContext retains search text, member/length/mention metadata, exact input receipts and summary/batch state; selected bodies are synchronously looked up through MessageRecords inside index read transactions. The main controller and MCP composition inject their existing MessageRecords owner. Group append requires a matching captured structure and an actually retained canonical node. Top-level authenticated mention evidence now belongs to the canonical record and its small trigger index. Group snapshots/recall project each record once, with no fallback text/image decoder or duplicate body writer. Missing canonical nodes are body-free MESSAGE_NOT_RETAINED references; compaction rejects them rather than issuing a complete-prefix receipt. The mixed card/GIF/file, nested-reference and actual image consumers remain on the shared record/detail path.

Storage compatibility: upgrade performs no bulk rewrite, deletion, receipt reconstruction or conversion of old record bodies. Retired embedded-body/image tables and obsolete settings stay on disk unused; explicit scoped clearing erases all data tables in that group's index database. Current group databases with model_inputs remain readable. Older indexes without canonical MessageRecords bodies expose unavailable references, not reconstructed text/images. Previously stored mention markers are not copied out of retired bodies; unread pre-update mentions can use ordinary batch thresholds until fresh events supply trigger metadata. A nonempty pre-receipt group index without model_inputs fails closed with GROUP_RECEIPTS_UNAVAILABLE to prevent replay. If encountered, the operator must stop the application and explicitly archive/reset only the affected group-context SQLite file and sidecars before restarting; preserve message-records, authorization, preferences and workspace files. Paths are WATCH_DATA_DIR/group-context/<scope-hash>.sqlite (container /data/state/group-context; host runtime/state/group-context). No such reset was performed.

Seventeen offline checkpoints passed: group behavior, conversation events, administrator UI, Codex lifecycle, send limits, cross-chat context, reply routing, reply parts, content codecs, message-detail/images, MCP codecs, feedback routing, chat-record UI, diagnostic summary, webpage approvals, media streams and file management. Changed-module syntax/import and whitespace checks passed. Fixtures use synthetic records, temporary SQLite, fake model/SDK transports and local IPC. No real model, browser, QQ call, production chat-body read, runtime-data mutation or service restart was performed. The user deploys only the application with `docker compose up -d --build bot --no-deps`, preserving gateway, volumes, credentials, saved features and stops. Validate a normal private turn, a group batch, explicit historical detail and a scheduled browse after deployment. Existing inactive files may be manually cleared by the operator; there is no automatic data cleanup in this change.

## Administrator model-session limit (2026-11-05)

Administrator home now links to `/settings sessions`, a global positive-integer model-session limit (default 2). `/settings sessions 4` persists in `runtime-settings.json` and applies live through CodexAdapter; startup restores it before automatic work. Valid changes use the existing private conversation mutation queue. Lowering releases idle sessions first, retains active/reserved operations, and trims excess sessions as they settle. New turns use the updated capacity; saturated capacity retains SESSION_LIMIT_REACHED rather than introducing a new resource wait/replay scheduler. Checkpoints, per-chat model choices, schedules, permissions and stops are preserved. Scheduled browsing remains one instance per chat; SnowLuma sending and per-turn Chromium ownership are unchanged.

Six offline checkpoints passed: administrator UI, Codex lifecycle, group behavior, conversation events, feedback routing and MCP codecs. Fixtures cover global persistence/reload, private-administrator command boundaries, malformed values, preserved group stops, concurrent admission after a decrease, idle eviction and pinned-operation protection. Changed-module syntax/import and whitespace checks passed. No model, browser, QQ call, runtime-data mutation or service restart was used. The user deploys only the application with `docker compose up -d --build bot --no-deps`, preserving all volumes and saved switches/stops; validate the settings page and live workload explicitly after deployment.

## Per-chat scheduled public-content search and sharing (2026-11-05)

`/sharing` exposes each known private chat/group's independent switch (default off), post-processing wait (default 60 minutes) and Beijing daily active window (default 08:00–23:00). `/sharing current interval 60`, `/sharing current window 08:00-23:00` and `/sharing current on` configure the current private chat; other chats use the page's scoped references. `window all` allows all-day operation; ranges can cross midnight. Window start is inclusive and end exclusive. Outside-window hours suppress this feature, cancel any ongoing scheduled turn and reject later submissions, including after upload. Ordinary conversations keep their normal permissions and behavior. Accepted/in-flight messages cannot be recalled.

Each chat has one timer/running instance. The shared ConversationRequests queue cancels that chat's idle timer on work admission and rearms it after the last queued task and cleanup settle. Ordinary private turns, group batches, discovery and scheduled browsing itself use the same processing-end reset, including silence/failure. Other chats' work and raw messages that have not triggered processing do not reset it. Generation/running guards deduplicate callbacks. There is no 30-second scan, overdue claim or catch-up queue. Restart/reconnect start a fresh wait; quiet windows move due timers directly to their next opening. Stored nextAt/topic fields are preserved unused. Existing permissions, switches and saved stops are preserved; no data migration or schedule enablement occurs during upgrade.

The character chooses browsing/sharing from current conversation/group context and interests, may keep useful browsing notes for later chats, and is encouraged to offer a brief natural contribution while retaining silence. Automatic browsing is owned exclusively by ScheduledSharing and uses the common conversation queue. Current-chat delivery, source/target checks, collection requirements, exact input receipts, accepted-only archival, 429 and uncertain-delivery handling remain unchanged. No project access, cross-chat directory, automatic domain approval or fallback message is added.

Validation: 12 offline checkpoints passed: group behavior, administrator UI, conversation events, Codex lifecycle, send limits, reply routing, feedback routing, chat-record UI, cross-chat context, MCP codecs, content codecs and message-detail/images. Changed-module syntax/import and whitespace checks passed. Synthetic fixtures exercise the actual common queue through ordinary private requests, group batches and scheduled turns; multiple queued jobs, failed-job recovery, local/global activity isolation, completion-based delays, stale/duplicate callbacks, fresh reconnect/restart waits, half-open Beijing/cross-midnight windows, invalid setting preservation, quiet-boundary cancellation and post-upload quiet rejection. Existing fixtures retain scoped authorization, stops, silence, current-only delivery, 429, uncertain delivery and accepted-only archival. No real model, QQ, browser, runtime-data change or service restart was performed.

The user deploys only the application with `docker compose up -d --build bot --no-deps`, preserving gateway, volumes, credentials, features and saved stops. After deployment, configure one selected chat through `/sharing` and validate processing-end delays, Beijing windows, natural participation/notes and cancellation. Existing enabled schedules without a saved window use the 08:00–23:00 default on read; adjust explicitly if needed. Live QQ behavior remains operator-validated.

## Unified active inbox and virtual-character participation (2026-11-04)

At the operator's request, active private conversations and reply-authorized discussion batches receive immediate new-message notices through the existing ConversationEvents → CodexAdapter.steer path. Active group intake no longer waits for count/character/silence thresholds; it retains collection, engagement, retention, reservations and retry-backoff gates. Later arrivals refresh the notice even while an earlier group event is unread; lazy snapshots still coalesce bodies and obey the configured input count/time bounds. With no active turn, normal group batch thresholds remain; authenticated pokes directed at this account use the same immediate gate as mentions. Poking another participant grants no immediate trigger or permissions.

Notices do not consume bodies. Initial private requests are claimed while preparing/submitting input, then removed only when model acceptance commits their exact-ID receipts. A pre-acceptance failure releases the unread claim for later intake; an explicit stop/epoch invalidation still cancels its obsolete request. Explicit reads remove supplied bodies and never roll back after turn failure, cancellation, silence or send failure. Inbox state is process-local; this does not promise crash replay. Group originals/receipts remain in their existing SQLite owners.

Removed idle-starter scheduling/claims/controls and automatic group content discovery/publication, including the old GroupPush.deliver path and its unused failure branch. No saved warmup schedule, discovery cursor, delivery list or SQLite column is automatically deleted or rewritten; obsolete fields are unused. The saved `push` permission still gates offered cross-conversation group targets and is labelled “接收跨会话消息”; it no longer schedules searches or publications. Existing recipient/source authorization, stop/reservation/epoch checks and accepted-only archival remain. Explicit content searches, media reading and user-requested sharing remain available. Automatic browsing now uses explicit per-chat ScheduledSharing controls.

The base identity is a virtual character. Removed built-in persona presets and their menu/command choices; only administrator custom descriptions and clearing remain. Existing custom descriptions are preserved. Old preset-only identifiers no longer produce a character description, without rewriting persona.json; operators may set a custom description. No permissions or factual constraints are changed by character identity.

Validation: 18 affected offline checkpoints passed: conversation events, group behavior, administrator UI, send limits, routing, cross-chat context, memory, content codecs, detail/images, Codex lifecycle, feedback routing, MCP codecs, chat-record UI, files, file management, webpage approvals, diagnostic summary and reply parts. Synthetic fixtures cover immediate below-threshold notification, refreshed unread notices, read-only consumption, pre-acceptance failure retention, post-read failure without replay, real channel poke collection/immediate scheduling, custom persona preservation and menu removal. Changed modules passed syntax/import checks and the diff passed whitespace checks. Task-owned temp fixtures were removed. No production chat bodies, browser/model/QQ calls, runtime-data changes or service restart were used. Deploy with `docker compose up -d --build bot --no-deps`; preserve volumes and stopped groups. The operator validates live notices/pokes/expression.

## Unbounded research turns (2026-11-04)

The operator requested removing whole-turn duration limits and encouraging sufficient research. Passive read-only inspection of the deployed adapter/startup source confirmed the existing whole-turn timeout default was zero and startup supplied no positive override. Source now removes the unused configurable whole-turn timer and its dedicated failure/recovery/notification branches entirely. It does not disable stop/revocation/disconnect, upstream errors, transport cancellation, RPC or individual tool/media/wait limits. The project MCP per-call budget remains 330 seconds, not a cumulative turn/search budget; official Codex MCP documentation describes tool_timeout_sec as a single-tool timeout (https://developers.openai.com/codex/mcp/).

The existing turnEvidenceInstructions owner now asks the model to follow relevant leads and inspect sources until material questions have enough evidence, without rushing because research takes time or one lookup fails. Other authorized approaches remain possible; no mandatory search count, repeated pointless calls or compulsory lookup for social replies is introduced. Normal evidence/privacy and sending rules remain.

Five offline checkpoints passed: Codex lifecycle, feedback routing, group behavior, conversation events and web access. Synthetic clock/RPC fixtures advance two hours across successive search events in one active turn, verify it remains unsettled until explicit model completion, and retain cancellation/terminal-error checks. Syntax/import and whitespace checks passed. No live model/browser/QQ call or service restart occurred. The operator's preceding build/start log establishes successful recreation for the media-deadline changes, not live sending success. Deploy this guidance/timer cleanup with `docker compose up -d --build bot --no-deps`.

## Trusted share-card thumbnail CDN (2026-11-04)

The operator explicitly requested trusting the preview host identified in the recent Bilibili card investigation. Added `pic.ugcimg.cn` to the curated base and regenerated the compiled snapshot from the existing pinned offline v2fly checkout. This uses the existing domain/subdomain grant semantics for that host; `ugcimg.cn` and sibling hosts remain outside the grant. Public-address/DNS pinning, credential/port restrictions, redirect validation, image limits and adult denials remain enforced. No runtime approvals, records or permissions were rewritten, and no thumbnail/page was fetched.

Offline domain compilation/reproducibility, domain policy, webpage access and administrator approval checks passed. Fixtures cover the actual CDN host, rejection of its parent/siblings/lookalikes and credential/nonstandard-port URLs. Deploy with `docker compose up -d --build bot --no-deps`; the built-in grant then needs no separate administrator approval. Deployment and live QQ validation remain operator-owned.

## Intermittent media submission and shared-post cards (2026-11-04)

The operator authorized inspecting recent records in the named group. Read-only scoped SQLite and bounded diagnostic inspection found repeated QQ_SEND_UNCONFIRMED outcomes at the final submission boundary, with transportCode=TIMEOUT. The deployed ReplyBridge matches the normal-completion settlement fix; these failures are distinct from turn-end cancellation. At the operator's request, SnowLumaTransport disables the SDK deadline (`timeoutMs=0`) for the one final media/audio/video message or private/group file publication request. While awaiting acceptance, the transport checks existing commit/access guards once per second without overlapping checks; revocation or cancellation aborts the actual SDK fetch, and cleanup clears the timer and settles any guard read. ReplyBridge media submissions, including inline local references, disable the 60-second active deadline and client/server IPC idle timers. FileSends has no elapsed-time job deadline. Ordinary text/interactions and upload chunk/finalization requests retain 30 seconds; general Codex/MCP tool execution still has its 330-second budget. This does not establish why SnowLuma failed to return acknowledgements or promise infinite execution across framework/network failures. No retry, inferred acceptance, retrospective archival, permission change or automatic group resume is added.

The retained Bilibili share card contains its actual public destination and preview metadata. Its preview uses pic.ugcimg.cn; the observed send_reply failed with WEB_DOMAIN_NOT_ALLOWED before the operator authorized adding that host to the curated compiled grants. Card parsing did not lose the destination. get_message_detail guidance now covers dynamic/image-text posts as well as videos, directing explicit inspection to returned url/links and distinguishing a rejected thumbnail from an inaccessible destination. Unknown hosts continue through the existing administrator webpage approval controls; no grant or runtime state was changed. No linked page or original artwork was fetched, so current Bilibili page accessibility remains unverified.

Eight affected offline checkpoints passed for the deadline removal: send limits, reply parts, routing, Codex lifecycle, group behavior, MCP codecs, feedback routing and conversation events. The real SDK request boundary with synthetic HTTP responses verifies disabled final media/file timers in private/group sends, unchanged ordinary defaults, live revocation abort, settled timer cleanup and existing single-attempt uncertainty handling. Real IPC/clock fixtures cover explicit and inline media plus file jobs after ten simulated minutes. Syntax/import and whitespace checks passed. No browser, model, QQ send or service restart occurred. Deploy with `docker compose up -d --build bot --no-deps`; the operator validates late acknowledgements and shared-post reading live. Approve needed exact hosts through administrator private Browsing → webpage permissions after an actual request, without granting unrelated subdomains.

## Complete admitted sends before normal turn closure (2026-11-04)

The operator reported image/file submissions being interrupted when model output ended. Valid final JSON now starts a send-settlement phase before actual turn closure: ReplyBridge seals new submissions, drains the admitted reply/image queue and the independent FileSends queue, and keeps scope guards plus temporary media alive until those sends settle. Idempotent repeats and required media-lifetime checks remain available; new sends, context reads and other turn actions are rejected. No jobs move to another turn or survive process shutdown. Existing per-send/job limits remain.

Only normal model completion drains. Model errors, explicit stops, revocation, transport failure, disconnect and shutdown retain cancellation. A stop during settlement immediately invalidates the sender, while cleanup waits for running operations to settle; no retries or inferred acceptance are added. Context/media resources close after normal sends settle, and onTurnEnd runs afterwards even if cleanup fails. The adapter returns accepted reply/file counters after settlement, so group completion sees actual acceptance. File status/prose still cannot claim delivery before QQ accepts it. The model need not keep generating text or calling tools solely to hold an already submitted upload open.

Twelve affected offline checkpoints passed: send limits, Codex lifecycle, reply parts, routing, conversation events, group behavior, media streams, files, MCP codecs, feedback routing, content codecs and message-detail/images. Synthetic real-IPC fixtures cover final JSON during an unfinished upload, image/file queue settlement before resource cleanup, refusal of new sends, cancellation during settlement, terminal/uncertain failure suppressing later jobs and accepted-send counters. Syntax/import and whitespace checks passed. No live model, QQ send, browser, runtime-data mutation or service restart was performed. The user deploys with `docker compose up -d --build bot --no-deps`; live slow-upload validation remains operator-owned.

## Slow browser video loading is nonterminal (2026-11-03)

The operator requested more forgiving browser video waits on the low-memory host and continued replies while a player loads. `read_webpage_media.wait_ms` now defaults to 30,000 ms and accepts 0..120,000 ms. Current-frame readiness and explicit seeks use this wait; only this operation receives a larger active budget of max(30,000, wait_ms + 15,000) ms, retaining the separate aggregate approval-wait budget and turn cancellation. Other browser operations keep their existing budgets. Zero permits a quick loading observation; no additional browser process or background decoder is created.

Readiness/seek wait expiry returns a normal `status=loading`, `frame_available=false` result with current player metadata, a fixed reason and optional requested time. It contains no image, asset or claim of inspected pixels. The page remains open within the same turn. Tool descriptions and loading guidance let the model send an honest progress reply, inspect the page, do other work or explicitly read again with a longer wait; slow loading alone does not require concluding the video is inaccessible or ending the turn. No backend retry, page reload, click/submission replay or forced ongoing inference is added. DRM, unsupported ranges/codecs, authorization failures and operation-budget expiry remain explicit; ending the turn still releases the browser.

Five offline checkpoints passed: web-session, webpage approvals, MCP codecs, media streams and feedback routing. Synthetic DOM/timer/IPC fixtures cover longer waits surviving the old 30-second boundary, current-frame/seek loading outcomes, normal MCP encoding without image saves or failure flags, later successful reads, scope revocation and existing error/cancellation boundaries. Changed-module syntax/import and whitespace checks passed. No real browser, video playback, model/QQ call or service restart occurred. The user deploys with `docker compose up -d --build bot --no-deps`; live model choices and website compatibility remain operator validation.

## Browser current-frame readiness (2026-11-03)

Following the media subprocess deployment, the operator reported browser video trouble. Bounded metadata-only inspection found `read_webpage_media` failing with `WEB_MEDIA_FRAME_NOT_READY` after 122 ms at 2026-11-03 15:30:35 UTC. The selected video had no ready frame at capture time; this code is distinct from the ffmpeg loader failure. It does not establish why the particular website had not loaded its frame. No page/chat bodies, player URLs or logged-in content were inspected.

An omitted-timestamp current-frame read now waits up to 15 seconds for player readiness through fixed DOM/media listeners, without starting playback or changing the timestamp. Success, playback/DRM failure and timeout remove listeners/timers. Metadata-only reads remain immediate. A readiness timeout retains the current page and references for explicit observation or player interaction; it never automatically reopens, retries or submits an action. Existing checked network, source identity checks, turn cancellation and 30-second operation budgets remain. Unsupported codecs, blocked resources and pages requiring user interaction remain possible explicit limitations.

Offline web-session, webpage-approval, MCP-codec and media-stream checkpoints passed, plus changed-module syntax/import and whitespace checks. Synthetic DOM/event/timer fixtures verify delayed readiness before screenshot, metadata-only reads, timeout/page retention, listener cleanup, playback/DRM errors and fixed Playwright error decoding. No browser, video playback, model/QQ call or service restart was performed. The user deploys with `docker compose up -d --build bot --no-deps`; website playback and frame capture remain live validation.

## Media subprocess host-library path (2026-11-03)

The operator rebuilt/recreated the bot with the host application dependency mount, then reported failed video reads. Metadata inspection confirmed the new container is running and the host ffmpeg, ffprobe and shared-library directories are mounted read-only. Version-only subprocess checks reproduced exit 127 with `libavdevice.so.61` missing when the child environment contains only PATH; adding the configured LD_LIBRARY_PATH makes both binaries return version output successfully. The main-to-MCP environment already forwards this path, but `media-decoder.mjs` and `audio-source.mjs` independently discarded it when starting ffprobe/ffmpeg. No matching retained diagnostic event was available in the bounded recent metadata window, so this establishes the loader defect rather than the outcome of any particular video request.

Both ffprobe/frame/conversion and audio-extraction subprocess owners now forward only PATH and optional LD_LIBRARY_PATH. QQ secrets and other unrelated environment variables remain excluded. No additional decoder mount, package installation or data migration is needed. The earlier main-process loader validation missed this child-process boundary. Offline media-stream, media-audio, file and content-codec checkpoints passed; synthetic executable fixtures cover present/absent library paths, actual video/audio process boundaries and secret exclusion. The patched process owner also returned ffprobe/ffmpeg version output inside the deployed container through the read-only source mount. No video/audio decoding, browser/model/QQ call or service restart was used for validation.

The user deploys with `docker compose up -d --build bot --no-deps`, preserving settings, stopped tasks and volumes. Source is fixed; the running image still needs that rebuild. Live QQ video reading remains operator validation.

## Shared host application packages (2026-11-03)

The operator rebuilt/recreated the bot successfully before requesting removal of duplicated npm packages. Source now removes the main application `npm ci` layer and mounts `${WATCH_HOST_NODE_MODULES_DIR:-./node_modules}` read-only at `/app/node_modules`, rejecting missing host directories. Startup checks direct dependency versions against the image's package lock before importing Playwright. The existing host main dependency directory is approximately 70 MiB. No local `audio-runtime/node_modules` exists, so the separate opt-in audio-runtime installation remains in the image. Codex, browser, system-library, media/font/certificate and model mounts remain unchanged.

Host npm dependency updates must be coordinated across consumers and match the image lockfile; a mismatch stops startup explicitly. No host packages, models, runtime records or existing images are removed automatically. Removing the Dockerfile layer does not reclaim an existing image's bytes. The user deploys with `docker compose up -d --build bot --no-deps`; after successful deployment, identify the old application image and remove only that unused image with `docker image rm OLD_IMAGE_ID`. An image still used by a container cannot be removed without force; do not use force or broad prune/volume cleanup. No service restart, image build, dependency download or production mutation was performed during this change. Validation passed: Compose configuration, shell syntax, the offline Codex lifecycle checkpoint, and disposable network-disabled/non-root/read-only container checks using the actual host dependency mount. The proposed entrypoint completed `node --version`, core application/MCP modules imported, and an empty synthetic dependency directory was rejected before startup. No browser/model/QQ execution occurred.

The pre-change running application image is `sha256:9eb6d7b41e94cd1f560979073f09e5fccae23f90155159ed62613cd2fa4e5a18`. It remains in use and has not been removed. After deploying and validating the new container, remove that exact unused image with `docker image rm sha256:9eb6d7b41e94cd1f560979073f09e5fccae23f90155159ed62613cd2fa4e5a18`; Docker build cache may retain shared layers, so image removal does not guarantee immediate physical reclamation. No broad cache cleanup is requested.

## Configurable group context (2026-11-03)

Source now exposes per-group automatic context count (`/group schedule GROUP_ID messages NUMBER`, default 40) and time window (`/group schedule GROUP_ID context MINUTES`, default 10). Zero disables the selected bound; nonnegative safe integers have no additional product bounds. Both initial discussion input and active-turn intake use the count. The old aggregate 12,000-character batch cap is removed; record folding and seven-day original retention remain. Zero time also disables automatic group-thread expiry and makes default recall cover retained originals. Existing settings need no migration; no records or permissions are rewritten.

Offline group behavior, administrator UI, content codecs, message-detail/images and conversation-event checkpoints passed with synthetic data; no live model/QQ/browser call or service restart was performed. The user deploys the application using the existing application deployment procedure below, preserving all volumes, switches and stops. Live QQ validation remains operator-owned.

Updated: 2026-10-30 UTC. Read [AGENTS.md](AGENTS.md) for constraints, [README.md](README.md) for supported behavior and [architecture](docs/architecture.md) for module contracts. Git records implementation history; this file records deployment ownership, locations and outstanding validation.

## Optional acknowledgement before tool work (2026-11-01)

Shared reply guidance now suggests one optional brief `send_reply` acknowledgement before requested inspection, search or other tool work that may take time, including quoted-message reads. It expresses intent only, requires an existing chat sender, and is not repeated per tool call; substantive claims still require evidence. Syntax, prompt/sending-tool imports and the existing offline `check-mcp-codecs` checkpoint passed. No model or QQ calls were made. Deployment and live expression validation remain operator-owned; services were not restarted.

## Deployment ownership and locations

The user deploys and validates live QQ behavior. The official Tencent QQBot SDK and its connection/API implementation have been removed at the user's request. SnowLuma source integration is implemented with offline fixtures. The user has deployed the application. During the 2026-10-29 startup investigation it was restart-looping with SNOWLUMA_CONNECTION_ERROR: the running gateway still listened on loopback although saved configuration used 0.0.0.0. With user authorization, the gateway was recreated using the existing Compose file and preserved volumes. After the operator completed QQ login, both OneBot listeners were verified on 0.0.0.0 (3000/3001). The application reported connected, its maintenance socket existed, and an authenticated get_status from the application container returned HTTP 200 / retcode 0 / online=true / good=true. The application started at 2026-10-29 09:19:38 UTC; its 25 prior restart attempts belong to the failed connection/login period. Both containers reported no OOM. No model call or test send was performed during this investigation; live QQ command/reply validation remains with the operator.

The two stopped official-bot containers (`llm-watch-video-bot-1`, `llm-watch-video-service-bot-1`) and their dedicated tagged images were deleted as authorized on 2026-10-29. Docker's reported total image size fell from 12.09 GB to 9.644 GB. No volume, bind directory, credentials, model, preferences, permission, schedule, stop or runtime record was deleted. The older container's now-unused data volume remains preserved. SnowLuma, cloudcli and cloudflared remained running; no service was restarted.

- Source and retained application Compose: `/home/YUE___/llm-bot`, project/service `llm-watch-video` / `bot`. Compose/Dockerfile remain for the reusable application core, with the new SnowLuma adapter; the official adapter remains removed.
- Runtime directory: `/home/YUE___/llm-bot/runtime` → `/data`; business state `/data/state`; isolated Codex home `/data/codex`; former credentials remain untouched. Runtime is excluded from Git and build inputs.
- Host models: `/home/YUE___/llm-bot/models` → `/models`, read-only. Existing Codex/Playwright/project mounts and Debian 13 non-root/read-only application settings remain intact. Do not rebuild duplicate shared dependencies or change cloudcli/cloudflared.
- `.env` is preserved. Official `QQBOT_*` credentials/settings have no reader in the application startup; the example no longer advertises them. `WATCH_ADMIN_OPENIDS` and retained `admin.json` no longer supply administrator authorization. SnowLuma requires account-qualified identities and explicit SNOWLUMA_ADMIN_QQS binding, never automatic reuse of saved OpenID grants.

The user previously migrated runtime storage to the project bind and deleted the original `llm-watch-video_runtime` volume after digest/ownership verification. Do not recreate or clear existing storage during transport migration.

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

## One-time transition to unified Compose

Source now defines both services in `compose.yaml`; deployment remains operator-owned. Existing gateway mounts were verified by read-only Docker inspection. The three volumes (`llm-snowluma-trial_gateway-data`, `llm-snowluma-trial_qq-config`, `llm-snowluma-trial_qq-data`) and network (`llm-snowluma-trial_default`) are explicit external resources, so Compose cannot silently replace them or delete them with its project. Preserve these names even though they contain the former project name. The gateway container becomes `llm-watch-video-snowluma-1`; setup and optional memory-watcher scripts use that name. The watcher remains disabled unless explicitly enabled by the operator.

Run once from the project directory. Stop and remove only the old gateway container, without `-v`; this releases the existing host ports and QQ volumes before the new service starts:

```bash
docker compose stop bot
docker stop llm-snowluma-trial-snowluma-1
docker rm llm-snowluma-trial-snowluma-1
docker compose up -d snowluma
```

Open noVNC and complete login if required. To retrieve the current desktop password locally, use `docker compose exec snowluma x11vnc -showrfbauth /root/.vnc/passwd`; do not paste it into chat. Then start/update the application:

```bash
docker compose up -d --build bot
docker compose ps
```

Subsequent full startup uses `docker compose up -d --build`; app-only updates use `docker compose up -d --build bot`. No `depends_on` is added: app-only operations must not implicitly start/recreate QQ, and gateway container startup does not establish completed QQ login. Both services share the existing private network and the `snowluma` DNS alias. Do not run the old gateway alongside the new service or remove the external network/volumes. Fresh installations must explicitly provision the named external resources; this configuration prioritizes preserving the existing deployment.

## SnowLuma gateway deployment

The root `compose.yaml` owns both `bot` and `snowluma`. The gateway retains its independent security/resource settings, loopback desktop/WebUI ports and dedicated existing QQ volumes; it does not mount project/runtime/model directories or inherit application credentials. The former separate trial Compose file is removed. Complete the one-time ownership transition below before using unified startup commands.

The upstream multi-platform image manifest is pinned to `sha256:29536cd34e9c9c3f8a942be4e5cd6a17d366acd9b2096aa56b5863d024a80d23` (resolved 2026-10-29). Its amd64 compressed layers total approximately 702 MiB; installed size is larger and has not been measured. Configuration follows [upstream Docker deployment](https://snowluma.github.io/zh/docs/guide/deploy/docker) and framework source commit `3f388b17f8baf47b4c2c9606b8a3121eb8599fef`. This upstream image uses Bookworm and a root bootstrap/supervisor, with QQ and SnowLuma running as UID 1000. Its writable filesystem, SYS_PTRACE and unconfined seccomp belong only to this isolated third-party trial. The existing Debian 13 non-root/read-only application is unchanged. Do not apply these settings to the application bot. No Docker socket, host PID namespace or host process injection is configured.

The trial has a 1,536-MiB memory limit, 1-GiB shared-memory capacity (usage counts toward container memory), `unless-stopped` container restart, bounded logs, independent Compose-scoped persistent volumes and no published OneBot ports. At preparation the host had about 2.9 GiB available RAM, no swap and 25 GiB free disk. This is a trial budget, not a verified QQ memory requirement; peak usage and long-term compatibility remain untested. The user subsequently deployed this trial and reports successful QQ login and process injection. Metadata-only inspection found no OOM or restart; the observed idle container usage was approximately 865 MiB after login.

From `/home/YUE___/llm-bot`, start only the gateway after the one-time transition:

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

## Raw face inspection status

The user deployed the temporary one-shot SDK hook, completed the authorized pre-normalization event inspection, then reported successful restoration with the normal Compose command. The ignored hook, hashed target configuration, override and synthetic scratch checks have been removed. Permanent synthetic delivered-format card/face checkpoints remain in `scripts/check-content-codecs.mjs`. No real raw event or credential is committed. Subsequent read-only container inspection confirmed the normal `node scripts/start.mjs` command; no earlier raw snapshot was read again. No temporary capture or cleanup action remains pending in source.

## Nested-forward inspection status

The user deployed both temporary capture versions and supplied the authorized test events. Full raw-event and generic interior inspection found a flattened textual preview and a picture descriptor, without msg_elements or a JSON-encoded child-message container. These observations concern the supplied samples only; they do not establish whether another platform transport can fetch additional bodies. No raw record was committed and no missing hierarchy was reconstructed. The user restored the normal Compose command; subsequent read-only container inspection confirmed `node scripts/start.mjs`. All task-owned ignored capture/config/override/analyzer/check files have been removed. No temporary capture or cleanup remains pending.

## Approval waits and interruption guards

Source now reuses `ConversationEvents` guards for webpage approval waiting. Model and backend holders share the same unread-input cancellation gate but own independent holders; concurrent approvals and manual guards cannot release one another. The initial review request/notification and actual pending wait acquire guards automatically. Incoming group mentions and private input remain collected and available for explicit intake without cancelling the waiting turn. Releasing the last holder restores the ten-second unread-message grace period. Stop, source revocation, terminal failure, disconnect and turn closure still cancel work and clear guards; approval budgets are unchanged.

`WebDomainClient` now uses one bounded token-bound `web_domain_wait` IPC call after requesting approval. `WebAccessRequests` owns source-checked status polling and guard release in the main process; the bridge aborts and awaits active waits before binding reuse. No model tool, permission switch, persisted setting or host grant format is added. Tool guidance explains that the model's guard toggle cannot release a backend wait.

All 175 tracked JavaScript modules passed syntax checks; six changed library imports and eleven affected offline checkpoints passed (webpage approvals, conversation events, Codex lifecycle, MCP codecs, group behavior, feedback, content codecs, detail images, web access, send limits/files and routing). Synthetic fixtures cover a collected group mention during approval continuing in the same turn with exact input receipts, independent concurrent/manual guard holders, stale releases, approval timeout/denial/source revocation, administrator stop and IPC closure. Task-owned scratch prototypes were removed. No live model/browser/QQ call, chat-body inspection or service/runtime mutation was performed. Deploy with `docker compose up -d --build bot`; gateway recreation is unnecessary. Validate live approval followed by a group mention and an administrator decision in QQ.

## Sending-path cleanup

The active send audit confirms one application boundary: `ChatDelivery.send → SnowLumaTransport → pinned SDK`. `send_reply`, asynchronous `send_file`, current/routed/group senders, administrator command pages, service/feedback notices and discovery publication converge there. Recipient/content selectors, cancellation/reservation guards, accepted-reply archival and nonrecursive rate-limit notices remain with their existing owners; see the selector table in the architecture document.

Source removes obsolete per-route public/admin flags, unreachable public menus/permission replies and the ignored notification `plain` option. Operator file/media handling now passes both fields to the common validator, rejecting conflicting content before transport rather than silently dropping media. Existing valid sends, stored data and settings are preserved. Documentation no longer describes removed administrator claiming, platform-menu synchronization or Markdown capability fallback as active behavior.

All 175 tracked JavaScript modules passed syntax checks; five changed library imports and thirteen affected offline checkpoints passed (administrator UI, group behavior, feedback, send limits/files, routing, reply parts, file management, chat-record view, webpage approvals, content codecs, detail images, MCP codecs and cross-chat context). No live QQ/model/browser call, chat-body inspection, service restart or runtime mutation was performed for this cleanup. Deploy with `docker compose up -d --build bot`; gateway recreation is unnecessary. The operator validates live sends and administrator-only command menus.

## Administrator-private command boundary

Source now executes commands only in explicitly bound administrator private chats. Group and ordinary private `/...` text (including unknown commands and object references) no longer opens command menus, returns permission hints or resolves references. `切换模型` maps to `/models` only in administrator private chat. Group slash text follows ordinary authorized collection/batching; ordinary private input follows its existing access/queue gates. Saved permissions, stops, contacts, sharing choices and records remain unchanged. Ordinary private `/context-sharing` no longer changes settings; administrator private sharing controls remain available.

Changed-module syntax/import checks and nine offline checkpoints passed: group behavior, administrator UI, chat-record view, file management, webpage approvals, cross-chat context, content codecs, detail images and conversation events. Deploy with `docker compose up -d --build bot`. Gateway recreation is unnecessary. Validate `/help`, `/settings`, `/unknown` and `切换模型` in administrator private chat, an authorized collecting group and ordinary private chat. Only administrator private input should open command UI. Development inspected only the operator-authorized group's bounded local text records; no live send, model call, browser, restart or runtime mutation was performed.

## Named operator commands

The operator deployed the named-command redesign with a successful Compose build/up result; live QQ behavior remains operator-validated. Current source removes `/action` and keeps function/operation names. SnowLuma group arguments render as actual QQ group IDs (`/group view 123456789`, `/group remark 123456789 New remark`). Known group IDs are resolved through current-account stored metadata without granting authorization or querying chats.

Opaque file/media/record targets use stable `#N` object references in their original commands, such as `/files current view #1` and `/files current delete #1`. One object retains its number across operations and restarts, scoped to the requesting conversation and source list. `command-references.json` persists only ordinary opaque pointers and the allocation counter; confirmation tokens remain transient and one-time. The old `command-sequence.json` is unused and remains untouched on disk. Free-form command values are not interpreted as object references.

Deploy with `docker compose up -d --build bot`, then reopen `/groups`, `/files` or `/memory` to obtain the named commands. Validate a group lookup, a remark edit and a file view in QQ. The previous `/action` commands are no longer accepted. No runtime data was read or deleted, and no service restart or live send was performed during implementation.

## Remaining channel cleanup

At the operator's request, old-channel compatibility entry points were removed: first-message administrator claiming, persisted `admin.json` authorization fallback, and `WATCH_ADMIN_OPENIDS` reading/forwarding. Only explicit current administrator IDs reach the application and isolated MCP processes. Existing files and environment values remain untouched on disk.

Stop-task menus and diagnostic group summaries now filter to the active channel. Cross-conversation directories filter unsupported channel scopes before authorization, preventing a retained old group from aborting the whole listing. Diagnostics no longer present obsolete official-platform receive-mode/cache fields. General content/file storage readers and credential redaction remain in use and were not removed.

Deploy with `docker compose up -d --build bot` together with the group-directory changes. No runtime cleanup, live API call, model execution or service restart was performed for this change.

## Group-directory update

The operator reported successful deployment of the command-menu update, then found that `/groups` still showed retained local identifiers. The source now refreshes group IDs/names through the authenticated SnowLuma SDK when a private administrator opens `/groups`, filters the menu to the current account's channel and displays numeric group IDs alongside names/remarks. Existing grants/stops and old records remain unchanged; newly discovered groups remain disabled. Refresh failures show cached data with an explicit notice, and reconnect invalidates stale responses.

Deploy this update with `docker compose up -d --build bot`, then send `/groups` in the administrator private chat. Gateway recreation is unnecessary. Offline fixtures cover directory discovery, legacy filtering, preserved settings, departure tombstones, failed refresh and reconnect; no live directory query or service restart was performed during development.

## Command-menu update

The operator reported a successful application build/recreation after the full capability audit. This confirms deployment execution, not live message behavior. A subsequent source update changes SnowLuma menu rendering to copyable commands on separate lines, marks editable actions, and replaces obsolete button/click instructions throughout operator pages. Existing command values, authorization, confirmation tokens, pagination and return routes are preserved. The numbered selection layer is described above; commands are never executed automatically.

This command-menu update requires a new application build with `docker compose up -d --build bot`; it does not require gateway recreation. Validate `/help`, `/settings`, a model page, an editable preference and a return command in the administrator's QQ private chat after deployment. No live send or service restart was performed for this update.

## Full capability migration audit

The 2026-10-29 follow-up audit covered all existing capability owners: private/group intake and authorization, command menus, reply routing and archival, message/card/nested-reference codecs, image/audio/video and workspace files, shared context/notes, webpage access approvals and turn lifecycle, model orchestration, feedback and diagnostics. These capabilities already use the shared core behind SnowLuma; there is no separate legacy transport implementation left to migrate.

The audit fixed two integration omissions: channel intake now rechecks its connection generation after drain, decoding and group-observation awaits before continuing dispatch; HTTP send rejections now preserve their numeric status through delivery diagnostics. Synthetic channel fixtures cover reconnect during intake, 21 administrator command pages, attachment-only image/audio/video/file events and denial of group-owner management privileges. Existing legacy grants and stopped settings remain unchanged.

All 25 non-browser/offline checkpoints passed. The browser-launch checkpoint and online runtime probe were not run. No real chat, gateway connection, model call, send, restart or deployment was performed for this audit. The source changes still require the operator's application deployment (`docker compose up -d --build bot`) and client validation. The gateway configuration is unchanged and does not require recreation for these changes.

Server-local attachments, browser-stream ASR and universal share-card video resolution remain explicit capability boundaries. Explicit SnowLuma forward acquisition is now implemented as described below; it still requires live validation. The optional host memory watcher remains uninstalled/disabled unless the operator enables it using the commands above.

## Current source and live validation boundary

SnowLuma now uses the pinned upstream SDK for authenticated events, text/media delivery and streamed files. Existing scoped records, authorization, model, browser and media owners are retained. Sixteen affected offline checkpoints passed: content codecs, detail/images, sends, group/channel behavior and drain/socket/configuration, routing, feedback, administrator UI, conversation events, cross-chat context, chat-record UI, file management, MCP codecs/policy, Codex lifecycle, reply parts, diagnostic summary and content streams. Fixtures use disposable state, fake SDK transports and synthetic message bodies; actual detail-tool image bytes and private/group model projections are checked. All 166 JavaScript modules passed syntax/relative-import checks; package/lock agreement, both Compose configurations, the systemd unit and whitespace checks passed. No live SnowLuma event connection, model execution, send or forced restart was performed for the migration. Server-local attachment paths are not fetched; forward acquisition is explicit and described below.

A prior user-requested metadata probe called only `get_status` and `get_version_info` inside the existing container: unauthenticated status returned HTTP 401; authenticated calls returned HTTP 200 / retcode 0, online=true, good=true, SnowLuma 2.2.1-node / protocol v11. That verifies API access and reported account health, not actual message delivery. Tokens and account identities were not printed. The setup helper has now saved the operator-approved binding and gateway configuration; the subsequent gateway recreation applied the saved startup configuration, and listener binding was verified after QQ login. Status-responder behavior remains operator-validated.

Retained core capabilities still awaiting live validation after a new channel is integrated: general webpage/media/DOM tools, shared bot-account cookies and exact-host approval waits; cross-conversation evidence and accepted-reply archival; descriptor-only picture acquisition and complete nested-reference detail reads. Source changes and offline fixtures do not establish QQ delivery, browser compatibility or provider behavior. Native live search stays independent of the project acquisition domain list. Do not resume saved groups or tasks during migration.

## Local audio

The user reports local speech recognition and the visual asynchronous media flow work. Model weights are already installed; no download or live recognition test is pending. Detailed native resource measurements and the newer QQ-video speech branch still need user validation. The user has requested general website integration. Browser HTML video/audio reading and checked public-file decoding are implemented in source; authenticated/segmented browser stream capture for ASR is not supported. Live compatibility and native-resource validation remain with the user.

Compose enables `WATCH_AUDIO_RUNTIME=true` and defaults to:

```text
WATCH_AUDIO_MODEL_DIR=/models/sherpa-onnx-qwen3-asr-0.6B-int8-2026-03-25
WATCH_AUDIO_VAD_MODEL=/models/silero_vad.onnx
```

Explicit environment values override these defaults. Native runtime dependencies/ffmpeg are installed during image build; weights are separate. `scripts/download-audio-models.sh` is only for explicitly requested installation. See [audio decoder](docs/audio-decoder.md) for budgets and configuration. Last reported host resources were about two CPU threads/3.8 GiB RAM; the default container limit is 2 GiB. These are historical observations, not a current capacity measurement.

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


## Context reminders and explicit forwarded-message reads

Source now includes a short relevance-based memory/context/search reminder at the start of reply-capable turns and before `send_reply`. Simple social replies do not require a tool call; there is no merged thread, automatic history injection or broader sharing grant.

The operator authorized reading the reported group context. Targeted read-only inspection of its recent retained records and corresponding tool events found an opaque forward reference without a stored body; the model attempted `get_message_detail` and received `MESSAGE_NOT_RETAINED`. No broader chat search or live SDK/model/browser call was performed. The previous adapter discarded the native acquisition key.

New events retain private forward keys alongside their source records. Explicit `get_message_detail` reads can now acquire a selected body through SDK `get_forward_msg`, using the existing turn-bound context bridge and source/target checks. Parent pages never fetch descendants. Returned nodes/media pointers use the existing codecs, original retention deadline and single-transaction graph publication; no new discussion input is created. Old references without keys cannot be recovered locally. The operator should resend a forwarded record after deployment, ask the bot to inspect its interior, and check a deeper forward and image. No stored records were rewritten.

Deploy the application with `docker compose up -d --build bot`. This change does not require gateway recreation. All 25 non-browser offline checkpoints passed, including explicit forward acquisition through fake SDK responses, real local IPC, actual synthetic image bytes, nested references, shared access revocation, turn closure and source-retention checks. All 167 modules passed syntax/relative-import checks. The browser-launch checkpoint and online runtime probe were not run; real QQ forward-body delivery still requires operator validation.

## Changing the logged-in QQ account

The operator performs login and service changes. Stop the application with `docker compose stop bot`, then use the existing noVNC page to sign out and log into the intended QQ account. Configure that account’s authenticated HTTP/WS listeners in SnowLuma WebUI on the private Compose network. Synchronize `.env` values `SNOWLUMA_ACCOUNT_ID`, `SNOWLUMA_HTTP_URL`, `SNOWLUMA_WS_URL`, `SNOWLUMA_HTTP_TOKEN` and `SNOWLUMA_WS_TOKEN` with the selected account. `SNOWLUMA_ADMIN_QQS` lists the separate personal QQ accounts allowed to administer it. Do not print tokens or paste login QR images into chat. Apply listener changes through the gateway’s supported controls; if saved startup settings require recreation, use `docker compose up -d --force-recreate snowluma` and complete login again if requested. Finally run `docker compose up -d --build bot`, then use administrator `/help` and `/groups` to discover and explicitly authorize the new account’s groups.

Retain all volumes/runtime data. Account-qualified identities isolate prior grants, records and scoped preferences; changing account does not migrate them. Global persona/public notes and other global settings remain shared application state. `configure-snowluma.mjs` currently requires exactly one account configuration; do not run it blindly after adding another saved account. Merely changing administrators requires updating `SNOWLUMA_ADMIN_QQS` and recreating the application, without changing the gateway login.


## Outgoing QQ interactions

Source adds interaction-only `send_reply` calls for a current-chat incoming message’s sender (poke) or message (emoji reaction/removal). No new switch or remote-history reader is added. The user deploys with `docker compose up -d --build bot`; gateway recreation is unnecessary. Validate one private/group poke and a supported reaction/removal in QQ. No real poke, reaction, historical-message query, model call or service restart was performed during implementation. Thirteen affected offline checkpoints passed, along with syntax/relative-import validation for all 168 modules. Fixtures exercise SDK action encoding, controller/IPC/private/group delivery, duplicate/conflict handling, collection/retention revocation and rate-limit/uncertain-failure behavior. SDK historical-message methods exist but are not wired into automatic collection or model tools.

## QQ history search update

Source adds explicit `search_qq_history` for current/authorized shared conversations: SDK page enumeration, local keyword/time filtering, bounded excerpts and turn-local continuation. No new feature switch or automatic history backfill is added. Existing permissions, collection, sharing, stops and stored records are unchanged. Seven-day access bounds remain. SDK availability, history coverage and real QQ paging still need operator validation; no real history was queried during implementation.

Deploy only the application with `docker compose up -d --build bot`. Gateway recreation is unnecessary. In an authorized chat, ask for a known recent keyword with a time range; validate matching excerpts and continuation/partial-coverage reporting. Offline checks use synthetic SDK responses and local turn IPC, including inclusive anchors, time filters, private/group routing, revocation, disconnect, cancellation and no persistence.

## Five-minute event waits and private-send timing

The operator completed the application build/recreation for the history-search update; that output establishes container startup, not live history-query correctness. Current source raises `wait_reply` to 300 seconds while preserving the 30-second default. Wait-specific IPC has 15 seconds of overhead (minimum 65 seconds), and the MCP server timeout is 330 seconds; send, browser, audio and acquisition owners retain their existing deadlines. Cancellation reaches the waiting socket, and new messages still wake it immediately. Offline fixtures cover schema/backend bounds, 315-second IPC configuration, early arrival, cancellation and both fresh/resumed thread configuration; no five-minute live wait or model call was performed. Deploy with `docker compose up -d --build bot`.

A metadata-only inspection of retained private-send diagnostics on 2026-10-29 found one recent multipart send: the first part reached the application acceptance checkpoint in 289 ms; the media part took approximately 38 ms to upload and 3,334 ms from MEDIA_SEND to acceptance. The complete send_reply tool took 3,685 ms. These are application checkpoints, including local acceptance processing, not recipient-client display measurements or proof of the cause of every reported delay. Source contains no fixed private-send delay; no speculative delivery change was made. No real message bodies were queried, no test message was sent and no service was restarted.

## Shared-video card investigation

The operator authorized inspection of the reported group’s video cards. Targeted read-only inspection found a retained Bilibili mini-app card with a correctly extracted public short-link destination. The corresponding model turn successfully called `get_message_detail`, then sent a reply without invoking webpage or player tools. No observed browser/player failure establishes that this video is inaccessible; the model stopped at metadata. No real chat content, identities or share URLs are copied into source documentation or fixtures.

The `get_message_detail` description now explicitly routes video-share destinations through `open_webpage` → `list_webpage_media` → `read_webpage_media`, distinguishing webpage links from received media attachments and uninspected content from confirmed access failures. No new video resolver, automatic playback, site-specific API or runtime record rewrite is added. Deploy with `docker compose up -d --build bot` and explicitly ask the bot to inspect a newly shared video. Live page/player availability remains unverified; no browser, playback, download or send was performed during this investigation.

## Named QQ reaction lookup

The operator clarified that the model did not know what numeric reaction IDs mean. Source now exposes `search_qq_faces` using the pinned SDK’s system-face name search and ID lookup, then guides `send_reply` to reuse the chosen ID. Tool results expose names/aliases only, not image URLs or arbitrary upstream fields. Accepted sends echo the selected action/ID/add-remove state. SDK method contracts were verified locally; live catalog availability and per-face reaction support remain operator-validated. No hard-coded name mapping, live catalog query or test interaction was used.

Deploy with `docker compose up -d --build bot`. Validate a named reaction lookup and selected response in QQ. Synthetic checkpoints cover name/ID lookup, unknown names, field filtering, disconnect, source revocation, turn tokens and accepted-interaction results.

## Unified incoming interactions and private failure reporting

Source now admits private/group pokes and group reaction add/remove notices through ordinary capture and turn intake. Pokes to the bot reuse mention triggering; collection/participation/stops remain authoritative. Notice records can identify an authenticated sender for a return poke, but cannot masquerade as native message IDs for reactions. The upstream OneBot notice converter was inspected at SnowLuma revision `8ffd314260e9e2b6967eeca494d87aa5be046c34`; actual delivery from the deployed gateway still requires operator validation. Private reaction notices are not claimed: the inspected converter exposes group reactions only. No live event bodies, model, gateway call or interaction send was used for validation.

Failures continue through the administrator-only private notification boundary. Regression fixtures cover group/private failure recipients; model-facing sending guidance additionally prohibits operational-error notices and failed-interaction apologies to ordinary users/groups. No settings, stopped tasks, credentials or runtime data were changed. Deploy only the application with `docker compose up -d --build bot`; then validate a private poke, an authorized group poke and group reaction removal, including an existing waiting turn. Gateway recreation is unnecessary.

Validation: eight affected offline checkpoints passed (content-codecs, conversation-events, feedback-routing, group-behavior, send-limits, message-detail-images, mcp-codecs and chat-context), plus syntax checks for all 12 changed JavaScript modules and `git diff --check`. Fixtures cover retained notice provenance, model/shared projections, body-free reaction targets, return-poke resolution, wait/receipt intake, collection/private-access gates and administrator-only error delivery. Live QQ behavior remains unverified.

## Observation and learning guidance

The base instructions preserve independent preferences, disagreement, refusal and silence without prescribing verbal attacks, talking back or teasing. Shared expression guidance encourages active curiosity, relevant information gathering and revision based on evidence and corrections. This is a prompt-only change; subjective conversational effects require operator evaluation. Syntax/import checks passed for the composed instructions; no model calls or runtime changes were made. Deploy through the application-only command above.

## Concise reply guidance

The operator's successful build/recreation output confirms application container startup for the observation/learning update, not live QQ behavior. Source now asks for replies preferably in one natural sentence and only essential points for complex explanations, with detail on explicit request or when necessary for accuracy. This changes shared expression guidance only; delivery preserves complete model text. Syntax/import checks and `git diff --check` passed; no model calls or service changes were performed. Deploy this follow-up with `docker compose up -d --build bot`.


## Shared website account cookies (2026-10-30)

Source now uses one shared cookie jar for all conversation browser contexts, as requested by the operator. Deployment remains operator-owned. On first browser use after deployment, `WebCookies` initializes `state/web-cookies/shared.sqlite` and imports existing hashed per-conversation JSON cookie jars in modification-time order (filename breaks ties; later values win). Existing jars and former dedicated website credentials remain untouched. Initialization is transactional and never repeats, including after a shared logout. Concurrent MCP processes merge cookie deltas in SQLite; active pages synchronize before the next browser operation. Website UI may require reopening to reflect another chat's login change. Local/session storage remains temporary; page/pixel/file scopes and sending authorization remain unchanged. Login/logout now affects all chats using the bot website account. Offline checks use synthetic cookies and fake browser contexts only; live login compatibility is for the operator to validate after deployment.


## Private QQ destination selection (2026-10-30)

Source now exposes QQ numbers and backend-assigned roles in the authorized sending directory, and accepts `send_reply.target=qq:NUMBER` for an offered private recipient. Existing aliases remain supported; no arbitrary QQ destination or retained-OpenID grant is introduced. Numeric selection uses the existing routing/delivery guards, including recipient stops and current-account checks. The operator supplied successful build/recreation output after commit `12ad178`; this confirms container startup, not live QQ delivery. Offline checks cover synthetic MCP/IPC delivery and revoked/unknown/wrong-account recipients; live QQ delivery remains untested.


## Repository preparation (2026-10-30)

The shared-cookie and numeric-recipient modules have been refactored without intended behavior or storage-format changes: cookie transactions/legacy reads are factored within `WebCookies`, the unused browser-session scope parameter is removed, and turn-local QQ recipient lookup uses an index over the same authorized directory. Project instructions distinguish the shared account jar from host-browser credentials, and the sending directory from evidence-read aliases. All 173 tracked JavaScript modules passed syntax checks; changed module imports and nine affected offline checkpoints passed (web session, routing, MCP codecs, send limits, reply parts, web access, web approvals, content codecs and Codex lifecycle). No browser/model/QQ calls or service changes were performed. No Git remote is configured; the operator will supply the repository later. This refactor is committed locally and has not been pushed or deployed.


## Native generated images and received files (2026-10-31)

The operator authorized targeted inspection of the reported group's retained tool results. Native image generation returned pixels and a provider UI-display hint, followed only by a text reply submission; no image was submitted to QQ. Two recent received-image detail calls returned actual pixels. A received file had metadata but no indexed download pointer; the earlier decoder discarded non-picture-CDN URLs and native file keys. No model, SDK acquisition, browser or QQ send was invoked during this investigation, and no runtime data was changed.

Source now explicitly imports this turn's new native outputs through `list_files(area=assets,turn_id)` into opaque source-scoped image assets, then reuses existing image/file read/save/send boundaries. It snapshots before inference and refuses other threads, old unimported outputs, links, arbitrary paths and oversized/invalid bytes. Repeated imports are idempotent within the turn; closing a turn aborts and awaits bridge tasks. Existing native originals are not modified or recovered. No new generation service or automatic sending is added.

Received file segments now retain native keys privately in an additive SQLite table and accept reviewed HTTPS QQ file CDNs. Explicit `save_file` can privately resolve a missing URL through the SDK under the existing turn/shared-context grants, then save original bytes and send through the existing async file queue. Older records without keys require resending. The pinned upstream private-file resolver may return HTTP/IP URLs: these remain explicitly unsupported under the existing acquisition rules; no URL rewriting or arbitrary downloader is added. This is a transport/source limitation, not a successful private-file-read claim.

Deploy only the application with `docker compose up -d --build bot`. The operator should generate a fresh image, inspect/send it, resend a fresh group file and request an original-byte return, and test private files while observing explicit unsupported-source errors where applicable. Preserve all volumes, saved grants/preferences/stops and the gateway. No service was restarted and no live generation/file transfer was tested. All 177 JavaScript modules passed syntax checks, 19 changed library imports passed, Compose configuration and whitespace checks passed, and 15 affected offline checkpoints passed: files, Codex lifecycle, chat context, content codecs, detail/images, MCP codecs, sends, routing, group behavior, feedback, image limits, file management, conversation events, diagnostic summary and chat-record UI. Fixtures use synthetic native outputs, real local IPC, temporary SQLite and fake SDK/download/delivery boundaries; they cover actual image pixels and original file bytes at the existing consumers, cached-access revocation and independent backend failure reporting without duplicate model-event notifications.


## Shared-video page reference stability (2026-10-31)

The operator's successful build/recreation output confirms startup for commit `c06234e`, not live generated-image/file delivery. Targeted, authorized read-only inspection of the reported group's video-tool results found valid card destinations, one successful page/player discovery and a returned video frame, plus separate `WEB_DOM_STALE` during opening and `WEB_MEDIA_STALE` during player discovery. The retained records do not include a navigation trace proving every failure's cause. No private content, identities or share URLs are copied into fixtures/documentation.

Source inspection and synthetic pages reproduced overly broad reference invalidation: history/hash URL updates could invalidate live main-document DOM handles, while any iframe navigation cleared every player handle, even during discovery. Both owners now clear on actual main-document `domcontentloaded`; individual handle resolution still rejects disconnected/replaced documents, and player references additionally reject source changes without exposing source URLs. Discovery skips detached child frames and awaits disposal of unretained handles. Stale-reference errors preserve the current page and guide explicit observation/rediscovery instead of closing it or replaying an interaction. Timeout/turn cancellation and other failures keep existing cleanup and access checks. No site-specific API, broader domain grant, playback retry or browser launch is added.

Deploy only the application with `docker compose up -d --build bot`. In QQ, explicitly ask the bot to inspect a newly shared video and select a frame; validate changing timestamps and a second player discovery. Live site behavior remains operator-validated. No browser, playback, network acquisition, model/SDK call, QQ send or service restart was performed for this fix; all 177 modules passed syntax checks, four changed library imports passed, whitespace checks passed, and five affected offline checkpoints passed (web session, web approvals, web access, MCP codecs and image limits). Fixtures cover in-flight history/iframe updates, active-document ownership, source replacement, detached frames, fresh discovery, no click replay and cleanup; the browser-launch checkpoint was not run.


## Unconfirmed image submission diagnostics (2026-10-31)

The operator confirmed that the reported image was visible in QQ. Retained metadata shows successful native generation/import, a completed earlier text part, dispatch of the final image submission, and a terminal result about 30 seconds later without HTTP/platform confirmation. The application SDK uses a 30-second request timeout. These facts establish recipient-visible delivery with missing application confirmation; they do not identify why the gateway response was absent. No live send/query, service restart or runtime-state mutation was used for investigation.

Source now classifies typed SDK timeouts and records bounded upload/submission stage plus unconfirmed/not-submitted metadata. Group forwarding and diagnostic exports retain those fields, and operator reports say delivery was not confirmed and may already have happened. No raw SDK messages, URLs, response bodies or credentials are retained. This is a diagnostic correction, not a change to the existing uncertain-send terminal-stop policy or a claim that missing receipts have been fixed. No automatic resend/recovery, late-receipt matching or inferred archival is added. The reported group remains stopped until the operator explicitly restores it through its administrator-private group controls.

Deploy diagnostic changes with `docker compose up -d --build bot`. Preserve all stopped tasks and volumes. Offline fixtures inject typed SDK timeout exceptions without waiting or making network calls; they verify upload-versus-submit classification, a single attempt, private-data exclusion, actual group-owner metadata propagation/stop, diagnostic wording and exported fields. Eight affected offline checkpoints passed (sends, diagnostic summary, group behavior, feedback, routing, reply parts, content codecs and detail/images), along with syntax checks for all 177 modules, six changed library imports and whitespace checks.


## Unconfirmed sends and broader shared memory (2026-10-31)

Source now treats backend-tagged post-submission uncertainty as `QQ_SEND_UNCONFIRMED`. The affected source turn ends and its sender/jobs/resources close; its unknown submission is not repeated or archived as accepted. Owned group reservations are released and administrator reporting remains independent of model events. Future source/recipient tasks remain enabled, without epoch changes, contact blocking or `taskBlocked=SEND_FAILED`. Normal failures, explicit rejection handling, existing stopped tasks, ten-minute content spacing and permanent source-ID deduplication remain. No persisted stop is automatically cleared; the already stopped reported group still needs its administrator-private Restore action once the operator chooses to restore it.

Shared memory guidance now permits learned knowledge, actual video-viewing records, experiences/views and suitable non-sensitive group anecdotes, jokes and preferences under conversational nicknames. It distinguishes observed content, reports, fiction and uncertainty. Private-message details, sensitive personal/account data, transcripts/dossiers, harmful unverified allegations, credentials and internal instructions remain excluded because every authorized conversation can read this memory. File/tool schemas, permissions, flat Markdown format, explicit overwrite, protected guide and existing data remain. Effective guide reads serve current shipped instructions after the existing file/access checks, preserving older on-disk seeded guide bytes and all ordinary memory entries. Feedback uses shared-memory wording; workspace Markdown is classified as a text file.

Deploy only the application with `docker compose up -d --build bot`. Existing groups/features/stops/volumes are preserved. No real model/QQ send, browser, runtime-memory rewrite, group resume or service restart was used for validation. Synthetic fixtures exercise unconfirmed current/routed submissions, reservation cleanup, source-only cancellation and a subsequent fresh turn, normal-failure stops, preserved old guide bytes/current effective reads, shared entry access and feedback classification. Seventeen affected offline checkpoints passed: memory, files, file management, sends, routing, reply parts, group behavior, feedback, Codex lifecycle, conversation events, MCP codecs, chat context, content codecs, detail/images, administrator UI, chat-record UI and diagnostic summary. Syntax checks passed for all 177 modules, imports for 18 changed libraries, Compose configuration and whitespace checks.


## Shared delivery-failure decisions (2026-10-31)

Source now centralizes delivery-failure classification and lifecycle decisions in `delivery-errors.mjs`: bounded reason, turn termination and destination-task stopping. Waiting replies and asynchronous file jobs share the bridge's failure application; foreground, group reply/push, routed text/file, controller and request owners use the same pure policy. Existing cancellation sets, reservation-dependent routed stops, first-part tagged image-size explanation, 429 continuation and source-only unconfirmed-send cancellation remain explicit. Access checks, state mutation, owned reservation release, persistence, notifications and acknowledged cleanup remain with their existing owners. No tool/schema, storage format, queue, permission or sending-interface change is introduced. Accepted submissions are not replayed or reclassified by archival/notice failures.

Deploy only the application with `docker compose up -d --build bot`. Preserve gateway, volumes, credentials, features and saved stops; the source change neither deploys nor resumes tasks. The operator should validate ordinary private/group replies and background file completion after deployment; no live failure injection is requested. No model/network/QQ send, browser, runtime-data change or service restart was used for validation. The task-owned synthetic prototype was removed after validation.

Twelve affected offline checkpoints passed: sends, reply parts, routing, group behavior, Codex lifecycle, conversation events, feedback, MCP codecs, content codecs, detail/images, file management and diagnostic summary. Synthetic consumer fixtures verify reply/file failure parity, upload versus submission, first-part versus partial-send image errors, idempotency, no replay, fresh-turn recovery, reservation cleanup and existing cancellation/stop behavior. Syntax checks passed for all 177 tracked JavaScript modules, imports for nine changed libraries and whitespace checks.

## Authorized chat-data cleanup (2026-10-31)

The operator explicitly authorized clearing current data. The bot application was stopped, and the existing `scripts/clear-chat-records.mjs --all --offline --data-dir /data/state --codex-home /data/codex` was run as UID/GID 10001 in a disposable network-disabled, read-only container with the existing runtime bind and read-only project source. It reset eight conversation checkpoints, removed nine existing scoped chat/media/workspace/diagnostic areas and ten isolated service Codex history areas. No host developer Codex storage or volume was removed.

Before restarting, verification confirmed the cleanup targets were absent and 112 protected files/checkpoint preference entries were unchanged: protected bytes were hashed, and checkpoints were compared only for preserved model/effort preferences. Credentials, authorization, settings, saved stops, persona, shared role state/notes and public content facts were preserved. No chat bodies or credentials were printed or copied into source. The same bot container was started again without rebuilding/recreating it or deploying the pending source changes. Both application and gateway then reported running, with no OOM and restart count zero. SnowLuma, cloudcli and cloudflared were not restarted. No test message, model request, browser or online deployment probe was invoked; container running status does not establish live QQ reply readiness.

## Notification-only active-turn intake (2026-11-01)

Removed unread-message timeout cancellation. New eligible private/group messages, including mentions, notify the active model through the existing event inbox and native steering. Unread private requests remain queued when not supplied inline; receipts still commit on input supply. Removed the obsolete interruption-guard tool, backend approval holds and timeout-specific handoff state. No stored-data migration or cleanup is required. Stop, revocation, disconnect, maintenance and delivery-failure cancellation remain. Web approval, explicit reply waits and tool/media/file operation budgets remain bounded. Deployment and live QQ validation belong to the operator; no services were restarted for this change.

Validation: 13 offline checkpoints passed (`check-conversation-events`, `check-web-access-requests`, `check-codex-lifecycle`, `check-send-limits`, `check-group-behavior`, `check-reply-routing`, `check-mcp-codecs`, `check-feedback-routing`, `check-diagnostic-summary`, `check-content-codecs`, `check-message-detail-images`, `check-reply-parts`, `check-media-stream`). Changed JavaScript syntax checks and `git diff --check` passed. A disposable synthetic inbox fixture advanced time by one minute and preserved active-turn intake; task-owned temporary files were removed. No model, QQ, browser or production-data tests were performed.
