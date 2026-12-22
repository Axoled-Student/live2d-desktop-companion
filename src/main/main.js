const { app, BrowserWindow, ipcMain, screen, Tray, Menu, dialog, nativeImage } = require('electron');
const path = require('path');
const fs = require('fs');
const http = require('http');
const { ConfigStore } = require('./configStore');
const { ModelManager } = require('./modelManager');
const { sendChatCompletion } = require('./aiClient');

const MIME_TYPES = {
  '.json': 'application/json; charset=utf-8',
  '.moc': 'application/octet-stream',
  '.moc3': 'application/octet-stream',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.mtn': 'text/plain; charset=utf-8',
  '.motion3.json': 'application/json; charset=utf-8',
  '.physics3.json': 'application/json; charset=utf-8',
  '.exp3.json': 'application/json; charset=utf-8',
  '.pose3.json': 'application/json; charset=utf-8',
  '.cdi3.json': 'application/json; charset=utf-8',
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg'
};

let petWindow = null;
let studioWindow = null;
let tray = null;
let configStore = null;
let modelManager = null;
let httpServer = null;
let serverPort = 23333;
let serverBaseUrl = 'http://127.0.0.1:23333';
let cursorTimer = null;
let latestModelMeta = null;

function getBundledModelsDir() {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, 'models');
  }
  return path.join(__dirname, '..', '..', 'assets', 'models');
}

function getTrayIconPath() {
  return path.join(__dirname, '..', '..', 'assets', 'icons', 'tray.png');
}

function safeResolveUnder(baseDir, relUrlPath) {
  const decoded = relUrlPath
    .split('/')
    .filter(Boolean)
    .map((seg) => decodeURIComponent(seg));
  const target = path.resolve(baseDir, ...decoded);
  const resolvedBase = path.resolve(baseDir);
  if (!target.startsWith(resolvedBase + path.sep) && target !== resolvedBase) {
    return null;
  }
  return target;
}

function startLocalServer(bundledDir, userModelsDir, preferredPort) {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

      if (req.method === 'OPTIONS') {
        res.writeHead(204);
        res.end();
        return;
      }

      const urlObj = new URL(req.url, 'http://127.0.0.1');
      const pathname = urlObj.pathname;

      // Static Live2D model files
      if (req.method === 'GET' && (pathname.startsWith('/models/bundled/') || pathname.startsWith('/models/user/'))) {
        const isBundled = pathname.startsWith('/models/bundled/');
        const baseDir = isBundled ? bundledDir : userModelsDir;
        const rel = pathname.slice(isBundled ? '/models/bundled/'.length : '/models/user/'.length);
        const filePath = safeResolveUnder(baseDir, rel);
        if (!filePath || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
          res.writeHead(404);
          res.end('Not Found');
          return;
        }
        const ext = path.extname(filePath).toLowerCase();
        res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
        fs.createReadStream(filePath).pipe(res);
        return;
      }

      // Local Control HTTP API
      if (pathname === '/api/state' && req.method === 'GET') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            ok: true,
            config: configStore.getAll(),
            models: modelManager.listModels(serverBaseUrl),
            activeMeta: latestModelMeta
          })
        );
        return;
      }

      if (pathname.startsWith('/api/') && req.method === 'POST') {
        let body = '';
        req.on('data', (chunk) => {
          body += chunk;
          if (body.length > 1024 * 1024) req.destroy();
        });
        req.on('end', () => {
          try {
            const payload = body ? JSON.parse(body) : {};
            if (pathname === '/api/action') {
              sendToPet('pet:command', { type: 'action', action: payload.action || 'bounce', duration: payload.duration });
            } else if (pathname === '/api/say') {
              sendToPet('pet:command', { type: 'say', text: String(payload.text || ''), speak: Boolean(payload.speak) });
            } else if (pathname === '/api/expression') {
              sendToPet('pet:command', { type: 'expression', name: payload.name || 'random' });
            } else if (pathname === '/api/motion') {
              sendToPet('pet:command', { type: 'motion', group: payload.group || 'TapBody', index: payload.index });
            } else if (pathname === '/api/params') {
              sendToPet('pet:command', { type: 'set-params', params: payload.params || {} });
            } else if (pathname === '/api/model') {
              if (payload.modelId) {
                const updated = configStore.update({ activeModelId: payload.modelId });
                broadcastConfig(updated);
              }
            } else {
              res.writeHead(404, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ ok: false, error: 'Unknown endpoint' }));
              return;
            }
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ ok: true }));
          } catch (err) {
            res.writeHead(400, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ ok: false, error: err.message }));
          }
        });
        return;
      }

      res.writeHead(404);
      res.end('Not Found');
    });

    server.on('error', (err) => {
      if (err.code === 'EADDRINUSE' && preferredPort !== 0) {
        server.listen(0, '127.0.0.1');
      } else {
        reject(err);
      }
    });

    server.listen(preferredPort, '127.0.0.1', () => {
      const addr = server.address();
      serverPort = addr.port;
      serverBaseUrl = `http://127.0.0.1:${serverPort}`;
      resolve(server);
    });
  });
}

