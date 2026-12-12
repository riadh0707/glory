/**
 * Remplaçant mobile d'« electron-updater » : les mises à jour de l'appli
 * Android passeront par un autre circuit (étape 5). Sur mobile, le module
 * de mises à jour se déclare « désactivé » (app.isPackaged = false).
 */
export const autoUpdater = {
  autoDownload: false,
  autoInstallOnAppQuit: false,
  allowPrerelease: false,
  logger: null as unknown,
  on(): void {},
  async checkForUpdates(): Promise<null> {
    return null;
  },
  quitAndInstall(): void {},
};
export default { autoUpdater };
