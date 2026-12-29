# RAZA TECH AI — Persistent Project Handoff

Last verified: 2026-12-17

## Owner's goal (do not dilute this)
Build ONE continuous RAZA TECH AI personal/business agent for The Beauty Vault and the owner's Windows laptop + mobile phone. The owner wants to speak naturally and have the agent understand, plan, and carry out authorized work, including ongoing daily/weekly/monthly routines, then report results. This is not merely a chatbot or a dashboard. Keep working on the existing project; do not restart, redesign, or make the owner repeat completed steps.

## Communication rules
- Reply in Urdu (اردو رسم الخط), even if speech recognition/transcription arrives in Hindi.
- Simple, direct, beginner-friendly, one step at a time.
- Avoid wandering, repeated explanations, and asking for screenshots/settings already checked.
- Prefer doing repository/cloud work directly when connected tools allow it.
- If a local action genuinely requires the owner, give one exact copy-paste PowerShell command and wait for "hogya" before the next step.
- At every meaningful milestone, update this handoff file with verified state, changes, blockers, and the single next action.
- At the end of each work session, provide the owner a short copy-paste continuation message for a new chat. A chat cannot detect its own token/usage limit or proactively send a message when it closes; the handoff file is the durable continuity source.

## Existing project
- GitHub repository: https://github.com/mrazaraza697-source/raza-ai-business-manager
- Vercel app/domain: https://raza-ai-business-manager.vercel.app
- Supabase project ref: wdxqnoyjclplrgtudqfp (ACTIVE_HEALTHY)
- Product/assistant: RAZA AI BUSINESS MANAGER / RAZA TECH AI
- Business: The Beauty Vault
- Brand: luxury black + dark green + gold; preserve product labels, bottle shapes, and brand identity in marketing.
- The owner wants mobile and Windows laptop connected to the same assistant/identity, voice interaction, authorized computer control, business/social channels, and durable automation.

## Verified cloud state on 2026-12-17
- Supabase project is ACTIVE_HEALTHY.
- Edge Function `raza-agent-worker` is ACTIVE, version 10.
- Edge Function `raza-env-check` is a disabled diagnostic endpoint (returns 410).
- Supabase pg_cron job 2 is active and scheduled every minute; it calls `raza-agent-worker`.
- Recent `net._http_response` entries for the worker returned HTTP 200.
- Worker queries due `agent_jobs` in queued status, obtains a claim, and calls the Vercel Gemini proxy to generate a JSON plan. It does NOT autonomously perform arbitrary external actions.
- Worker creates tasks only for an already approved plan; unapproved plans go to awaiting_approval. Its prompt explicitly prohibits publishing, sending messages/emails, spending money, purchases, deleting data, changing accounts, or external-service actions.
- Existing public tables include: `agent_jobs`, `tasks`, `ai_memories`, `saved_content`, `meta_page_connections`, `social_autopost_posts`, `social_autopost_settings`, `facebook_auto_reply_events`, `facebook_auto_reply_settings`, WhatsApp conversation/message/customer tables, `customers`, `orders`, `products`, `business_settings`, and `meta_oauth_states`.
- Current database had one completed test job: “RAZA TECH AI Gemini connection test”; it created 3 internal tasks. This is a successful planning/task-record test, NOT proof of full autonomous execution.
- Vault secret lookup confirmed `raza_agent_cron_secret` exists. It did not confirm a Gemini API secret in Supabase Vault; Gemini is called through the Vercel proxy.
- Social/Meta connection is not fully verified end-to-end. Earlier app issue: Meta login completed but The Beauty Vault Page was not returned, despite Page access being assigned in Meta Business Suite. Do not claim publishing works until tested.
- Existing desktop Electron prototype (local owner machine): AI Chat, read-only File Search, Notes & Reminders. Notes save locally. Reminder add previously failed validation (“Reminder ka title aur future date/time enter karein.”). Desktop reminder notifications only while app is running in the prototype.
- Mobile voice assistant, trusted voice identity, continuous laptop/mobile link, and full computer-use permissions are NOT yet complete.

