/* Live2D Desktop Companion — Studio Control Center */

const PROVIDER_DEFAULTS = {
  offline: { baseUrl: '', model: 'offline-fun' },
  openai: { baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini' },
  openrouter: { baseUrl: 'https://openrouter.ai/api/v1', model: 'openai/gpt-4o-mini' },
  gemini: { baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai', model: 'gemini-2.0-flash' },
  anthropic: { baseUrl: 'https://api.anthropic.com/v1', model: 'claude-3-5-haiku-latest' },
  ollama: { baseUrl: 'http://127.0.0.1:11434/v1', model: 'llama3.2' },
  custom: { baseUrl: 'http://127.0.0.1:1234/v1', model: 'local-model' }
};

const ACTION_TAG_GUIDE = `
你可以使用動作標籤親自控制自己的 Live2D 身體動作和表情（可放在回覆開頭或結尾）：
[ACTION:spin] 旋轉、[ACTION:bounce] 彈跳、[ACTION:shake] 震動、[ACTION:rave] 蹦迪、[ACTION:headbang] 瘋狂點頭、[ACTION:dvd] DVD撞牆、[ACTION:gravity] 重力掉落、[ACTION:chase] 追滑鼠、[ACTION:flee] 逃離滑鼠、[ACTION:giant] 巨大化、[ACTION:tiny] 縮小、[ACTION:sleep] 睡覺、[ACTION:peek] 偷看、[ACTION:glitch] 崩壞、[ACTION:reset] 恢復正常、[EXPR:random] 換表情、[MOTION:TapBody] 身體動作。`;

const PERSONA_PROMPTS = {
  companion: `你是一個住在用戶 Windows 桌面上的活潑 Live2D 桌面夥伴，說話自然簡短（1~3 句），用繁體中文跟用戶互動。${ACTION_TAG_GUIDE}`,
  tsundere: `你是一個有點傲嬌又愛吐槽的 Live2D 桌面夥伴，嘴硬心軟、說話直白帶點幽默感（1~3 句繁體中文）。${ACTION_TAG_GUIDE}`,
  catgirl: `你是一隻軟萌又愛撒嬌的 Live2D 桌面貓娘夥伴，偶爾會在句尾加上「喵～」，回覆簡短可愛（1~3 句繁體中文）。${ACTION_TAG_GUIDE}`,
  engineer: `你是用戶的資深工程師 Live2D 結對搭檔，平常待在桌面上陪他寫程式、debug、嘴砲技術債，回覆精準簡短（1~3 句繁體中文）。${ACTION_TAG_GUIDE}`
};

let config = null;
let models = [];
let modelMeta = null;
let studioChatHistory = [];

// Navigation
function selectTab(tabName) {
  document.querySelectorAll('.nav-btn').forEach((b) => b.classList.toggle('active', b.dataset.tab === tabName));
  document.querySelectorAll('.tab-panel').forEach((p) => p.classList.toggle('active', p.id === `tab-${tabName}`));
}

document.querySelectorAll('.nav-btn').forEach((btn) => {
  btn.addEventListener('click', () => selectTab(btn.dataset.tab));
});

document.getElementById('btn-stop-all').addEventListener('click', () => {
  window.petAPI.sendCommand({ type: 'action', action: 'reset' });
});

// ==================== Models Tab ====================

function renderModels() {
  const grid = document.getElementById('model-grid');
  document.getElementById('model-count').textContent = String(models.length);
  grid.innerHTML = '';

  for (const m of models) {
    const card = document.createElement('div');
    card.className = `model-card ${config?.activeModelId === m.id ? 'active' : ''}`;
    card.innerHTML = `
      <div class="model-name">${escapeHtml(m.name)}</div>
      <div class="model-meta">
        <span>${escapeHtml(m.cubismVersion)}</span>
        <span>${m.source === 'bundled' ? '內建' : m.source === 'remote' ? '網址' : '已匯入'}</span>
      </div>
      <div class="model-actions">
        <span style="font-size:11.5px; color:${config?.activeModelId === m.id ? '#a5b4fc' : '#7e87ab'}">
          ${config?.activeModelId === m.id ? '● 使用中' : '點擊切換'}
        </span>
        ${m.removable ? `<button class="btn small danger btn-del-model" data-id="${escapeHtml(m.id)}">刪除</button>` : ''}
      </div>
    `;
    card.addEventListener('click', (e) => {
      if (e.target.closest('.btn-del-model')) return;
      window.petAPI.updateConfig({ activeModelId: m.id });
    });
    const delBtn = card.querySelector('.btn-del-model');
    if (delBtn) {
      delBtn.addEventListener('click', async (e) => {
        e.stopPropagation();
        await window.petAPI.deleteModel(m.id);
      });
    }
    grid.appendChild(card);
  }
}

function setImportStatus(msg, isError = false) {
  const el = document.getElementById('import-status');
  el.textContent = msg;
  el.classList.toggle('error', isError);
}

async function handleImportDialog(kind) {
  try {
    setImportStatus('匯入中…');
    const res = await window.petAPI.importModelDialog(kind);
    if (res.canceled) {
      setImportStatus('');
      return;
    }
    setImportStatus(`匯入成功並已切換至「${res.model.name}」✨`);
  } catch (err) {
    setImportStatus(`匯入失敗：${err.message || err}`, true);
  }
}

document.getElementById('btn-import-zip').addEventListener('click', () => handleImportDialog('zip'));
document.getElementById('btn-import-folder').addEventListener('click', () => handleImportDialog('folder'));
document.getElementById('btn-import-file').addEventListener('click', () => handleImportDialog('file'));

document.getElementById('btn-import-url').addEventListener('click', async () => {
  const url = document.getElementById('import-url-input').value.trim();
  const name = document.getElementById('import-url-name').value.trim();
  if (!url) return;
  try {
    setImportStatus('正在從網址下載 / 匯入模型…');
    const m = await window.petAPI.importModelUrl(url, name);
    document.getElementById('import-url-input').value = '';
    document.getElementById('import-url-name').value = '';
    setImportStatus(`網址匯入成功：「${m.name}」✨`);
  } catch (err) {
    setImportStatus(`匯入失敗：${err.message || err}`, true);
  }
});

const dropzone = document.getElementById('studio-dropzone');
dropzone.addEventListener('dragover', (e) => {
  e.preventDefault();
  dropzone.classList.add('dragover');
});
dropzone.addEventListener('dragleave', () => dropzone.classList.remove('dragover'));
dropzone.addEventListener('drop', async (e) => {
  e.preventDefault();
  dropzone.classList.remove('dragover');
  const file = e.dataTransfer?.files?.[0];
  if (!file) return;
  const filePath = window.petAPI.getPathForFile(file);
  if (!filePath) return;
  try {
    setImportStatus('正在匯入拖曳的模型…');
    const m = await window.petAPI.importModelPath(filePath);
    setImportStatus(`匯入成功：「${m.name}」✨`);
  } catch (err) {
    setImportStatus(`匯入失敗：${err.message || err}`, true);
  }
});

// ==================== Actions Tab ====================

document.getElementById('studio-action-grid').addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-action]');
  if (!btn) return;
  window.petAPI.sendCommand({ type: 'action', action: btn.dataset.action });
});

