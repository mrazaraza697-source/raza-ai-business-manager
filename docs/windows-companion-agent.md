# Windows Companion Agent — Integration Design

## Goal
Connect the existing RAZA AI BUSINESS MANAGER web dashboard to one explicitly paired Windows computer through a lightweight local companion process. The website alone cannot access arbitrary Windows files, applications, mouse, or keyboard.

## Verified current state (2026-12-18)
- The canonical application is the existing Vercel project `raza-ai-business-manager`, sourced from `mrazaraza697-source/raza-ai-business-manager`.
- The isolated implementation branch is `raza-tech-ai-unified-agent`; production `main` is unchanged.
- The current API router authenticates browser requests with Supabase Auth and routes them to server handlers.
- `lib/handlers/agent-control.js` manages user-owned AI job records and approvals. It is not a Windows device transport.
- The current Supabase project is active. Its public schema contains `agent_jobs`, but no device registry or pairing-code table yet.
- At the start of the audit, the canonical branch did not contain the Electron app. The existing source was recovered from `desktop-notes-reminders` and copied into this isolated branch under `desktop/`.
- The additive device tables were subsequently applied to the active Supabase project and verified. No Production Vercel deployment or alias was changed.

## Proposed connection flow
1. The signed-in dashboard requests a short-lived pairing challenge from the authenticated server.
2. The server creates a cryptographically random, single-use code with a short expiry (target: 5 minutes). Only a hash of the code is stored.
3. The Windows companion displays a device name and asks the owner to enter the code shown in the dashboard.
4. The companion exchanges the code over HTTPS. The server atomically consumes the challenge and creates a device record tied to the authenticated owner.
5. The server returns a random device credential once. The companion stores it using Windows DPAPI / Credential Manager; it is never stored in browser localStorage or logged.
6. The companion makes outbound HTTPS heartbeat/poll requests. No inbound port, public tunnel, or firewall opening is required.
7. The dashboard shows paired device name, online/offline state, last-seen time, and a revoke control.

## Desktop action scope
- Dashboard requests and the Windows companion use `target_process: "any"` to describe the currently active app.
- Each action batch is limited to 10 allow-listed mouse/keyboard actions, expires quickly, requires explicit Dashboard approval, and then requires a separate local Windows **Allow once** confirmation.
- The local agent captures the active window before approval and verifies it has not changed before execution. Emergency stop cancels remaining actions.
- This does not permit arbitrary shell commands, PowerShell supplied by the dashboard, unrestricted file reads/edits/deletes, or bypassing site/account security.
- Migration `20261229060000_allow_any_active_desktop_target.sql` corrects the later queue-schema constraint that had regressed the target to Notepad, aligning new database writes with the existing dashboard/agent contract.

## Security requirements
- Separate user-session authentication from device authentication. A device credential must be bound to one user and one device.
- Store only a cryptographic hash of device credentials on the server; compare safely and support rotation/revocation.
- Pairing codes are single-use, short-lived, rate-limited, and stored hashed.
- Every API request checks device status, owner, expiry/revocation, and allowed capability.
- Start with read-only folder/file metadata search only. Do not upload file contents automatically.
- Do not accept arbitrary shell commands, PowerShell strings, scripts, executable paths, or unrestricted filesystem paths from the web app.
- Use a strict operation allowlist, canonicalize paths, block traversal and protected/system locations, cap result counts and response sizes.
- Opening a file or app is a separately gated capability. Mouse/keyboard automation comes later and requires a visible local indicator plus per-action approval.
- Deleting, overwriting, installing software, changing Windows/security settings, publishing, payments, and sensitive data sharing always require explicit owner approval.
- Provide a local emergency pause/stop switch and a server-side device revoke action.
- Do not place Supabase service-role/secret keys, Gemini keys, or other server secrets in the companion or browser.

## API surface (implemented on the isolated app branch)
- `POST /api/router?handler=device-control&action=pair-request` — authenticated dashboard creates a five-minute one-time pairing challenge.
- `POST /api/router?handler=device-control&action=pair-exchange` — companion consumes the code once and receives a device credential.
- `POST /api/router?handler=device-control&action=heartbeat` — device authenticates and reports health/capabilities.
- `GET /api/router?handler=device-control&action=list` — authenticated owner lists paired devices.
- `POST /api/router?handler=device-control&action=revoke` — authenticated owner revokes a device.
- Command polling and result submission are intentionally not implemented; heartbeat currently returns an empty command list.

## Data model applied and verified
- `agent_devices`: device id, owner user id, display name, credential hash, status, granted capabilities, created/last-seen/revoked timestamps, agent version. Applied in migration `create_raza_agent_device_pairing`.
- `agent_pairing_codes`: challenge hash, owner user id, expiry, consumed timestamp, created timestamp. Applied in the same migration.
- Both tables have RLS enabled, no anon/authenticated policies, and explicit service_role grants. Read-only verification confirmed no anon/authenticated SELECT privilege.
- A separate command/receipt queue may be needed later. Do not overload `agent_jobs` until the relationship between business jobs and local device operations is designed and tested.

All exposed tables must have explicit grants and RLS. Prefer service-side access through the existing authenticated router and server-only secret key; never expose privileged keys. Supabase's current Data API behavior requires explicit grants for newly created tables in projects with automatic exposure disabled.

## Next implementation sequence
1. Build the latest isolated branch into a Vercel Preview after the daily deployment quota resets.
2. Test dashboard code generation, one-time exchange, expiry/replay rejection, cross-user isolation, heartbeat, and revocation.
3. Test Windows DPAPI-backed credential persistence and offline/revoked states on the user's laptop.
4. Build a lightweight Windows installer with read-only mode as the initial default.
5. Test read-only file search, notes, reminders, and manual screen capture on the laptop.
6. Only consider Production after owner review and successful tests.