## Safety and execution boundaries
- Start with read-only inspection and reversible low-risk operations.
- Do not delete files, send messages, publish posts, spend money, purchase, alter account security, or change external account settings without explicit owner approval.
- Voice identity must not be treated as secure authentication by itself; require device/account authentication for sensitive actions.
- Clearly distinguish planned, approved, executed, and verified actions. Never claim a task was done merely because a plan or database row exists.
- Background automation must have audit logs, retries, idempotency, per-action permissions, stop/pause controls, and human approval for consequential external actions.

## Work priorities (continue from here)
1. Inspect the existing GitHub code and Vercel routes for the current agent-job creation, approval, task UI, and Gemini proxy. Do not assume the app code matches database behavior.
2. Establish reliable persistent continuity/checkpoint updates (this file plus an in-app visible “Last agent checkpoint / Next action” record).
3. Build a real scheduled routine engine for daily/weekly/monthly recurring jobs, with timezone, due-time calculation, idempotency, run history, retries, and pause/stop controls. Do not create duplicate jobs.
4. Expand the worker in small, tested stages: safe internal tasks first; then explicitly authorized integrations. Keep approval gates for external actions.
5. Fix and verify desktop reminder validation and durable notifications; then connect desktop identity/session to the same cloud agent.
6. Implement mobile voice interface and shared account/session; then secure device-authorized voice commands.
7. Complete and test Meta/Facebook/Instagram and other channel integrations within official platform permissions. TikTok/WhatsApp require separate supported integration checks.
8. Implement actual laptop actions through a permissioned local desktop bridge; never claim cloud worker can directly control the local laptop unless the bridge is connected and tested.

## Required first action in a new chat
Read this file from the GitHub repository before proposing work. Then inspect the current repository/cloud state and continue at the first unfinished priority. Do not ask the owner to restate the goal or repeat verified setup. Update this file after any material change.

## Copy-paste continuation prompt
“ہم RAZA TECH AI / The Beauty Vault کے اسی موجودہ پروجیکٹ پر کام جاری رکھ رہے ہیں۔ پہلے GitHub repository میں NEXT_CHAT_HANDOFF.md پڑھو، اس میں درج verified state کو موجودہ Supabase/Vercel/GitHub state سے چیک کرو، مکمل شدہ کام دوبارہ مت کرو، اور اردو میں صرف اگلا عملی قدم شروع کرو۔ میرا اصل مقصد ایک ہی voice-enabled AI agent ہے جو میرے Windows laptop اور mobile سے محفوظ طریقے سے جڑ کر The Beauty Vault کے روزانہ، ہفتہ وار، ماہانہ اور social/business کام خود انجام دے اور نتائج رپورٹ کرے۔ ہر milestone کے بعد NEXT_CHAT_HANDOFF.md اپ ڈیٹ کرو۔”


## Additional code audit verified on 2026-12-17
- GitHub default-branch files inspected: `api/router.js`, `api/agent-gemini.js`, `lib/handlers/agent-control.js`, `lib/handlers/scheduler.js`, `lib/handlers/voice-auth.js`, and `lib/handlers/tasks.js`.
- `api/router.js` imports agent-control, scheduler, voice-auth, Facebook auto-reply, social-autopost, WhatsApp, tasks, and other handlers.
- `lib/handlers/agent-control.js` supports authenticated job creation, listing, approve, and reject. Created jobs default to `requires_approval: true`. This is a planning/approval flow, not general-purpose autonomous execution.
- `lib/handlers/scheduler.js` currently asks Gemini to produce a suggested content/activity schedule as text. It does not persist recurring daily/weekly/monthly schedules or execute them.
- `lib/handlers/voice-auth.js` contains owner voice enrollment/verification endpoints via Detectif, but requires `DETECTIF_API_KEY`; enrollment and live voice authorization are not verified as working.
- `api/agent-gemini.js` authenticates worker requests with the service-role key and requires `GEMINI_API_KEY`; it proxies plan generation only.
- The expected desktop source paths `raza-desktop/desktop/main.js`, `preload.cjs`, `renderer.js`, and `package.json` were not found on the GitHub default branch. Desktop prototype progress exists in prior owner-machine work; locate the actual branch/repository/path before editing it. Do not assume these files are in main.
- Next concrete code task: inspect remaining router/auth middleware and database migrations for ownership/RLS conventions, then design a persistent recurring schedule table + scheduler execution path with timezone, idempotency, audit history, pause/resume, and approval boundaries. Implement and test incrementally; do not treat the existing text-only scheduler as a completed automation engine.


