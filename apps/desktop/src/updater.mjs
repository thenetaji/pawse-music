// Updates from GitHub Releases inside the app: download with progress, then restart into the new
// version. Not on a Mac, whose unsigned builds can't replace themselves; the page opens there instead.
import electronUpdater from "electron-updater";
import { app, ipcMain } from "electron";

const { autoUpdater } = electronUpdater;

export function startUpdater(origin) {
  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = true;
  ipcMain.handle("pawse:update-install", async (e) => {
    if (!e.senderFrame?.url.startsWith(origin)) throw new Error("not allowed");
    if (process.platform === "darwin" || !app.isPackaged) return false;
    const onProgress = (p) =>
      e.sender.send("pawse:update-progress", (p.percent ?? 0) / 100);
    autoUpdater.on("download-progress", onProgress);
    try {
      const r = await autoUpdater.checkForUpdates();
      if (!r?.isUpdateAvailable) return false;
      await autoUpdater.downloadUpdate();
      // Linux .deb and .rpm ask for the password to install; AppImage and Windows just restart.
      setImmediate(() => autoUpdater.quitAndInstall(false, true));
      return true;
    } finally {
      autoUpdater.off("download-progress", onProgress);
    }
  });
}
