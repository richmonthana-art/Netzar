const {
  app,
  BrowserWindow,
  ipcMain,
  Tray,
  Menu,
  screen,
  nativeImage,
  safeStorage,
  clipboard
} = require('electron');

const path = require('path');
const fs = require('fs');
const QRCode = require('qrcode');

let studio = null;
let yellowWindow = null;
let tray = null;

const floating = new Map();
const roamTimers = new Map();
const storePath = () => path.join(app.getPath('userData'), 'stickers.json');

function readRaw() {
  try {
    const value = JSON.parse(fs.readFileSync(storePath(), 'utf8'));
    return Array.isArray(value) ? value : [];
  } catch {
    return [];
  }
}

function protect(value) {
  if (value == null || value === '') return value;
  if (!safeStorage.isEncryptionAvailable()) {
    throw new Error('Secure storage is unavailable on this device.');
  }
  return {
    __netzarEncrypted: true,
    value: safeStorage.encryptString(String(value)).toString('base64')
  };
}

function reveal(value) {
  if (value && value.__netzarEncrypted) {
    if (!safeStorage.isEncryptionAvailable()) return '';
    try {
      return safeStorage.decryptString(Buffer.from(value.value, 'base64'));
    } catch {
      return '';
    }
  }
  return value ?? '';
}

function readAll() {
  return readRaw().map(item => {
    const copy = { ...item, data: { ...(item.data || {}) } };
    for (const key of ['pin', 'voucherPin', 'phone', 'map']) {
      copy.data[key] = reveal(copy.data[key]);
    }
    return copy;
  });
}

function saveAll(items) {
  fs.mkdirSync(path.dirname(storePath()), { recursive: true });
  const stored = items.map(item => {
    const copy = { ...item, data: { ...(item.data || {}) } };
    for (const key of ['pin', 'voucherPin', 'phone', 'map']) {
      const value = copy.data[key];
      if (value && !value.__netzarEncrypted) copy.data[key] = protect(value);
    }
    return copy;
  });
  fs.writeFileSync(storePath(), JSON.stringify(stored, null, 2), 'utf8');
}

function clean(value) {
  return String(value ?? '').trim();
}

function makePayload(sticker) {
  const data = sticker.data || {};
  const safeData = { ...data };
  delete safeData.pin;
  delete safeData.voucherPin;
  delete safeData.phone;
  delete safeData.map;
  return JSON.stringify({
    standard: 'NSS',
    version: 2,
    id: sticker.id,
    family: sticker.family,
    type: sticker.type,
    title: sticker.title,
    details: sticker.details,
    data: safeData
  });
}

async function qrFor(sticker) {
  return QRCode.toDataURL(makePayload(sticker), {
    errorCorrectionLevel: 'M',
    margin: 1,
    width: 260,
    color: { dark: '#101d35', light: '#ffffff' }
  });
}

function getSticker(id) {
  return readAll().find(sticker => sticker.id === id);
}

function makeStudio() {
  if (studio && !studio.isDestroyed()) {
    studio.show();
    studio.focus();
    return;
  }
  studio = new BrowserWindow({
    width: 1120,
    height: 780,
    minWidth: 850,
    minHeight: 620,
    backgroundColor: '#f5f3ed',
    title: 'Netzar Sticker Studio',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });
  studio.loadFile(path.join(__dirname, 'studio.html'));
  studio.on('closed', () => { studio = null; });
}

// Yellow runs in Electron so its In Between button can call the secure preload bridge.
function makeYellow() {
  if (yellowWindow && !yellowWindow.isDestroyed()) {
    yellowWindow.show();
    yellowWindow.focus();
    return;
  }
  yellowWindow = new BrowserWindow({
    width: 1100,
    height: 850,
    minWidth: 750,
    minHeight: 600,
    backgroundColor: '#ffffff',
    title: 'NETZAR Yellow Stickers',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });
  yellowWindow.loadFile(path.join(__dirname, 'yellow(7).html'));
  yellowWindow.on('closed', () => { yellowWindow = null; });
}

async function floatSticker(id) {
  const sticker = getSticker(id);
  if (!sticker) return;
  if (floating.has(id)) {
    const existing = floating.get(id);
    if (!existing.isDestroyed()) {
      // Reassert native top-most status whenever an existing In Between window is reopened.
      existing.setAlwaysOnTop(true);
      existing.show();
      existing.focus();
      return;
    }
    floating.delete(id);
  }

  const area = screen.getPrimaryDisplay().workArea;
  const width = 360;
  const height = 230;
  const x = Math.max(area.x, area.x + area.width - width - 28 - (floating.size % 5) * 24);
  const y = Math.max(area.y, area.y + 70 + (floating.size % 6) * 35);
  const win = new BrowserWindow({
    width,
    height,
    x,
    y,
    minWidth: 280,
    minHeight: 170,
    frame: false,
    transparent: false,
    resizable: true,
    alwaysOnTop: true,
    visibleOnAllWorkspaces: true,
    fullscreenable: true,
    focusable: true,
    skipTaskbar: true,
    hasShadow: true,
    backgroundColor: sticker.color || '#fffdf4',
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });
  floating.set(id, win);
  win.loadFile(path.join(__dirname, 'floating.html'), { query: { id } });
  win.once('ready-to-show', () => {
    if (win.isDestroyed()) return;
    // Native top-most window: remains above ordinary apps while the user switches programs.
    // The workspace call is best-effort; Windows support depends on the desktop environment.
    win.setAlwaysOnTop(true);
    try {
      if (typeof win.setVisibleOnAllWorkspaces === 'function') {
        win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
      }
    } catch (error) {
      console.warn('All-workspaces visibility is not supported here:', error.message);
    }
    win.show();
  });
  win.on('closed', () => floating.delete(id));
}

