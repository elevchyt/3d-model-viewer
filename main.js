// 3D Model Viewer — Electron shell around index.html.
// app://ui/...  -> files of this app
// app://fs/...  -> absolute path on disk (so glTF/FBX relative textures resolve)
const { app, BrowserWindow, protocol, net, dialog, Menu } = require('electron');
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');

protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } },
]);

const MODEL_RE = /\.(glb|gltf|fbx|obj|dae|stl|ply)$/i;

const IMG_RE = /\.(png|jpe?g|tga|bmp|gif|webp|dds|tiff?)$/i;

// A model often points at textures in a folder that no longer exists (e.g. the
// artist's C:\ drive). Look for a file with the same name near the model instead.
function findTexture(missing) {
  const want = path.basename(missing).toLowerCase();
  const dir = path.dirname(missing);
  const dirs = [dir, path.join(dir, 'textures'), path.join(dir, 'Textures'), path.join(dir, 'tex'),
    path.join(dir, '..', 'textures'), path.join(dir, '..', 'Textures'), path.join(dir, '..')];
  try {
    for (const e of fs.readdirSync(dir, { withFileTypes: true }))
      if (e.isDirectory()) dirs.push(path.join(dir, e.name));
  } catch { /* dir missing */ }
  for (const d of dirs) {
    try {
      const hit = fs.readdirSync(d).find(n => n.toLowerCase() === want);
      if (hit) return path.join(d, hit);
    } catch { /* skip */ }
  }
  return null;
}

function viewerURL(file) {
  let u = 'app://ui/index.html';
  if (file) {
    const abs = path.resolve(file);
    const fsUrl = 'app://fs' + abs.split(path.sep).map(encodeURIComponent).join('/');
    u += '?file=' + encodeURIComponent(fsUrl);
  }
  return u;
}

function createWindow(file) {
  const win = new BrowserWindow({
    width: 1280, height: 820, backgroundColor: '#1b1d22',
    title: '3D Model Viewer',
    icon: path.join(__dirname, 'icon.png'),
    webPreferences: { contextIsolation: true, nodeIntegration: false },
  });
  win.removeMenu(); // no Electron menu bar (Alt does nothing)
  // keyboard shortcuts that used to live in the menu
  win.webContents.on('before-input-event', (e, i) => {
    if (i.type !== 'keyDown') return;
    const k = i.key.toLowerCase(), ctrl = i.control || i.meta;
    if (ctrl && k === 'o') { e.preventDefault(); openDialog(win); }
    else if (ctrl && k === 'n') { e.preventDefault(); createWindow(); }
    else if (ctrl && k === 'q') { e.preventDefault(); app.quit(); }
    else if (ctrl && k === 'w') { e.preventDefault(); win.close(); }
    else if (k === 'f11') { e.preventDefault(); win.setFullScreen(!win.isFullScreen()); }
  });
  win.loadURL(viewerURL(file));
  return win;
}

async function openDialog(win) {
  const r = await dialog.showOpenDialog(win, {
    properties: ['openFile'],
    filters: [{ name: '3D models', extensions: ['glb', 'gltf', 'fbx', 'obj', 'dae', 'stl', 'ply'] }],
  });
  if (!r.canceled && r.filePaths[0]) win.loadURL(viewerURL(r.filePaths[0]));
}

function fileFromArgv(argv) {
  return argv.slice(1).reverse().find(a => MODEL_RE.test(a) && fs.existsSync(a));
}

app.whenReady().then(() => {
  protocol.handle('app', req => {
    const u = new URL(req.url);
    const p = decodeURIComponent(u.pathname);
    let file = u.host === 'ui' ? path.join(__dirname, path.normalize(p)) : p;
    if (u.host === 'fs' && !fs.existsSync(file) && IMG_RE.test(file)) file = findTexture(file) || file;
    if (!fs.existsSync(file)) return new Response('not found', { status: 404 });
    return net.fetch(pathToFileURL(file).toString());
  });

  Menu.setApplicationMenu(null);

  createWindow(fileFromArgv(process.argv));
});

app.on('window-all-closed', () => app.quit());