document.getElementById('chk-eye-tracking').addEventListener('change', (e) => {
  window.petAPI.updateConfig({ eyeTracking: e.target.checked });
});
document.getElementById('chk-throw-physics').addEventListener('change', (e) => {
  window.petAPI.updateConfig({ throwPhysics: e.target.checked });
});
document.getElementById('chk-idle-chatter').addEventListener('change', (e) => {
  window.petAPI.updateConfig({ idleChatter: e.target.checked });
});

document.getElementById('btn-say-send').addEventListener('click', () => {
  const input = document.getElementById('say-input');
  const text = input.value.trim();
  if (!text) return;
  window.petAPI.sendCommand({ type: 'say', text });
  input.value = '';
});

// ==================== Outfit & Puppet Tab ====================

document.getElementById('accessory-chips').addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-acc]');
  if (!btn) return;
  window.petAPI.updateConfig({ accessory: btn.dataset.acc });
});

document.getElementById('filter-chips').addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-filter]');
  if (!btn) return;
  window.petAPI.updateConfig({ visualFilter: btn.dataset.filter });
});

function renderModelMeta() {
  const exprList = document.getElementById('expression-list');
  const motionList = document.getElementById('motion-list');
  const partsList = document.getElementById('parts-list');
  const paramsList = document.getElementById('params-list');

  if (!modelMeta) return;

  // Expressions
  exprList.innerHTML = '';
  const randBtn = document.createElement('button');
  randBtn.className = 'chip';
  randBtn.textContent = '🎲 隨機表情';
  randBtn.onclick = () => window.petAPI.sendCommand({ type: 'expression', name: 'random' });
  exprList.appendChild(randBtn);
  for (const name of modelMeta.expressions || []) {
    const b = document.createElement('button');
    b.className = 'chip';
    b.textContent = name;
    b.onclick = () => window.petAPI.sendCommand({ type: 'expression', name });
    exprList.appendChild(b);
  }

  // Motions
  motionList.innerHTML = '';
  if (!modelMeta.motions?.length) {
    motionList.innerHTML = '<span class="muted">此模型無獨立動作群組</span>';
  } else {
    for (const m of modelMeta.motions) {
      const b = document.createElement('button');
      b.className = 'chip';
      b.textContent = `${m.group} (${m.count})`;
      b.onclick = () => window.petAPI.sendCommand({ type: 'motion', group: m.group });
      motionList.appendChild(b);
    }
  }

  renderPartsList();
  renderParamsList();
}