## Owner's clarified autonomy requirement (2026-12-17)
The owner explicitly wants RAZA TECH AI to behave as a general-purpose laptop-and-business agent: understand natural-language intent, infer reasonable next steps, inspect context, identify work/problems proactively, plan, execute permitted tasks across the Windows laptop and business services, verify outcomes, recover from errors, and report. It should not require the owner to specify every small step. Treat this as the product's central requirement, not a request for a new separate project. Build one continuous agent identity shared by laptop and mobile.

## Additional implementation audit (2026-12-17)
- api/router.js verifies Supabase Auth user tokens for normal routes, applies a per-user in-memory rate limiter, and has special unauthenticated callback/health/cron exceptions. The current only router cron exception is social-autopost?action=cron; no recurring agent-routine route is present.
- lib/handlers/agent-control.js creates jobs with run_at, status='queued', requires_approval=true; listing is scoped by user_id; approve/reject operations also filter by owner. It is an authenticated owner-scoped control plane.
- lib/handlers/scheduler.js is still a Gemini text-only content/activity calendar generator; it does not persist routines or schedule executions.
- Live agent_jobs schema uses run_at (not scheduled_at), with status, plan, requires_approval, approved_at, attempts, last_error, started_at, completed_at, and ownership user_id. Existing RLS is enabled and owner-scoped for authenticated on both agent_jobs and tasks.
- Live agent_jobs currently has one completed Gemini connection test. Its result means 3 internal tasks rows were created, not that the AI controlled the laptop or completed external business operations.
- Active raza-agent-worker v10 is authenticated by x-raza-agent-secret read through raza_agent_worker_config. It checks due queued jobs every minute via existing pg_cron, claims rows by conditional status='queued' update, generates a restricted JSON plan via the Vercel Gemini proxy, and either sends it to awaiting_approval or creates idempotent tasks rows for an already approved plan. It does not execute laptop actions, social publishing, customer messages, or arbitrary integrations. Retry backoff is implemented for retryable failures.
- GitHub branches include desktop-ai-chat, desktop-notes-reminders, desktop-prototype, and feature/desktop-autonomous-foundation. The guessed path raza-desktop/desktop/main.js did not resolve on feature/desktop-autonomous-foundation; do not assume desktop source path. Inspect branch root/tree or search paths before editing.

## Architecture target for human-like autonomy
1. Perception/context: authorized read-only connectors for laptop files/apps/browser, business records, calendar/email/social inboxes, and device status; explicit scope and least privilege.
2. Reasoning/planning: intent understanding, context retrieval, estimation, prioritization, decomposition, uncertainty detection, and clarification only when genuinely necessary.
3. Execution layer: permissioned tools for local laptop actions and approved cloud integrations; each action has a typed contract, scope, risk level, timeout, and rollback strategy where possible.
4. Verification/recovery: check postconditions rather than trusting tool success; record evidence; retry idempotently; detect blocked/failed work and report accurately.
5. Proactive routines: persistent schedules and event-driven monitoring with timezone, deduplication, run history, retries, pause/resume/stop, and notifications.
6. Shared devices: one authenticated owner identity across Windows and mobile; local desktop bridge must be online for laptop control. Voice is an interface, not sufficient proof of identity for sensitive actions.
7. Trust/safety: automatic low-risk reversible/internal actions within granted scope; explicit approval for external messages/posts, spending, purchases, destructive changes, security/account changes, and other consequential actions. Maintain audit trail and emergency stop.

