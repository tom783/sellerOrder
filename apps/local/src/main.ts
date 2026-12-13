/**
 * Mac runner shell (ADR-0001 2-3): Electron is only the menu bar / update
 * shell; Playwright drives the installed Chrome. Build-only placeholder —
 * no window, no site access, no runner protocol yet.
 */
import { app } from "electron";

app.whenReady().then(() => {
  console.log(JSON.stringify({ level: "info", msg: "local shell ready", electron: process.versions.electron }));
});
