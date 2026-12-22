const { contextBridge, ipcRenderer, webUtils } = require('electron');

function onChannel(channel, callback) {
  const handler = (_event, payload) => callback(payload);
  ipcRenderer.on(channel, handler);
  return () => ipcRenderer.removeListener(channel, handler);
}

contextBridge.exposeInMainWorld('petAPI', {
  // Config
  getConfig: () => ipcRenderer.invoke('config:get'),
  updateConfig: (patch) => ipcRenderer.invoke('config:update', patch),
  onConfigUpdated: (cb) => onChannel('config:updated', cb),

  // Models
  listModels: () => ipcRenderer.invoke('models:list'),
  importModelDialog: (kind) => ipcRenderer.invoke('models:import-dialog', kind),
  importModelPath: (filePath) => ipcRenderer.invoke('models:import-path', filePath),
  importModelUrl: (url, name) => ipcRenderer.invoke('models:import-url', { url, name }),
  deleteModel: (modelId) => ipcRenderer.invoke('models:delete', modelId),
  onModelsUpdated: (cb) => onChannel('models:updated', cb),
  getPathForFile: (file) => {
    try {
      return webUtils.getPathForFile(file);
    } catch {
      return file?.path || '';
    }
  },

  // Pet window control
  setIgnoreMouse: (ignore) => ipcRenderer.send('window:set-ignore-mouse', Boolean(ignore)),
  setPosition: (x, y) => ipcRenderer.send('window:set-position', { x: Math.round(x), y: Math.round(y) }),
  getBounds: () => ipcRenderer.invoke('window:get-bounds'),
  getWorkArea: () => ipcRenderer.invoke('window:get-work-area'),
  resizeWindow: (width, height) => ipcRenderer.invoke('window:resize', { width, height }),
  openStudio: (tab) => ipcRenderer.send('studio:open', tab || 'models'),
  closeStudio: () => ipcRenderer.send('studio:close'),
  onStudioSelectTab: (cb) => onChannel('studio:select-tab', cb),
  quitApp: () => ipcRenderer.send('app:quit'),

  // Cross-window pet commands & metadata
  sendCommand: (cmd) => ipcRenderer.send('pet:command', cmd),
  onCommand: (cb) => onChannel('pet:command', cb),
  reportModelMeta: (meta) => ipcRenderer.send('pet:model-meta', meta),
  getModelMeta: () => ipcRenderer.invoke('pet:get-model-meta'),
  onModelMeta: (cb) => onChannel('pet:model-meta-updated', cb),

  // Global cursor tracking
  onCursorPoint: (cb) => onChannel('cursor:point', cb),

  // AI Chat
  chatSend: (messages) => ipcRenderer.invoke('ai:chat', { messages }),

  // Server info
  getServerInfo: () => ipcRenderer.invoke('server:info')
});