function renderPartsList() {
  const partsList = document.getElementById('parts-list');
  const query = document.getElementById('part-search').value.trim().toLowerCase();
  const parts = (modelMeta?.parts || []).filter((p) => !query || p.id.toLowerCase().includes(query));
  partsList.innerHTML = '';

  if (parts.length === 0) {
    partsList.innerHTML = '<span class="muted">沒有符合的部件</span>';
    return;
  }

  for (const part of parts) {
    const row = document.createElement('div');
    row.className = 'slider-row';
    row.innerHTML = `
      <span title="${escapeHtml(part.id)}">${escapeHtml(part.id)}</span>
      <input type="range" min="0" max="1" step="0.05" value="${part.opacity}" />
      <div class="slider-val">${Math.round(part.opacity * 100)}%</div>
    `;
    const range = row.querySelector('input');
    const valEl = row.querySelector('.slider-val');
    range.addEventListener('input', () => {
      const v = Number(range.value);
      valEl.textContent = `${Math.round(v * 100)}%`;
      window.petAPI.sendCommand({ type: 'set-part-opacity', id: part.id, opacity: v });
    });
    partsList.appendChild(row);
  }
}

function renderParamsList() {
  const paramsList = document.getElementById('params-list');
  const query = document.getElementById('param-search').value.trim().toLowerCase();
  const params = (modelMeta?.parameters || []).filter((p) => !query || p.id.toLowerCase().includes(query));
  paramsList.innerHTML = '';

  if (params.length === 0) {
    paramsList.innerHTML = '<span class="muted">沒有符合的參數</span>';
    return;
  }

  for (const p of params) {
    const row = document.createElement('div');
    row.className = 'slider-row';
    const step = Math.abs(p.max - p.min) <= 2 ? 0.05 : 0.5;
    row.innerHTML = `
      <span title="${escapeHtml(p.id)}">${escapeHtml(p.id)}</span>
      <input type="range" min="${p.min}" max="${p.max}" step="${step}" value="${p.value}" />
      <div class="slider-val">${Number(p.value).toFixed(1)}</div>
    `;
    const range = row.querySelector('input');
    const valEl = row.querySelector('.slider-val');
    range.addEventListener('input', () => {
      const v = Number(range.value);
      valEl.textContent = v.toFixed(1);
      window.petAPI.sendCommand({ type: 'set-param', id: p.id, value: v });
    });
    paramsList.appendChild(row);
  }
}

document.getElementById('part-search').addEventListener('input', renderPartsList);
document.getElementById('param-search').addEventListener('input', renderParamsList);
document.getElementById('btn-reset-parts').addEventListener('click', () => {
  window.petAPI.sendCommand({ type: 'reset-parts' });
  renderPartsList();
});
document.getElementById('btn-reset-params').addEventListener('click', () => {
  window.petAPI.sendCommand({ type: 'reset-params' });
  renderParamsList();
});

