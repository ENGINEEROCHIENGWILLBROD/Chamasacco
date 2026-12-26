const { app, BrowserWindow, protocol, net, Menu } = require('electron');
const path = require('path');
const { pathToFileURL } = require('url');

// The build replaces this with your GitHub Pages address, so the app always opens the latest published version.
const REMOTE = '__APP_URL__';
// The super admin installer is the same code under its own name.
const QUERY = /super admin/i.test(app.getName()) ? '?app=superadmin' : '';
const LOCAL = 'app://sunrise/index.html' + QUERY;

// Fallback copy bundled inside the installer (used when the web address cannot be reached).
protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } }
]);

function createWindow() {
  Menu.setApplicationMenu(null);
  const win = new BrowserWindow({
    width: 1280, height: 850, minWidth: 360, minHeight: 600,
    backgroundColor: '#102b50',
    icon: path.join(__dirname, '..', 'build', 'icon.png'),
    webPreferences: { contextIsolation: true, nodeIntegration: false }
  });
  const useRemote = REMOTE.startsWith('http');
  if (useRemote) {
    win.webContents.on('did-fail-load', (e, code, desc, url, isMain) => {
      if (isMain && code !== -3 && !url.startsWith('app://')) win.loadURL(LOCAL);
    });
  }
  win.loadURL(useRemote ? REMOTE + QUERY : LOCAL);
}

app.whenReady().then(() => {
  const root = path.join(__dirname, '..', 'www');
  protocol.handle('app', (req) => {
    const url = new URL(req.url);
    let rel = decodeURIComponent(url.pathname);
    if (rel === '/' || rel === '') rel = '/index.html';
    const file = path.normalize(path.join(root, rel));
    if (!file.startsWith(root)) return new Response('Forbidden', { status: 403 });
    return net.fetch(pathToFileURL(file).toString());
  });
  createWindow();
  app.on('activate', () => { if (!BrowserWindow.getAllWindows().length) createWindow(); });
});

app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