function hideSticker(id) {
  const win = floating.get(id);
  if (win && !win.isDestroyed()) win.close();
  floating.delete(id);
}

function hideAll() {
  [...floating.keys()].forEach(hideSticker);
}

function createTray() {
  try {
    const image = nativeImage.createFromDataURL('data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j2ioAAAAASUVORK5CYII=');
    tray = new Tray(image);
    tray.setToolTip('Netzar Sticker Studio');
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: 'Open Yellow Stickers', click: makeYellow },
      { label: 'Float all stickers', click: () => readAll().forEach(sticker => floatSticker(sticker.id)) },
      { label: 'Hide all stickers', click: hideAll },
      { type: 'separator' },
      { label: 'Quit Netzar', click: () => app.quit() }
    ]));
  } catch (error) {
    console.warn('Tray unavailable:', error.message);
  }
}

app.whenReady().then(() => {
  makeYellow();
  createTray();
});

app.on('activate', () => {
  makeYellow();
});

app.on('window-all-closed', event => {
  event.preventDefault();
});

ipcMain.handle('stickers:list', () => readAll());

ipcMain.handle('stickers:save', (_, data) => {
  const all = readAll();
  const id = data.id || `nss-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const item = {
    id,
    family: data.family || 'green',
    type: clean(data.type) || 'note',
    title: clean(data.title) || 'Untitled ticket',
    value: '',
    data: data.data || {},
    details: clean(data.details),
    color: data.color || '#16834a',
    symbol: clean(data.symbol) || '✦',
    look: 'ticket',
    updatedAt: new Date().toISOString()
  };
  const index = all.findIndex(sticker => sticker.id === id);
  if (index >= 0) all[index] = item;
  else all.unshift(item);
  saveAll(all);
  return item;
});

ipcMain.handle('stickers:delete', (_, id) => {
  hideSticker(id);
  saveAll(readAll().filter(sticker => sticker.id !== id));
  return true;
});

ipcMain.handle('library:float', async (_, payload) => {
  if (!payload || typeof payload !== 'object') throw new Error('No library item was supplied.');
  const source = ['yellow', 'green', 'blue'].includes(payload.source) ? payload.source : 'yellow';
  const id = `library-${source}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const record = payload.record && typeof payload.record === 'object' ? payload.record : {};
  const data = {
    source,
    sourceRecordId: record.id || record.reference || '',
    originalRecord: record
  };
  const all = readAll();
  const item = {
    id,
    family: source,
    type: 'library-item',
    title: clean(payload.title) || `${source.toUpperCase()} item`,
    value: '',
    data,
    details: clean(payload.details),
    color: payload.color || (source === 'yellow' ? '#ffd500' : source === 'green' ? '#168b59' : '#1238e8'),
    symbol: clean(payload.symbol) || '✦',
    look: 'floating-library-window',
    updatedAt: new Date().toISOString()
  };
  all.unshift(item);
  saveAll(all);
  await floatSticker(id);
  return { id, opened: true };
});

ipcMain.handle('stickers:float', (_, id) => floatSticker(id));
ipcMain.handle('stickers:hide', (_, id) => { hideSticker(id); return true; });
ipcMain.handle('stickers:floatAll', () => { readAll().forEach(sticker => floatSticker(sticker.id)); return true; });
ipcMain.handle('stickers:hideAll', () => { hideAll(); return true; });
ipcMain.handle('stickers:qr', async (_, id) => { const sticker = getSticker(id); return sticker ? qrFor(sticker) : null; });
ipcMain.handle('ticket:copy', (_, value) => { clipboard.writeText(String(value || '')); return true; });
ipcMain.handle('ticket:resize', (event, height) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  if (win && !win.isDestroyed()) win.setSize(270, Math.max(160, Math.min(500, Number(height) || 170)));
});
ipcMain.handle('ticket:drag', (event, point) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  if (!win || win.isDestroyed()) return;
  const [x, y] = win.getPosition();
  win.setPosition(Math.round(x + point.dx), Math.round(y + point.dy));
});
ipcMain.handle('ticket:read', async (_, id) => {
  const sticker = getSticker(id);
  return sticker ? { ...sticker, qr: await qrFor(sticker) } : null;
});
ipcMain.handle('ticket:hide', (_, id) => { hideSticker(id); return true; });
ipcMain.handle('ticket:edit', (_, id) => {
  if (studio && !studio.isDestroyed()) {
    studio.show();
    studio.focus();
    studio.webContents.send('studio:edit', id);
    return;
  }
  makeYellow();
});
