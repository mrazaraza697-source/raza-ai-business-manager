# Windows Companion Agent — Integration Design

## Goal
Connect the existing RAZA AI BUSINESS MANAGER web dashboard to one explicitly paired Windows computer through a lightweight local companion process. The website alone cannot access arbitrary Windows files, applications, mouse, or keyboard.

## Verified current state (2026-12-18)
- The canonical application is the existing Vercel project `raza-ai-business-manager`, sourced from `mrazaraza697-source/raza-ai-business-manager`.
- The isolated implementation branch is `raza-tech-ai-unified-agent`; production `main` is unchanged.
- The current API router authenticates browser requests with Supabase Auth and routes them to server handlers.
- `lib/handlers/agent-control.js` manages user-owned AI job records and approvals. It is not a Windows device transport.
- The current Supabase project is active. Its public schema contains `agent_jobs`, but no device registry or pairing-code table yet.
- The canonical repository tree does not contain a `raza-desktop/` or Electron desktop app folder. A local prototype was mentioned in earlier work, but it is not available in this repository branch to safely merge yet.
- No database schema or production deployment was changed as part of this design audit.

## Proposed connection flow
1. The signed-in dashboard requests a short-lived pairing challenge from the authenticated server.
2. The server creates a cryptographically random, single-use code with a short expiry (target: 5 minutes). Only a hash of the code is stored.
3. The Windows companion displays a device name and asks the owner to enter the code shown in the dashboard.
4. The companion exchanges the code over HTTPS. The server atomically consumes the challenge and creates a device record tied to the authenticated owner.
5. The server returns a random device credential once. The companion stores it using Windows DPAPI / Credential Manager; it is never stored in browser localStorage or logged.
6. The companion makes outbound HTTPS heartbeat/poll requests. No inbound port, public tunnel, or firewall opening is required.
7. The dashboard shows paired device name, online/offline state, last-seen time, and a revoke control.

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

## Planned API surface (not implemented yet)
- `POST /api/router?handler=device-control&action=pair-request` — authenticated dashboard creates a pairing challenge.
- `POST /api/router?handler=device-control&action=pair-exchange` — companion consumes a one-time code and receives a device credential.
- `POST /api/router?handler=device-control&action=heartbeat` — device authenticates and reports health/capabilities.
- `POST /api/router?handler=device-control&action=poll` — device fetches only approved, allowlisted commands.
- `POST /api/router?handler=device-control&action=result` — device reports bounded result metadata.
- `POST /api/router?handler=device-control&action=revoke` — authenticated owner revokes a paired device.

## Data model to review before migration
- `agent_devices`: device id, owner user id, display name, credential hash, status, granted capabilities, created/last-seen/revoked timestamps, agent version.
- `agent_pairing_codes`: challenge hash, owner user id, expiry, consumed timestamp, attempt counter, created timestamp.
- A separate command/receipt queue may be needed later. Do not overload `agent_jobs` until the relationship between business jobs and local device operations is designed and tested.

All exposed tables must have explicit grants and RLS. Prefer service-side access through the existing authenticated router and server-only secret key; never expose privileged keys. Supabase's current Data API behavior requires explicit grants for newly created tables in projects with automatic exposure disabled.

## Next implementation sequence
1. Confirm whether the user's local Electron prototype can be safely synced into this repository (do not overwrite local work).
2. Review the existing migration files and RLS conventions.
3. Prepare and review the device schema migration and server handler on the isolated app branch.
4. Test pairing, replay rejection, expiry, cross-user isolation, credential rotation, revocation, rate limits, and device offline behavior.
5. Build a lightweight Windows installer with read-only mode as the initial default.
6. Add the dashboard pairing/status panel, then test on a Preview deployment.
7. Only consider Production after owner review and successful tests.