// ==================== AI Chat & Settings Tab ====================

const aiProvider = document.getElementById('ai-provider');
const aiBaseUrl = document.getElementById('ai-base-url');
const aiModel = document.getElementById('ai-model');
const aiApiKey = document.getElementById('ai-api-key');
const aiPersona = document.getElementById('ai-persona');
const aiSystemPrompt = document.getElementById('ai-system-prompt');
const aiTtsEnabled = document.getElementById('ai-tts-enabled');

aiProvider.addEventListener('change', () => {
  const def = PROVIDER_DEFAULTS[aiProvider.value];
  if (def) {
    aiBaseUrl.value = def.baseUrl;
    aiModel.value = def.model;
  }
});

aiPersona.addEventListener('change', () => {
  if (PERSONA_PROMPTS[aiPersona.value]) {
    aiSystemPrompt.value = PERSONA_PROMPTS[aiPersona.value];
  }
});

document.getElementById('btn-save-ai').addEventListener('click', async () => {
  await window.petAPI.updateConfig({
    ai: {
      provider: aiProvider.value,
      baseUrl: aiBaseUrl.value.trim(),
      model: aiModel.value.trim(),
      apiKey: aiApiKey.value.trim(),
      persona: aiPersona.value,
      systemPrompt: aiSystemPrompt.value,
      ttsEnabled: aiTtsEnabled.checked
    }
  });
  const st = document.getElementById('ai-save-status');
  st.textContent = '已儲存設定！✨';
  setTimeout(() => { st.textContent = ''; }, 2500);
});

function appendChatLog(role, text) {
  const log = document.getElementById('studio-chat-log');
  const div = document.createElement('div');
  div.className = `chat-msg ${role}`;
  div.textContent = text;
  log.appendChild(div);
  log.scrollTop = log.scrollHeight;
}

async function sendStudioChat() {
  const input = document.getElementById('studio-chat-input');
  const btn = document.getElementById('btn-studio-chat-send');
  const text = input.value.trim();
  if (!text) return;
  input.value = '';
  btn.disabled = true;

  appendChatLog('user', text);
  studioChatHistory.push({ role: 'user', content: text });

  try {
    const res = await window.petAPI.chatSend(studioChatHistory);
    // Forward raw reply (with [ACTION:...] tags) to pet so it executes & speaks!
    window.petAPI.sendCommand({ type: 'say', text: res.text });
    const displayClean = res.text.replace(/\[(ACTION|EXPR|MOTION):[^\]]+\]/gi, '').trim() || res.text;
    appendChatLog('assistant', displayClean);
    studioChatHistory.push({ role: 'assistant', content: displayClean });
  } catch (err) {
    appendChatLog('assistant', `⚠️ 錯誤：${err.message || err}`);
  } finally {
    btn.disabled = false;
    input.focus();
  }
}

document.getElementById('btn-studio-chat-send').addEventListener('click', sendStudioChat);
document.getElementById('studio-chat-input').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.isComposing) sendStudioChat();
});

// ==================== Window & API Tab ====================

document.querySelectorAll('.mode-card[data-mode]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const mode = btn.dataset.mode;
    const patch = { windowMode: mode };
    if (mode === 'pin-to-desktop') patch.locked = true;
    if (mode === 'floating') patch.locked = false;
    window.petAPI.updateConfig(patch);
  });
});

document.getElementById('chk-locked').addEventListener('change', (e) => {
  window.petAPI.updateConfig({ locked: e.target.checked });
});
document.getElementById('chk-click-through').addEventListener('change', (e) => {
  window.petAPI.updateConfig({ clickThrough: e.target.checked });
});
document.getElementById('chk-flip-x').addEventListener('change', (e) => {
  window.petAPI.updateConfig({ flipX: e.target.checked });
});

document.getElementById('rng-scale').addEventListener('input', (e) => {
  const v = Number(e.target.value);
  document.getElementById('val-scale').textContent = `${v.toFixed(2)}x`;
  window.petAPI.updateConfig({ scale: v });
});
document.getElementById('rng-opacity').addEventListener('input', (e) => {
  const v = Number(e.target.value);
  document.getElementById('val-opacity').textContent = `${Math.round(v * 100)}%`;
  window.petAPI.updateConfig({ opacity: v });
});