## Next concrete step after this audit
Map all existing migrations/schema and the desktop foundation branch's actual file tree; then implement the first useful vertical slice: a persistent owner-scoped routine definition + due-run history and scheduler claim flow that can safely create internal tasks. Do not yet advertise general laptop control or full business autonomy. Before any schema change, confirm migration source/history and document RLS/grants; test claim idempotency and timezone calculations.


## Desktop live-control + voice requirements clarified by owner (2026-12-17)
Owner described concrete target interaction: while their Windows desktop has multiple browser tabs/windows open (The Beauty Vault Facebook Page, TikTok, Instagram, website, and files), they want to speak natural commands such as 'click this, then that' and have RAZA TECH AI visually understand the current screen and operate the real mouse/keyboard across the whole laptop. It should understand the active window/tab and use mouse-like clicks, typing, scrolling, navigation, and file/app operations, not only operate inside its own chat window. The owner also wants The Beauty Vault website audited/maintained: identify unsuitable product images, propose/preview replacements, edit site code/layout where authorized, and publish approved changes; converse with customers. Website image deletion/replacement and republishing are consequential and require backup/preview/owner confirmation, never blind deletion.

Owner reports current desktop app hears their speech and can answer, but replies are text rather than reliable spoken Urdu. Current checked source in branch desktop-notes-reminders:
- desktop/renderer.js uses browser SpeechRecognition with recognition.lang='en-GB', continuous=false, interimResults=false. This is not configured for Urdu.
- Voice replies use `new SpeechSynthesisUtterance(answer)` without setting voice, language, rate, pitch, or selecting a consistent installed voice. This explains inconsistent system voice selection and language/gender changes.
- Current chat calls `window.razaDesktop.askAI(conversation)` and then uses speechSynthesis; there is no streaming voice/TTS service or stable selected voice configuration.
- desktop/main.js exposes only login, chat, folder selection, read-only filename search, local notes, and reminders. There is no global screen capture, active-window detection, mouse/keyboard control, OCR/vision, or arbitrary app control. File search remains read-only.
- The actual desktop files are under `desktop/` on branch `desktop-notes-reminders`, not under `raza-desktop/desktop/`. `feature/desktop-autonomous-foundation` tree contains web app files only; do not mistake it for the Electron desktop source.

## Required desktop agent design
A. Local Windows companion with authenticated owner session and explicit online/offline status. Use least-privilege IPC and strict command allowlists; no arbitrary renderer-to-shell execution.
B. Screen perception: capture the active display/window on demand, identify app/tab and visible controls using OCR/vision, maintain fresh coordinate map, and ask only when target is ambiguous. Do not rely on stale coordinates after window/scroll/layout changes.
C. Mouse/keyboard executor: real click/double-click/right-click, type, hotkeys, scroll, drag only when necessary; support stop/pause hotkey, action preview for risky operations, per-action logs, and post-action screenshot verification. Begin with harmless navigation/clicks and text entry.
D. Browser-aware automation: distinguish visible tab vs underlying website APIs; use connected authenticated browser profile. Do not bypass platform security/anti-bot restrictions. Use official APIs where more reliable.
E. Website maintenance: first crawl/audit and produce image/layout issues list; never delete or publish blindly. Create backups/versioned changes, preview, owner approval, then publish and verify live page. Customer communication also needs explicit send approval until a carefully scoped policy is established.
F. Voice: default listening locale should support owner's Urdu (test `ur-PK`; offer explicit English/Urdu switch and auto-detection only if supported). Pick one stable installed Urdu voice deterministically, set utterance lang/voice/rate/pitch, cache selection, and never silently change voice. If no Urdu voice exists on Windows, say so and install/use a consistent supported TTS voice rather than random fallback. Provide text fallback. Verify actual spoken output on target Windows machine; code-level selection alone does not prove voice is available.
G. Speech interaction should be continuous hands-free only with clear wake/stop controls, visible listening state, privacy indicator, and authenticated owner session. Voice identity alone is not authorization for sensitive actions.

