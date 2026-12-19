# RAZA TECH AI — Windows Desktop Companion

This Electron app is the local Windows companion for the existing RAZA AI BUSINESS MANAGER. It is kept in its own `desktop/` package so the web application's root package and build remain unchanged.

## Current capabilities
- Secure account login and AI chat through the existing RAZA backend.
- Read-only file/folder name search inside a folder the owner explicitly chooses (500 results maximum, 5 levels deep).
- Local notes and reminders stored in Electron's app user-data directory.
- Windows desktop reminder notifications while the app is running.
- Manual, on-demand screen snapshot and foreground-window metadata. Screen images are not automatically uploaded.
- Dashboard device pairing foundation. Pairing credentials are encrypted using Electron `safeStorage` (Windows DPAPI-backed storage).

## Device pairing
1. Open the RAZA AI BUSINESS MANAGER Dashboard and sign in.
2. In the Windows Device panel, generate a one-time pairing code (expires after 5 minutes).
3. In this app, open **Connect Dashboard**, enter the code, and use the same RAZA AI HTTPS domain that generated it.
4. The companion stores the returned device token encrypted locally and sends a heartbeat over outbound HTTPS.
5. The owner can revoke the device from the Dashboard.

The first device capability is only `filesystem.read_metadata`. This prototype does not yet run remote file operations, shell commands, mouse/keyboard actions, or arbitrary scripts. Heartbeat currently reports status and does not execute a command queue.

## Build and run on Windows
A GitHub Actions workflow builds the Windows NSIS installer on a hosted Windows runner, so the user's low-memory laptop does not need to compile Electron.

1. Open the repository's **Actions** tab.
2. Open **Windows Companion Build** for branch `fix-desktop-pairing-diagnostics` (or the unified development branch).
3. When both jobs succeed, download the `raza-tech-ai-windows-installer` artifact.
4. Extract the artifact ZIP and run the setup file named for the version shown in `desktop/package.json`.

For developer testing, install Node.js LTS, open PowerShell in this `desktop` folder, run `npm.cmd install`, then `npm.cmd start`.

The desktop package is separate from the root web application's package. Do not place Supabase service-role keys, Gemini API keys, or other server secrets in this app.

## Safety
- No file move, rename, edit, upload, or delete operation is exposed by the file search.
- Screen capture is manual and local-only.
- Device pairing codes are single-use and short-lived.
- Device credentials are stored encrypted using Windows-backed secure storage.
- Revoke access from the Dashboard if a device is lost or no longer trusted.
- Destructive actions, software installation, Windows/security changes, publishing, and payments remain disabled pending explicit owner approval and additional safeguards.
