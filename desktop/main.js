const { app, BrowserWindow, session, shell } = require('electron');
const { url } = require('./config.json');
app.whenReady().then(() => {
  const origin = new URL(url).origin;
  session.defaultSession.setPermissionRequestHandler((wc, perm, done) => done(perm === 'media' && new URL(wc.getURL()).origin === origin));
  const open = () => {
    const w = new BrowserWindow({ width: 420, height: 800, autoHideMenuBar: true, title: 'Kavi' });
    w.loadURL(url);
    w.webContents.on('did-fail-load', (e, code, text, u, main) => main && code !== -3 && w.loadURL('data:text/html,<h2>No connection. Check your internet and reopen Kavi.</h2>'));
    w.webContents.on('will-navigate', (e, to) => { if (new URL(to).origin !== origin) { e.preventDefault(); shell.openExternal(to); } });
  };
  open();
  app.on('activate', () => BrowserWindow.getAllWindows().length || open());
});
app.on('window-all-closed', () => process.platform !== 'darwin' && app.quit());