## Next coding step
On `desktop-notes-reminders`, implement a small first vertical slice in this order: (1) deterministic voice selection and Urdu recognition locale with graceful fallback/status; (2) a local screen snapshot + active-window metadata API behind secure IPC; (3) safe mouse click/type/scroll tools with a hard emergency stop and screenshot verification. Keep file operations read-only initially. Before enabling click-anywhere, add an explicit user-started control mode and visible pause/stop. Test against actual Windows desktop; do not claim local mouse/voice behavior is verified from GitHub source alone.


## Desktop voice code change (2026-12-17)
- Updated `desktop/renderer.js` on branch `desktop-notes-reminders`, commit `9af7a867755713127b3fb98e98c75cb026d91532`.
- Speech recognition locale now defaults to `ur-PK` rather than `en-GB`.
- Speech synthesis now chooses one deterministic installed voice: previously saved voice name if still installed, otherwise sorted Urdu voice, otherwise sorted en-GB, otherwise sorted first available voice. It persists the chosen voice name in localStorage, sets explicit utterance voice/lang/rate/pitch, and reports if an Urdu voice is not installed.
- This is a code change only; it has NOT been tested on the owner's Windows PC. Actual available Windows voices vary by installed language packs and Electron runtime. Need owner to pull branch and run test before claiming spoken Urdu works. If no Urdu voice is present, install a consistent Urdu speech voice or integrate a reliable TTS provider; current fallback is stable but may not pronounce Urdu naturally.


## Desktop screen-awareness foundation (2026-12-17)
- On branch `desktop-notes-reminders`, added a `Screen Awareness` panel to `desktop/index.html` and wired it through `desktop/preload.cjs` and `desktop/renderer.js`.
- Added `raza:screen-snapshot` in `desktop/main.js`: capture is user-triggered only, obtains a primary-display thumbnail through Electron `desktopCapturer`, and reads the foreground Windows window title/process/PID through a fixed PowerShell + Win32 API script. Snapshot is shown locally in the app; this code does not upload the image to Gemini or any cloud endpoint.
- Tightened the IPC sender check so calls must originate from the current main BrowserWindow webContents, not any arbitrary `file://` frame.
- Relevant commits on `desktop-notes-reminders`: `a93d3cf829bd4d5aad96e36d0bf0f672b5859be7` (preload), `ca8fd0d8defe9bb90900b1c1b5e1105800b14dfd` (UI), `ce46f0bd3fc2559edd8b2664caa19552b0f96d71` (main IPC/capture), `531044e01a84c25835193ed0d64c5fa3d31f0ef6` (renderer), and `328f4bcd25c2eddfd697e0298648f190b7ac0d45` (PowerShell script quoting correction).
- This is source-code implementation only. It has NOT been built or tested on the owner Windows laptop. Screen capture, foreground-window metadata, Electron permissions, and PowerShell behavior remain unverified on the target machine.
- Real mouse/keyboard actions are intentionally NOT enabled yet. Next step: owner pulls this branch and verifies the new Screen Awareness capture. Then implement explicit user-started control mode, emergency stop, strict click/type/hotkey allowlists, action logs, and post-action screenshot verification before allowing any actual input.
- Existing reminder add validation remains unverified and unchanged; inspect the `datetime-local` value conversion and main-process date validation after screen capture is tested.


## Desktop pairing route hardening (2026-12-23)
- Fixed the remaining Windows companion API route mismatch in `desktop/main.js`: pairing, heartbeat, command completion, and desktop-action completion now use `/api/router?handler=device-control&action=...`.
- Removed remaining `/api/device-control` and `/api/router.js?handler=device-control` references from the desktop source.
- Desktop JavaScript syntax checks passed for `main.js`, `renderer.js`, and `preload.cjs`.
- Bumped the Windows companion installer version to `0.2.5` so this route fix is distinguishable from the previously installed build.
- Live Preview route probing timed out from this environment; it was not claimed as verified.
- Next exact step: commit and push this branch to trigger the Windows installer build, verify CI/Preview, then install `0.2.5` and perform a fresh pairing/heartbeat test without sharing secrets or pairing codes in chat.
 - Verified GitHub Actions run `51820903872` completed successfully on 2026-12-25.