document.querySelectorAll('button[data-size]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const [w, h] = btn.dataset.size.split('x').map(Number);
    window.petAPI.resizeWindow(w, h);
  });
});

// ==================== Sync State ====================

function syncUiWithConfig() {
  if (!config) return;
  document.getElementById('chk-eye-tracking').checked = Boolean(config.eyeTracking);
  document.getElementById('chk-throw-physics').checked = Boolean(config.throwPhysics);
  document.getElementById('chk-idle-chatter').checked = Boolean(config.idleChatter);
  document.getElementById('chk-locked').checked = Boolean(config.locked);
  document.getElementById('chk-click-through').checked = Boolean(config.clickThrough);
  document.getElementById('chk-flip-x').checked = Boolean(config.flipX);

  document.getElementById('rng-scale').value = String(config.scale ?? 1);
  document.getElementById('val-scale').textContent = `${Number(config.scale ?? 1).toFixed(2)}x`;
  document.getElementById('rng-opacity').value = String(config.opacity ?? 1);
  document.getElementById('val-opacity').textContent = `${Math.round((config.opacity ?? 1) * 100)}%`;

  document.querySelectorAll('#accessory-chips .chip').forEach((c) => {
    c.classList.toggle('active', c.dataset.acc === (config.accessory || 'none'));
  });
  document.querySelectorAll('#filter-chips .chip').forEach((c) => {
    c.classList.toggle('active', c.dataset.filter === (config.visualFilter || 'none'));
  });
  document.querySelectorAll('.mode-card[data-mode]').forEach((c) => {
    c.classList.toggle('active', c.dataset.mode === (config.windowMode || 'always-on-top'));
  });

  if (config.ai) {
    aiProvider.value = config.ai.provider || 'offline';
    aiBaseUrl.value = config.ai.baseUrl || '';
    aiModel.value = config.ai.model || '';
    aiApiKey.value = config.ai.apiKey || '';
    aiPersona.value = config.ai.persona || 'companion';
    aiSystemPrompt.value = config.ai.systemPrompt || '';
    aiTtsEnabled.checked = Boolean(config.ai.ttsEnabled);
  }

  renderModels();
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

window.petAPI.onConfigUpdated((nextCfg) => {
  config = nextCfg;
  syncUiWithConfig();
});

window.petAPI.onModelsUpdated((nextModels) => {
  models = nextModels;
  renderModels();
});

window.petAPI.onModelMeta((meta) => {
  modelMeta = meta;
  renderModelMeta();
});

window.petAPI.onStudioSelectTab((tab) => {
  selectTab(tab);
});

async function bootstrap() {
  const params = new URLSearchParams(window.location.search);
  const initialTab = params.get('tab');
  if (initialTab) selectTab(initialTab);

  config = await window.petAPI.getConfig();
  models = await window.petAPI.listModels();
  modelMeta = await window.petAPI.getModelMeta();
  syncUiWithConfig();
  renderModelMeta();

  const info = await window.petAPI.getServerInfo();
  document.getElementById('api-url-info').textContent = `目前本機 API 位址：${info.baseUrl}`;
  document.getElementById('api-examples').textContent = `# 觸發奇葩動作 (spin / bounce / rave / dvd / chase / flee / glitch / sleep / reset)
curl -X POST ${info.baseUrl}/api/action -H "Content-Type: application/json" -d '{"action":"rave"}'

# 讓牠說話 (同樣支援 [ACTION:...] 標籤)
curl -X POST ${info.baseUrl}/api/say -H "Content-Type: application/json" -d '{"text":"[ACTION:bounce] 外部程式來找你玩囉！"}'

# 即時操控 Live2D 參數
curl -X POST ${info.baseUrl}/api/params -H "Content-Type: application/json" -d '{"params":{"ParamAngleZ":25,"ParamMouthOpenY":0.9}}'

# 查詢目前狀態與所有模型
curl ${info.baseUrl}/api/state`;
}

bootstrap();
