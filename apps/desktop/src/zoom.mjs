// Interface size: big screens without system scaling (a 4K monitor at 100%) get a larger page,
// and Ctrl/Cmd with + − 0 changes it; a size set by hand is remembered.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { app, screen } from "electron";

const STEPS = [0.8, 0.9, 1, 1.1, 1.25, 1.4, 1.5, 1.75, 2];
const file = () => join(app.getPath("userData"), "zoom.json");

function saved() {
  try {
    const z = JSON.parse(readFileSync(file(), "utf8")).zoom;
    return typeof z === "number" ? z : undefined;
  } catch {
    return undefined;
  }
}

/** What the display wants: about the size a 1920-wide screen shows, scaled for a sharper, bigger one. */
export function autoZoom(win) {
  const d = screen.getDisplayMatching(win.getBounds());
  const w = d.size.width;
  if (w >= 3200) return 1.5;
  if (w >= 2400) return 1.25;
  return 1;
}

export function applyZoom(win) {
  const set = (z) => win.webContents.setZoomFactor(z);
  win.webContents.on("did-finish-load", () => set(saved() ?? autoZoom(win)));
  win.webContents.on("before-input-event", (e, input) => {
    if (input.type !== "keyDown" || !(input.control || input.meta)) return;
    const now = win.webContents.getZoomFactor();
    let next;
    if (input.key === "=" || input.key === "+")
      next = STEPS.find((s) => s > now + 0.01) ?? now;
    else if (input.key === "-")
      next = [...STEPS].reverse().find((s) => s < now - 0.01) ?? now;
    else if (input.key === "0") next = autoZoom(win);
    else return;
    e.preventDefault();
    set(next);
    try {
      writeFileSync(file(), JSON.stringify({ zoom: input.key === "0" ? null : next }));
    } catch {}
  });
}

/** A first window sized to the screen: most of it on a laptop, not a postage stamp on 4K. */
export function startSize() {
  const { width, height } = screen.getPrimaryDisplay().workAreaSize;
  return {
    width: Math.max(1280, Math.round(width * 0.8)),
    height: Math.max(820, Math.round(height * 0.85)),
  };
}