- Verified installer artifact `raza-tech-ai-windows-installer`, artifact ID `17862395913`, size `102,020,833` bytes, SHA-256 `ff2d5db757443cd76abea0d96aa1b0b6f3304dac62d79aa252ab168acc641c61`, expires `2027-01-08`.
- Next exact step: download the 0.2.5 installer from run `51820903872`, install it on the Windows laptop, open Connect Dashboard, and perform a fresh pairing/heartbeat test using the latest branch Preview URL. Do not share the pairing code or device token in chat.
 - Local 0.2.5 unpacked runtime launched successfully on 2026-12-24: process `RAZA TECH AI` and window `RAZA TECH AI — Desktop` were detected.
- Local NSIS installer packaging failed because the host could not create the NSIS mmap (internal compiler error); this is separate from the successful hosted GitHub Actions installer build.
- Live Dashboard heartbeat state was not verified server-side because this chat environment did not expose an authenticated Supabase session or service credential; no pairing code or device token was requested or disclosed.
- Next exact step: install/run the hosted 0.2.5 installer artifact, open Connect Dashboard, use the latest branch Preview URL, and verify the existing device heartbeat. If the app is already paired, do not re-pair; use Refresh connection. Then verify Dashboard shows the device Online within 150 seconds.


## Desktop-control enablement attempt (2026-12-24)
- Owner supplied Preview URL `https://raza-ai-business-manager-i4cgf5xzr-raza-technologies-ai.vercel.app/`; HTTP HEAD returned 200 and the page opened to the RAZA account sign-in screen.
- Owner explicitly approved enabling full keyboard/mouse permission for the whole laptop. No permission was changed and no desktop action was queued.
- Source confirms Dashboard enables `desktop.control` only for an active paired device with a recent heartbeat; the handler returns 409 while the device is offline. Every action batch still requires a separate Windows "Allow once" prompt.
- This chat's browser has no signed-in Dashboard session, and the companion window was not available for heartbeat; no password, pairing code, or device token was requested.
- Next exact step: owner signs into the supplied Preview in their own browser and opens the already paired 0.2.5 companion, then refreshes connection. Once Dashboard shows the device online, use the already-given approval to enable desktop control; do not re-pair or issue any mouse/keyboard action without separate approval.


## Unified identity and voice safety repair (2026-12-24)
- Fixed `desktop/main.js` heartbeat behavior: it no longer overwrites the server URL saved during pairing. It validates and normalizes the saved HTTPS RAZA Vercel origin, then uses that same origin for heartbeat/result endpoints. This prevents Windows and the owner's selected Chrome Preview from drifting to different deployments.
- Bumped the Windows companion to `0.2.6`; updated `desktop/package-lock.json`.
- `node --check` passed for desktop `main.js`, `renderer.js`, and `preload.cjs`.
- Voice readiness is still incomplete: the web dashboard has an optional Detectif enrollment/verification flow requiring `DETECTIF_API_KEY`, and the desktop prototype has local Urdu speech recognition but no speaker-identity verification for desktop commands. Do not claim that the full laptop is restricted to the owner's voice yet.
- Full autonomous laptop operation is also not complete: allowed desktop actions remain a narrow set with a Dashboard approval plus a per-batch Windows confirmation; file operations remain constrained/read-only. Do not remove these gates.
- Next exact step: confirm the hosted 0.2.6 build succeeds, install/launch it, and verify its saved Preview URL and heartbeat. Then implement and test an explicit shared owner-voice authorization gate before any voice-triggered desktop command; voice match alone must not authorize sensitive actions.
- GitHub Actions Windows Companion Build run `51902865130` succeeded for commit `176b4e447ac4b1b1ed4f52f1309866a84d0a53d1`; syntax workflow run `51902865014` succeeded.
- Installer artifact `raza-tech-ai-windows-installer` ID `17894427672`, size `102,020,788` bytes, SHA-256 `e3d6166e413f586c10da37fc9dd3a6b88cc69e8cc0f5956c6a28406883851524`, expires `2027-01-09`.
- The supplied Preview returns HTTP 200. A credential-free POST to its heartbeat route returned HTTP 401 `Device authentication required`, confirming the route rejects an unauthenticated heartbeat; this does not verify the owner's paired-device heartbeat.
- Before the installation recorded below, companion 0.2.6 was not yet on the owner's Windows machine. Dashboard device status remains unverified, and full voice-authenticated laptop/Chrome autonomy remains incomplete.
- Owner approved installing and launching the hosted 0.2.6 artifact. The initial attempt ran short of C: temporary space; no personal files were deleted. The verified ZIP and installer were moved to D:, then 0.2.6 was installed at `D:\RAZA TECH AI`.
- Verified installed `resources\app.asar` contains `main.js`, `preload.cjs`, `renderer.js`, `index.html`, and `package.json` version `0.2.6`. The `RAZA TECH AI — Desktop` process/window is running.
- The desktop app's AX tree did not expose its HTML controls and the local screenshot API could not capture it, so I could not read the in-app connected/heartbeat text. The authenticated device's online status is still unverified; no password, pairing code, or token was accessed.
- Owner requested deleting every laptop file; declined because that would destroy unrelated personal data. Only generated build output and an incomplete installer download created during this work were removed; the verified installer archive is preserved on D:.
- Next exact step: confirm dashboard shows the existing paired device Online using the already signed-in owner session, then enable the previously approved desktop-control capability. Do not issue actions without fresh owner approval and Windows confirmation. Separately obtain consent before transmitting biometric voice samples to Detectif; the laptop does not yet enforce owner-voice matching.