function sendToPet(channel, payload) {
  if (petWindow && !petWindow.isDestroyed()) {
    petWindow.webContents.send(channel, payload);
  }
}

function sendToStudio(channel, payload) {
  if (studioWindow && !studioWindow.isDestroyed()) {
    studioWindow.webContents.send(channel, payload);
  }
}

function broadcastConfig(cfg) {
  applyWindowMode(cfg);
  sendToPet('config:updated', cfg);
  sendToStudio('config:updated', cfg);
  refreshTrayMenu();
}

function broadcastModels() {
  const list = modelManager.listModels(serverBaseUrl);
  sendToPet('models:updated', list);
  sendToStudio('models:updated', list);
}

function applyWindowMode(cfg) {
  if (!petWindow || petWindow.isDestroyed()) return;
  if (cfg.windowMode === 'always-on-top') {
    petWindow.setAlwaysOnTop(true, 'screen-saver');
  } else if (cfg.windowMode === 'pin-to-desktop') {
    petWindow.setAlwaysOnTop(false);
  } else {
    petWindow.setAlwaysOnTop(false);
  }

  if (cfg.clickThrough) {
    petWindow.setIgnoreMouseEvents(true, { forward: true });
  }
}

function createPetWindow() {
  const cfg = configStore.getAll();
  const display = screen.getPrimaryDisplay();
  const workArea = display.workArea;
  const width = cfg.bounds?.width || 420;
  const height = cfg.bounds?.height || 540;
  const x = typeof cfg.bounds?.x === 'number' ? cfg.bounds.x : workArea.x + workArea.width - width - 32;
  const y = typeof cfg.bounds?.y === 'number' ? cfg.bounds.y : workArea.y + workArea.height - height - 16;

  petWindow = new BrowserWindow({
    width,
    height,
    x,
    y,
    transparent: true,
    frame: false,
    hasShadow: false,
    resizable: true,
    skipTaskbar: false,
    alwaysOnTop: cfg.windowMode === 'always-on-top',
    backgroundColor: '#00000000',
    icon: getTrayIconPath(),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false
    }
  });

  if (cfg.windowMode === 'always-on-top') {
    petWindow.setAlwaysOnTop(true, 'screen-saver');
  }

  petWindow.loadFile(path.join(__dirname, '..', 'renderer', 'pet.html'));

  let saveBoundsTimeout = null;
  const scheduleBoundsSave = () => {
    if (!petWindow || petWindow.isDestroyed()) return;
    clearTimeout(saveBoundsTimeout);
    saveBoundsTimeout = setTimeout(() => {
      if (!petWindow || petWindow.isDestroyed()) return;
      const b = petWindow.getBounds();
      configStore.update({ bounds: { x: b.x, y: b.y, width: b.width, height: b.height } });
    }, 350);
  };

  petWindow.on('moved', scheduleBoundsSave);
  petWindow.on('resized', scheduleBoundsSave);
  petWindow.on('closed', () => {
    petWindow = null;
  });

  startCursorPolling();
}

