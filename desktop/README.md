# RAZA TECH AI Desktop Prototype

This is an isolated Electron prototype. It does not change the existing web dashboard.

## Safety scope (v0.1)
- User chooses a folder explicitly.
- Search is limited to names within that selected folder.
- Search is read-only and capped at 500 results and 5 directory levels.
- Hidden folders and common dependency/build folders are skipped.
- No move, rename, edit, upload, or delete capability is exposed.

## Notes & Reminders (v0.2)\n- Notes and reminders are stored locally in Electron's app user-data folder on this Windows PC.\n- Notes can be saved and deleted; reminders can be completed or deleted.\n- Due reminders use Windows desktop notifications while the app is running.\n- No cloud sync is enabled for notes or reminders in this version.\n\n## Run on Windows
1. Install Node.js LTS.
2. Open a terminal in the repository's `desktop` folder.
3. Run `npm install`.
4. Run `npm start`.

The desktop package is separate from the root web application's package.