## Desktop heartbeat network repair (2026-12-28)
- Owner reported `Connection check failed: Error invoking remote method 'raza:device-status': TypeError: fetch failed`.
- Companion source now retries the saved RAZA API origin and then the production `raza-ai-business-manager.vercel.app` origin with a 12-second timeout.
- Network failures now return an endpoint-specific status diagnosis instead of exposing only `fetch failed`.
- Desktop package bumped to `0.2.7`.
- Commit `caf5e2e` pushed to `fix-desktop-pairing-diagnostics`.
- The initial push-triggered runs required action and could not be approved through the fork-run approval endpoint (HTTP 403; that endpoint does not apply to these runs). Manually dispatched `Windows Companion Build` run `52357320676` and `Windows Companion Syntax Check` run `52357324498` on commit `e407edf763f5056890461236170881a2b4a01e66`; both succeeded.
- Downloaded and verified installer `RAZA-TECH-AI-Setup-0.2.7.exe` (102,021,025 bytes), SHA-256 `45bcd0df19940d7b4a10432f9a30ae917fbf2efccf3ea1608734cc3c8155fe1c`. GitHub artifact expires `2027-01-11T18:24:41Z`.
- Installer is saved in the session files folder for direct handoff. The owner's Windows app has not yet been upgraded to 0.2.7; install and retest connection status before enabling any remote desktop action.


## Desktop action schema alignment (2026-12-29)
- Found a server-side schema regression: dashboard and Windows companion send `target_process: "any"` with explicit local approval, but later migration `20261223000000_desktop_action_queue_schema.sql` restricted inserts to `notepad`.
- Added corrective migration `20261229060000_allow_any_active_desktop_target.sql`; it preserves the 1-10 action cap, `local_confirmation_required`, 60-second execution window, and optional task ID validation.
- Updated `docs/windows-companion-agent.md` to document the exact target and confirmation boundaries.
- Migration is source-only and has NOT been applied to Supabase. Before remote desktop actions can queue, install 0.2.7 and confirm heartbeat online, then apply the migration through the approved database migration process and test with a harmless action.
- Owner subsequently reported Supabase SQL Editor returned `Success. No rows returned.` after running the corrective migration. Treat it as applied based on owner report; it has not been independently queried/verified from this session.
- Next exact step: open the installed 0.2.7 Windows companion and press **Refresh connection**. Confirm it reports Connected/Online before using Dashboard actions; each action still needs Dashboard approval and Windows **Allow once**.