function createStudioWindow(initialTab = 'models') {
  if (studioWindow && !studioWindow.isDestroyed()) {
    studioWindow.show();
    studioWindow.focus();
    studioWindow.webContents.send('studio:select-tab', initialTab);
    return;
  }

  studioWindow = new BrowserWindow({
    width: 920,
    height: 680,
    minWidth: 740,
    minHeight: 540,
    title: 'Live2D 桌面夥伴 — 控制中心',
    backgroundColor: '#12131c',
    icon: getTrayIconPath(),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  studioWindow.loadFile(path.join(__dirname, '..', 'renderer', 'studio.html'), {
    query: { tab: initialTab }
  });

  studioWindow.on('closed', () => {
    studioWindow = null;
  });
}

function startCursorPolling() {
  if (cursorTimer) clearInterval(cursorTimer);
  cursorTimer = setInterval(() => {
    if (!petWindow || petWindow.isDestroyed()) return;
    const cfg = configStore.getAll();
    if (!cfg.eyeTracking) return;
    try {
      const point = screen.getCursorScreenPoint();
      const bounds = petWindow.getBounds();
      petWindow.webContents.send('cursor:point', {
        screenX: point.x,
        screenY: point.y,
        winX: bounds.x,
        winY: bounds.y,
        winW: bounds.width,
        winH: bounds.height
      });
    } catch {
      // ignore
    }
  }, 33);
}

function refreshTrayMenu() {
  if (!tray) return;
  const cfg = configStore.getAll();
  const contextMenu = Menu.buildFromTemplate([
    {
      label: '開啟控制中心 (模型 / 穿搭 / AI)',
      click: () => createStudioWindow('models')
    },
    {
      label: '跟 AI 聊天',
      click: () => {
        if (petWindow && !petWindow.isDestroyed()) {
          petWindow.show();
          sendToPet('pet:command', { type: 'toggle-chat', open: true });
        }
      }
    },
    { type: 'separator' },
    {
      label: '置頂在最上層視窗',
      type: 'radio',
      checked: cfg.windowMode === 'always-on-top',
      click: () => broadcastConfig(configStore.update({ windowMode: 'always-on-top' }))
    },
    {
      label: '固定在桌面上 (不置頂 + 鎖定位置)',
      type: 'radio',
      checked: cfg.windowMode === 'pin-to-desktop',
      click: () => broadcastConfig(configStore.update({ windowMode: 'pin-to-desktop', locked: true }))
    },
    {
      label: '自由浮動模式',
      type: 'radio',
      checked: cfg.windowMode === 'floating',
      click: () => broadcastConfig(configStore.update({ windowMode: 'floating', locked: false }))
    },
    { type: 'separator' },
    {
      label: '鎖定位置 (不可拖曳)',
      type: 'checkbox',
      checked: Boolean(cfg.locked),
      click: (item) => broadcastConfig(configStore.update({ locked: item.checked }))
    },
    {
      label: '滑鼠穿透模式 (Ghost Mode)',
      type: 'checkbox',
      checked: Boolean(cfg.clickThrough),
      click: (item) => {
        const updated = configStore.update({ clickThrough: item.checked });
        if (!item.checked && petWindow && !petWindow.isDestroyed()) {
          petWindow.setIgnoreMouseEvents(false);
        }
        broadcastConfig(updated);
      }
    },
    {
      label: '恢復正常姿勢 (停止奇葩動作)',
      click: () => sendToPet('pet:command', { type: 'action', action: 'reset' })
    },
    { type: 'separator' },
    {
      label: '顯示 / 重置視窗到螢幕右下角',
      click: () => {
        if (!petWindow || petWindow.isDestroyed()) {
          createPetWindow();
        } else {
          const wa = screen.getPrimaryDisplay().workArea;
          const b = petWindow.getBounds();
          petWindow.setPosition(wa.x + wa.width - b.width - 32, wa.y + wa.height - b.height - 16);
          petWindow.show();
        }
      }
    },
    {
      label: '結束程式',
      click: () => app.quit()
    }
  ]);
  tray.setContextMenu(contextMenu);
}

function createTray() {
  const icon = nativeImage.createFromPath(getTrayIconPath());
  tray = new Tray(icon.isEmpty() ? nativeImage.createEmpty() : icon);
  tray.setToolTip('Live2D Desktop Companion');
  tray.on('double-click', () => createStudioWindow('models'));
  refreshTrayMenu();
}

function setupIPC() {
  ipcMain.handle('config:get', () => configStore.getAll());
  ipcMain.handle('config:update', (_e, patch) => {
    const updated = configStore.update(patch);
    broadcastConfig(updated);
    return updated;
  });

  ipcMain.handle('models:list', () => modelManager.listModels(serverBaseUrl));

  ipcMain.handle('models:import-dialog', async (_e, kind) => {
    const owner = studioWindow && !studioWindow.isDestroyed() ? studioWindow : petWindow;
    let options;
    if (kind === 'folder') {
      options = { title: '選擇 Live2D 模型資料夾', properties: ['openDirectory'] };
    } else if (kind === 'file') {
      options = {
        title: '選擇 .model3.json 或 .model.json 檔案',
        properties: ['openFile'],
        filters: [{ name: 'Live2D Model JSON', extensions: ['json'] }]
      };
    } else {
      options = {
        title: '選擇 Live2D 模型 ZIP 壓縮檔',
        properties: ['openFile'],
        filters: [{ name: 'ZIP Archive', extensions: ['zip'] }]
      };
    }

    const result = await dialog.showOpenDialog(owner, options);
    if (result.canceled || !result.filePaths.length) {
      return { canceled: true };
    }
    const imported = modelManager.importFromPath(result.filePaths[0], serverBaseUrl);
    const updated = configStore.update({ activeModelId: imported.id });
    broadcastModels();
    broadcastConfig(updated);
    return { canceled: false, model: imported };
  });

  ipcMain.handle('models:import-path', (_e, filePath) => {
    const imported = modelManager.importFromPath(filePath, serverBaseUrl);
    const updated = configStore.update({ activeModelId: imported.id });
    broadcastModels();
    broadcastConfig(updated);
    return imported;
  });

  ipcMain.handle('models:import-url', async (_e, { url, name }) => {
    const imported = await modelManager.importFromUrl(url, name, serverBaseUrl);
    const updated = configStore.update({ activeModelId: imported.id });
    broadcastModels();
    broadcastConfig(updated);
    return imported;
  });

  ipcMain.handle('models:delete', (_e, modelId) => {
    modelManager.deleteModel(modelId);
    const cfg = configStore.getAll();
    if (cfg.activeModelId === modelId) {
      const remaining = modelManager.listModels(serverBaseUrl);
      const nextId = remaining[0]?.id || 'bundled:Hiyori';
      broadcastConfig(configStore.update({ activeModelId: nextId }));
    }
    broadcastModels();
    return true;
  });

  ipcMain.on('window:set-ignore-mouse', (_e, ignore) => {
    if (!petWindow || petWindow.isDestroyed()) return;
    const cfg = configStore.getAll();
    if (cfg.clickThrough) {
      petWindow.setIgnoreMouseEvents(true, { forward: true });
      return;
    }
    petWindow.setIgnoreMouseEvents(Boolean(ignore), { forward: true });
  });

  ipcMain.on('window:set-position', (_e, { x, y }) => {
    if (!petWindow || petWindow.isDestroyed()) return;
    petWindow.setPosition(Math.round(x), Math.round(y));
  });

  ipcMain.handle('window:get-bounds', () => {
    if (!petWindow || petWindow.isDestroyed()) return null;
    return petWindow.getBounds();
  });

  ipcMain.handle('window:get-work-area', () => {
    if (petWindow && !petWindow.isDestroyed()) {
      const b = petWindow.getBounds();
      return screen.getDisplayMatching(b).workArea;
    }
    return screen.getPrimaryDisplay().workArea;
  });

  ipcMain.handle('window:resize', (_e, { width, height }) => {
    if (!petWindow || petWindow.isDestroyed()) return;
    petWindow.setSize(Math.max(220, Math.round(width)), Math.max(260, Math.round(height)));
  });

  ipcMain.on('studio:open', (_e, tab) => createStudioWindow(tab));
  ipcMain.on('studio:close', () => {
    if (studioWindow && !studioWindow.isDestroyed()) studioWindow.close();
  });
  ipcMain.on('app:quit', () => app.quit());

  ipcMain.on('pet:command', (_e, cmd) => {
    sendToPet('pet:command', cmd);
  });

  ipcMain.on('pet:model-meta', (_e, meta) => {
    latestModelMeta = meta;
    sendToStudio('pet:model-meta-updated', meta);
  });

  ipcMain.handle('pet:get-model-meta', () => latestModelMeta);

  ipcMain.handle('ai:chat', async (_e, { messages }) => {
    const cfg = configStore.getAll();
    return sendChatCompletion({ aiConfig: cfg.ai, messages });
  });

  ipcMain.handle('server:info', () => ({
    port: serverPort,
    baseUrl: serverBaseUrl
  }));
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (petWindow && !petWindow.isDestroyed()) {
      petWindow.show();
      petWindow.focus();
    }
  });

  app.whenReady().then(async () => {
    const userDataDir = app.getPath('userData');
    configStore = new ConfigStore(userDataDir);
    const bundledDir = getBundledModelsDir();
    const userModelsDir = path.join(userDataDir, 'models');
    modelManager = new ModelManager({ bundledDir, userModelsDir, configStore });

    httpServer = await startLocalServer(bundledDir, userModelsDir, configStore.getAll().apiPort || 23333);
    setupIPC();
    createPetWindow();
    createTray();
  });

  app.on('window-all-closed', () => {
    // Keep alive if tray exists, unless explicitly quitting
    if (!tray) app.quit();
  });

  app.on('before-quit', () => {
    if (cursorTimer) clearInterval(cursorTimer);
    if (httpServer) httpServer.close();
  });
}
