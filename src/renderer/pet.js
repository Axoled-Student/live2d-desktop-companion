/* Live2D Desktop Companion — Pet Window Renderer */

window.PIXI = PIXI;

const petRoot = document.getElementById('pet-root');
const canvas = document.getElementById('live2d-canvas');
const speechBubble = document.getElementById('speech-bubble');
const speechText = document.getElementById('speech-text');
const fxLayer = document.getElementById('fx-layer');
const accessoryBadge = document.getElementById('accessory-badge');
const dropOverlay = document.getElementById('drop-overlay');
const wackyMenu = document.getElementById('wacky-menu');
const quickChat = document.getElementById('quick-chat');
const chatInput = document.getElementById('chat-input');
const chatSend = document.getElementById('chat-send');
const btnChat = document.getElementById('btn-chat');
const btnWacky = document.getElementById('btn-wacky');
const btnStudio = document.getElementById('btn-studio');
const btnMode = document.getElementById('btn-mode');
const btnLock = document.getElementById('btn-lock');
const btnReset = document.getElementById('btn-reset');

const ACCESSORY_MAP = {
  none: '',
  crown: '👑',
  sunglasses: '🕶️',
  halo: '😇',
  party: '🎉',
  catEars: '🐱',
  sparkle: '✨'
};

const IDLE_LINES = [
  '今天要寫什麼酷東西？👀',
  '滑鼠借我玩一下嘛～',
  '點我兩下就能跟我聊天喔！💬',
  '試試看點 🤪 讓我做奇葩動作！',
  '把任何 Live2D 的 ZIP 拖到我身上就能換角色喔！📦',
  '摸我的頭會有愛心喔 💖'
];

let config = null;
let models = [];
let app = null;
let currentModel = null;
let currentModelId = null;
let baseScale = 1;
let baseX = 0;
let baseY = 0;

let speechTimer = null;
let isIgnoringMouse = false;
let isDragging = false;
let dragStartMouse = null;
let dragStartWin = null;
let lastDragMove = null;
let dragVelocity = { vx: 0, vy: 0 };
let pointerDownPos = null;
let patTrack = { lastX: 0, flips: 0, lastDir: 0, lastTime: 0 };

let chatHistory = [];
let lipSyncUntil = 0;
let paramOverrides = {};
let partOverrides = {};

// Active wacky action state
let activeAction = null;
let actionStartTime = 0;
let actionDuration = 0;
let windowPhysics = {
  active: false,
  mode: null, // 'throw' | 'dvd' | 'gravity' | 'chase' | 'flee' | 'peek'
  x: 0,
  y: 0,
  vx: 0,
  vy: 0,
  workArea: { x: 0, y: 0, width: 1920, height: 1080 },
  winW: 420,
  winH: 540
};
let lastGlobalCursor = { x: 960, y: 540 };
let sleepParticleTick = 0;

function initPixi() {
  app = new PIXI.Application({
    view: canvas,
    autoStart: true,
    transparent: true,
    backgroundAlpha: 0,
    antialias: true,
    resolution: window.devicePixelRatio || 1,
    autoDensity: true,
    resizeTo: window
  });

  app.ticker.add(onFrameTick);
}

function showSpeech(text, durationMs = 5200) {
  if (!text) return;
  speechText.textContent = text;
  speechBubble.classList.remove('hidden');
  clearTimeout(speechTimer);
  speechTimer = setTimeout(() => {
    speechBubble.classList.add('hidden');
  }, durationMs);
}

function spawnParticle(emoji, xPct = 50, yPct = 35) {
  const el = document.createElement('div');
  el.className = 'fx-particle';
  el.textContent = emoji;
  el.style.left = `${xPct + (Math.random() * 24 - 12)}%`;
  el.style.top = `${yPct + (Math.random() * 16 - 8)}%`;
  fxLayer.appendChild(el);
  setTimeout(() => el.remove(), 1200);
}

function applyAppearanceFromConfig() {
  if (!config) return;
  canvas.style.opacity = String(config.opacity ?? 1);
  canvas.className = '';
  if (config.visualFilter && config.visualFilter !== 'none') {
    canvas.classList.add(`filter-${config.visualFilter}`);
  }

  const acc = ACCESSORY_MAP[config.accessory || 'none'] || '';
  if (acc) {
    accessoryBadge.textContent = acc;
    accessoryBadge.classList.remove('hidden');
  } else {
    accessoryBadge.classList.add('hidden');
  }

  btnMode.textContent = config.windowMode === 'always-on-top' ? '📌' : config.windowMode === 'pin-to-desktop' ? '🖥️' : '🎈';
  btnMode.title =
    config.windowMode === 'always-on-top'
      ? '目前：置頂在最上層 (點擊切換)'
      : config.windowMode === 'pin-to-desktop'
        ? '目前：固定在桌面 (點擊切換)'
        : '目前：自由浮動 (點擊切換)';
  btnMode.classList.toggle('active', config.windowMode === 'always-on-top');

  btnLock.textContent = config.locked ? '🔒' : '🔓';
  btnLock.classList.toggle('active', Boolean(config.locked));

  fitCurrentModel();
}

function fitCurrentModel() {
  if (!currentModel) return;
  const w = window.innerWidth;
  const h = window.innerHeight;
  const rawW = currentModel.internalModel?.width || currentModel.width / (Math.abs(currentModel.scale.x) || 1) || 400;
  const rawH = currentModel.internalModel?.height || currentModel.height / (Math.abs(currentModel.scale.y) || 1) || 500;

  const targetH = h * 0.80;
  const targetW = w * 0.86;
  const fit = Math.min(targetW / rawW, targetH / rawH);
  const userScale = config?.scale || 1.0;

  let actionScaleMul = 1.0;
  if (activeAction === 'giant') actionScaleMul = 1.48;
  if (activeAction === 'tiny') actionScaleMul = 0.52;

  baseScale = fit * userScale * actionScaleMul;
  baseX = w / 2;
  baseY = h * 0.54;

  currentModel.anchor.set(0.5, 0.5);
  currentModel.position.set(baseX, baseY);
  const signX = config?.flipX ? -1 : 1;
  currentModel.scale.set(baseScale * signX, baseScale);
}

function extractModelMetadata(model, modelEntry) {
  const expressions = [];
  const motions = [];
  const parts = [];
  const parameters = [];

  try {
    const expDefs = model.internalModel?.motionManager?.expressionManager?.definitions || [];
    for (const def of expDefs) {
      const name = def.Name || def.name || def.File || def.file;
      if (name) expressions.push(name);
    }
  } catch { /* ignore */ }

  try {
    const motionDefs = model.internalModel?.motionManager?.definitions || {};
    for (const [group, list] of Object.entries(motionDefs)) {
      if (Array.isArray(list) && list.length > 0) {
        motions.push({ group, count: list.length });
      }
    }
  } catch { /* ignore */ }

  try {
    const core = model.internalModel?.coreModel;
    if (core && Array.isArray(core._partIds)) {
      for (let i = 0; i < core._partIds.length; i++) {
        const id = core._partIds[i];
        const opacity = typeof core.getPartOpacityByIndex === 'function' ? core.getPartOpacityByIndex(i) : 1;
        parts.push({ id, opacity: Number(opacity.toFixed(2)) });
      }
    }
    if (core && Array.isArray(core._parameterIds)) {
      for (let i = 0; i < core._parameterIds.length; i++) {
        const id = core._parameterIds[i];
        const min = core._parameterMinimumValues ? core._parameterMinimumValues[i] : -30;
        const max = core._parameterMaximumValues ? core._parameterMaximumValues[i] : 30;
        const def = core._parameterDefaultValues ? core._parameterDefaultValues[i] : 0;
        const val = typeof core.getParameterValueByIndex === 'function' ? core.getParameterValueByIndex(i) : def;
        parameters.push({ id, min, max, defaultValue: def, value: Number(val.toFixed(2)) });
      }
    } else {
      // Cubism 2 standard parameter fallback
      const stdParams = [
        { id: 'PARAM_ANGLE_X', min: -30, max: 30, defaultValue: 0, value: 0 },
        { id: 'PARAM_ANGLE_Y', min: -30, max: 30, defaultValue: 0, value: 0 },
        { id: 'PARAM_ANGLE_Z', min: -30, max: 30, defaultValue: 0, value: 0 },
        { id: 'PARAM_EYE_L_OPEN', min: 0, max: 1, defaultValue: 1, value: 1 },
        { id: 'PARAM_EYE_R_OPEN', min: 0, max: 1, defaultValue: 1, value: 1 },
        { id: 'PARAM_MOUTH_OPEN_Y', min: 0, max: 1, defaultValue: 0, value: 0 },
        { id: 'PARAM_BODY_ANGLE_X', min: -10, max: 10, defaultValue: 0, value: 0 },
        { id: 'PARAM_CHEEK', min: 0, max: 1, defaultValue: 0, value: 0 }
      ];
      parameters.push(...stdParams);
    }
  } catch { /* ignore */ }

  return {
    modelId: modelEntry.id,
    modelName: modelEntry.name,
    cubismVersion: modelEntry.cubismVersion,
    expressions,
    motions,
    parts,
    parameters
  };
}

function setCoreParam(id, value) {
  if (!currentModel) return;
  const core = currentModel.internalModel?.coreModel;
  if (!core) return;
  try {
    if (typeof core.setParameterValueById === 'function') {
      core.setParameterValueById(id, value);
    } else if (typeof core.setParamFloat === 'function') {
      core.setParamFloat(id, value);
    }
  } catch { /* ignore */ }
}

function setCorePartOpacity(id, value) {
  if (!currentModel) return;
  const core = currentModel.internalModel?.coreModel;
  if (!core) return;
  try {
    if (typeof core.setPartOpacityById === 'function') {
      core.setPartOpacityById(id, value);
    } else if (typeof core.setPartsOpacity === 'function') {
      core.setPartsOpacity(id, value);
    }
  } catch { /* ignore */ }
}

async function loadModelById(modelId) {
  const entry = models.find((m) => m.id === modelId) || models[0];
  if (!entry) return;
  if (currentModelId === entry.id && currentModel) return;

  try {
    showSpeech(`載入模型「${entry.name}」中…`, 2500);
    if (currentModel) {
      app.stage.removeChild(currentModel);
      currentModel.destroy({ children: true });
      currentModel = null;
    }

    paramOverrides = {};
    partOverrides = {};

    const model = await PIXI.live2d.Live2DModel.from(entry.url, {
      autoInteract: false
    });

    currentModel = model;
    currentModelId = entry.id;
    app.stage.addChild(model);
    fitCurrentModel();

    const meta = extractModelMetadata(model, entry);
    window.petAPI.reportModelMeta(meta);
    showSpeech(`嗨！我是 ${entry.name}～點我或雙擊聊天喔！✨`, 4000);
    spawnParticle('✨', 50, 35);
  } catch (err) {
    console.error('[Pet] Failed to load model:', err);
    showSpeech(`模型載入失敗：${err.message || err}`, 6000);
  }
}

// ==================== Wacky Actions Engine ====================

async function triggerAction(action, durationOverride) {
  const now = performance.now();

  if (action === 'reset' || action === 'stop') {
    activeAction = null;
    windowPhysics.active = false;
    windowPhysics.mode = null;
    paramOverrides = {};
    if (currentModel) {
      currentModel.rotation = 0;
      currentModel.skew.set(0, 0);
      fitCurrentModel();
    }
    canvas.className = config?.visualFilter && config.visualFilter !== 'none' ? `filter-${config.visualFilter}` : '';
    showSpeech('乖乖站好，恢復正常！✨', 2500);
    return;
  }

  activeAction = action;
  actionStartTime = now;
  windowPhysics.active = false;
  windowPhysics.mode = null;

  const bounds = await window.petAPI.getBounds();
  const workArea = await window.petAPI.getWorkArea();
  if (bounds && workArea) {
    windowPhysics.x = bounds.x;
    windowPhysics.y = bounds.y;
    windowPhysics.winW = bounds.width;
    windowPhysics.winH = bounds.height;
    windowPhysics.workArea = workArea;
  }

  switch (action) {
    case 'spin':
      actionDuration = durationOverride || 1800;
      spawnParticle('🌀', 50, 40);
      break;
    case 'bounce':
      actionDuration = durationOverride || 2600;
      spawnParticle('🦘', 50, 35);
      break;
    case 'shake':
      actionDuration = durationOverride || 2200;
      spawnParticle('😱', 50, 30);
      break;
    case 'rave':
      actionDuration = durationOverride || 6500;
      canvas.classList.add('filter-rainbow');
      spawnParticle('💃', 50, 25);
      spawnParticle('🎵', 35, 35);
      spawnParticle('🎶', 65, 35);
      break;
    case 'headbang':
      actionDuration = durationOverride || 3600;
      spawnParticle('🤘', 50, 30);
      break;
    case 'dvd':
      actionDuration = durationOverride || 15000;
      windowPhysics.active = true;
      windowPhysics.mode = 'dvd';
      windowPhysics.vx = (Math.random() > 0.5 ? 1 : -1) * 5.8;
      windowPhysics.vy = (Math.random() > 0.5 ? 1 : -1) * 4.6;
      spawnParticle('📺', 50, 30);
      showSpeech('DVD 撞牆模式啟動！按 ⏹️ 停止', 3500);
      break;
    case 'gravity':
      actionDuration = durationOverride || 4500;
      windowPhysics.active = true;
      windowPhysics.mode = 'gravity';
      windowPhysics.vx = (Math.random() - 0.5) * 8;
      windowPhysics.vy = -12;
      spawnParticle('🪂', 50, 30);
      break;
    case 'chase':
      actionDuration = durationOverride || 12000;
      windowPhysics.active = true;
      windowPhysics.mode = 'chase';
      spawnParticle('🏃', 50, 30);
      showSpeech('別跑！我要抓到你的滑鼠！', 3000);
      break;
    case 'flee':
      actionDuration = durationOverride || 12000;
      windowPhysics.active = true;
      windowPhysics.mode = 'flee';
      spawnParticle('💨', 50, 30);
      showSpeech('不要抓我～抓不到！', 3000);
      break;
    case 'giant':
      actionDuration = 0; // persistent until reset
      fitCurrentModel();
      spawnParticle('🦖', 50, 28);
      break;
    case 'tiny':
      actionDuration = 0;
      fitCurrentModel();
      spawnParticle('🐜', 50, 48);
      break;
    case 'sleep':
      actionDuration = 0;
      spawnParticle('💤', 55, 25);
      showSpeech('呼…Zzz…摸魚中…', 3000);
      break;
    case 'peek':
      actionDuration = 0;
      if (workArea && bounds) {
        window.petAPI.setPosition(workArea.x + workArea.width - Math.round(bounds.width * 0.52), bounds.y);
      }
      spawnParticle('👀', 35, 35);
      break;
    case 'glitch':
      actionDuration = durationOverride || 4200;
      spawnParticle('🤪', 50, 30);
      spawnParticle('⚡', 40, 40);
      break;
    default:
      activeAction = null;
      break;
  }
}

function triggerExpression(name) {
  if (!currentModel) return;
  try {
    if (!name || name === 'random') {
      currentModel.expression();
    } else {
      currentModel.expression(name);
    }
    spawnParticle('✨', 50, 32);
  } catch { /* ignore */ }
}

function triggerMotion(group, index) {
  if (!currentModel) return;
  try {
    if (typeof index === 'number') {
      currentModel.motion(group, index);
    } else {
      currentModel.motion(group);
    }
  } catch { /* ignore */ }
}

function onFrameTick() {
  const now = performance.now();

  if (currentModel) {
    const signX = config?.flipX ? -1 : 1;

    // Reset transient transforms unless action overrides them
    let dx = 0;
    let dy = 0;
    let rot = 0;
    let sx = 1;
    let sy = 1;
    let skewX = 0;

    if (activeAction) {
      const elapsed = now - actionStartTime;
      const t = elapsed / 1000;

      if (actionDuration > 0 && elapsed > actionDuration) {
        const finished = activeAction;
        activeAction = null;
        windowPhysics.active = false;
        windowPhysics.mode = null;
        if (finished === 'rave') {
          canvas.className = config?.visualFilter && config.visualFilter !== 'none' ? `filter-${config.visualFilter}` : '';
        }
        fitCurrentModel();
      } else {
        switch (activeAction) {
          case 'spin': {
            const p = Math.min(1, elapsed / actionDuration);
            rot = p * Math.PI * 4;
            dy = -Math.sin(p * Math.PI) * 35;
            break;
          }
          case 'bounce': {
            const b = Math.abs(Math.sin(t * 7.5));
            dy = -b * 58;
            sx = 1 + (1 - b) * 0.16;
            sy = 1 - (1 - b) * 0.14;
            break;
          }
          case 'shake': {
            dx = (Math.random() - 0.5) * 20;
            dy = (Math.random() - 0.5) * 14;
            rot = (Math.random() - 0.5) * 0.16;
            setCoreParam('ParamEyeLOpen', 1.4);
            setCoreParam('ParamEyeROpen', 1.4);
            setCoreParam('ParamMouthOpenY', 0.85);
            break;
          }
          case 'rave': {
            const beat = Math.sin(t * 14);
            dy = -Math.abs(beat) * 32;
            rot = Math.sin(t * 7) * 0.18;
            sx = 1 + Math.sin(t * 14) * 0.08;
            sy = 1 - Math.sin(t * 14) * 0.08;
            setCoreParam('ParamAngleZ', Math.sin(t * 7) * 25);
            setCoreParam('ParamBodyAngleX', Math.sin(t * 7) * 10);
            break;
          }
          case 'headbang': {
            const nod = Math.sin(t * 18);
            setCoreParam('ParamAngleY', nod * 30);
            setCoreParam('ParamAngleZ', Math.cos(t * 9) * 18);
            setCoreParam('PARAM_ANGLE_Y', nod * 30);
            dy = Math.abs(nod) * 10;
            break;
          }
          case 'sleep': {
            setCoreParam('ParamEyeLOpen', 0);
            setCoreParam('ParamEyeROpen', 0);
            setCoreParam('PARAM_EYE_L_OPEN', 0);
            setCoreParam('PARAM_EYE_R_OPEN', 0);
            setCoreParam('ParamAngleZ', -16 + Math.sin(t * 1.5) * 4);
            setCoreParam('ParamAngleY', -14);
            dy = Math.sin(t * 1.8) * 4;
            if (now - sleepParticleTick > 1600) {
              sleepParticleTick = now;
              spawnParticle('💤', 58, 25);
            }
            break;
          }
          case 'peek': {
            rot = -0.34;
            dx = 26;
            break;
          }
          case 'glitch': {
            dx = Math.sin(t * 37) * 14;
            dy = Math.cos(t * 29) * 12;
            sx = 1 + Math.sin(t * 23) * 0.25;
            sy = 1 + Math.cos(t * 19) * 0.22;
            skewX = Math.sin(t * 17) * 0.3;
            setCoreParam('ParamAngleX', Math.sin(t * 25) * 30);
            setCoreParam('ParamMouthOpenY', Math.abs(Math.sin(t * 20)));
            break;
          }
        }
      }
    }

    currentModel.position.set(baseX + dx, baseY + dy);
    currentModel.rotation = rot;
    currentModel.scale.set(baseScale * sx * signX, baseScale * sy);
    currentModel.skew.set(skewX, 0);

    // Lip-sync animation while speaking
    if (now < lipSyncUntil) {
      const mouth = 0.25 + Math.abs(Math.sin(now * 0.022)) * 0.72;
      setCoreParam('ParamMouthOpenY', mouth);
      setCoreParam('PARAM_MOUTH_OPEN_Y', mouth);
    }

    // Apply user puppet parameter overrides
    for (const [paramId, val] of Object.entries(paramOverrides)) {
      setCoreParam(paramId, val);
    }
    // Apply user outfit/part opacity overrides
    for (const [partId, opacity] of Object.entries(partOverrides)) {
      setCorePartOpacity(partId, opacity);
    }
  }

  // Desktop window physics (throw / dvd / gravity / chase / flee)
  if (windowPhysics.active && !isDragging) {
    const wa = windowPhysics.workArea;
    const minX = wa.x;
    const minY = wa.y;
    const maxX = wa.x + wa.width - windowPhysics.winW;
    const maxY = wa.y + wa.height - windowPhysics.winH;

    if (windowPhysics.mode === 'dvd') {
      windowPhysics.x += windowPhysics.vx;
      windowPhysics.y += windowPhysics.vy;
      let hit = false;
      if (windowPhysics.x <= minX || windowPhysics.x >= maxX) {
        windowPhysics.vx *= -1;
        windowPhysics.x = Math.max(minX, Math.min(maxX, windowPhysics.x));
        hit = true;
      }
      if (windowPhysics.y <= minY || windowPhysics.y >= maxY) {
        windowPhysics.vy *= -1;
        windowPhysics.y = Math.max(minY, Math.min(maxY, windowPhysics.y));
        hit = true;
      }
      if (hit) spawnParticle('💥', 50, 40);
      window.petAPI.setPosition(windowPhysics.x, windowPhysics.y);
    } else if (windowPhysics.mode === 'gravity' || windowPhysics.mode === 'throw') {
      windowPhysics.vy += 0.85; // gravity
      windowPhysics.x += windowPhysics.vx;
      windowPhysics.y += windowPhysics.vy;
      windowPhysics.vx *= 0.985;

      if (windowPhysics.x < minX) {
        windowPhysics.x = minX;
        windowPhysics.vx = Math.abs(windowPhysics.vx) * 0.72;
      } else if (windowPhysics.x > maxX) {
        windowPhysics.x = maxX;
        windowPhysics.vx = -Math.abs(windowPhysics.vx) * 0.72;
      }
      if (windowPhysics.y < minY) {
        windowPhysics.y = minY;
        windowPhysics.vy = Math.abs(windowPhysics.vy) * 0.6;
      } else if (windowPhysics.y >= maxY) {
        windowPhysics.y = maxY;
        windowPhysics.vy = -Math.abs(windowPhysics.vy) * 0.58;
        windowPhysics.vx *= 0.88;
        if (Math.abs(windowPhysics.vy) < 2.2 && Math.abs(windowPhysics.vx) < 0.8) {
          windowPhysics.active = false;
          windowPhysics.mode = null;
        }
      }
      window.petAPI.setPosition(windowPhysics.x, windowPhysics.y);
    } else if (windowPhysics.mode === 'chase') {
      const targetX = lastGlobalCursor.x - windowPhysics.winW / 2;
      const targetY = lastGlobalCursor.y - windowPhysics.winH / 2;
      const ddx = targetX - windowPhysics.x;
      const ddy = targetY - windowPhysics.y;
      const dist = Math.hypot(ddx, ddy);
      if (dist > 40) {
        const speed = Math.min(11, dist * 0.08);
        windowPhysics.x = Math.max(minX, Math.min(maxX, windowPhysics.x + (ddx / dist) * speed));
        windowPhysics.y = Math.max(minY, Math.min(maxY, windowPhysics.y + (ddy / dist) * speed));
        window.petAPI.setPosition(windowPhysics.x, windowPhysics.y);
      }
    } else if (windowPhysics.mode === 'flee') {
      const cx = windowPhysics.x + windowPhysics.winW / 2;
      const cy = windowPhysics.y + windowPhysics.winH / 2;
      const ddx = cx - lastGlobalCursor.x;
      const ddy = cy - lastGlobalCursor.y;
      const dist = Math.hypot(ddx, ddy);
      if (dist < 280 && dist > 1) {
        const speed = ((280 - dist) / 280) * 18;
        windowPhysics.x = Math.max(minX, Math.min(maxX, windowPhysics.x + (ddx / dist) * speed));
        windowPhysics.y = Math.max(minY, Math.min(maxY, windowPhysics.y + (ddy / dist) * speed));
        window.petAPI.setPosition(windowPhysics.x, windowPhysics.y);
      }
    }
  }
}

// ==================== Smart Click-Through & Interactions ====================

function isPointOverCharacter(clientX, clientY) {
  if (!currentModel) return false;
  try {
    const b = currentModel.getBounds();
    // Shrink slightly horizontally so empty side margins stay click-through
    const padX = b.width * 0.14;
    const padY = b.height * 0.06;
    return (
      clientX >= b.x + padX &&
      clientX <= b.x + b.width - padX &&
      clientY >= b.y + padY &&
      clientY <= b.y + b.height - padY
    );
  } catch {
    return false;
  }
}

function updateClickThrough(e) {
  if (config?.clickThrough) return;
  if (isDragging) {
    if (isIgnoringMouse) {
      isIgnoringMouse = false;
      window.petAPI.setIgnoreMouse(false);
    }
    return;
  }
  const overUI = Boolean(e.target && e.target.closest && e.target.closest('.interactive-ui'));
  const overChar = isPointOverCharacter(e.clientX, e.clientY);
  const shouldCapture = overUI || overChar;

  petRoot.classList.toggle('hovered', shouldCapture);

  if (shouldCapture && isIgnoringMouse) {
    isIgnoringMouse = false;
    window.petAPI.setIgnoreMouse(false);
  } else if (!shouldCapture && !isIgnoringMouse) {
    isIgnoringMouse = true;
    window.petAPI.setIgnoreMouse(true);
  }
}

window.addEventListener('mousemove', (e) => {
  updateClickThrough(e);

  // Head-pat detection on top third of character
  if (!isDragging && currentModel && isPointOverCharacter(e.clientX, e.clientY)) {
    const b = currentModel.getBounds();
    if (e.clientY < b.y + b.height * 0.34) {
      const dx = e.clientX - patTrack.lastX;
      const now = performance.now();
      if (Math.abs(dx) > 10) {
        const dir = dx > 0 ? 1 : -1;
        if (patTrack.lastDir !== 0 && dir !== patTrack.lastDir && now - patTrack.lastTime < 450) {
          patTrack.flips++;
          if (patTrack.flips >= 3) {
            patTrack.flips = 0;
            spawnParticle('💖', 50, 22);
            spawnParticle('✨', 42, 26);
            setCoreParam('ParamCheek', 1);
            setCoreParam('PARAM_CHEEK', 1);
            showSpeech('嘿嘿～摸頭好舒服 💖', 2800);
            setTimeout(() => {
              setCoreParam('ParamCheek', 0);
              setCoreParam('PARAM_CHEEK', 0);
            }, 2500);
          }
        } else if (now - patTrack.lastTime > 600) {
          patTrack.flips = 0;
        }
        patTrack.lastDir = dir;
        patTrack.lastX = e.clientX;
        patTrack.lastTime = now;
      }
    }
  }
});

window.addEventListener('mouseleave', () => {
  if (!isDragging) {
    petRoot.classList.remove('hovered');
  }
});

canvas.addEventListener('mousedown', async (e) => {
  if (e.button !== 0) return;
  if (!isPointOverCharacter(e.clientX, e.clientY)) return;
  pointerDownPos = { x: e.screenX, y: e.screenY };

  if (config?.locked) return;
  const bounds = await window.petAPI.getBounds();
  if (!bounds) return;

  isDragging = true;
  windowPhysics.active = false;
  dragStartMouse = { x: e.screenX, y: e.screenY };
  dragStartWin = { x: bounds.x, y: bounds.y };
  lastDragMove = { x: e.screenX, y: e.screenY, t: performance.now() };
  dragVelocity = { vx: 0, vy: 0 };
});

window.addEventListener('mousemove', (e) => {
  if (!isDragging || !dragStartMouse || !dragStartWin) return;
  const nx = dragStartWin.x + (e.screenX - dragStartMouse.x);
  const ny = dragStartWin.y + (e.screenY - dragStartMouse.y);
  window.petAPI.setPosition(nx, ny);

  const now = performance.now();
  const dt = Math.max(8, now - lastDragMove.t);
  dragVelocity.vx = ((e.screenX - lastDragMove.x) / dt) * 16;
  dragVelocity.vy = ((e.screenY - lastDragMove.y) / dt) * 16;
  lastDragMove = { x: e.screenX, y: e.screenY, t: now };
});

window.addEventListener('mouseup', async (e) => {
  if (isDragging) {
    isDragging = false;
    const speed = Math.hypot(dragVelocity.vx, dragVelocity.vy);
    if (config?.throwPhysics && speed > 14) {
      const bounds = await window.petAPI.getBounds();
      const workArea = await window.petAPI.getWorkArea();
      if (bounds && workArea) {
        windowPhysics = {
          active: true,
          mode: 'throw',
          x: bounds.x,
          y: bounds.y,
          vx: Math.max(-35, Math.min(35, dragVelocity.vx)),
          vy: Math.max(-35, Math.min(35, dragVelocity.vy)),
          workArea,
          winW: bounds.width,
          winH: bounds.height
        };
        spawnParticle('💫', 50, 35);
        showSpeech('哇啊被甩出去了！！', 2200);
      }
    }
  }

  // Click / Tap detection
  if (pointerDownPos) {
    const moved = Math.hypot(e.screenX - pointerDownPos.x, e.screenY - pointerDownPos.y);
    pointerDownPos = null;
    if (moved < 6 && currentModel && isPointOverCharacter(e.clientX, e.clientY)) {
      onCharacterTap(e.clientX, e.clientY);
    }
  }
});

canvas.addEventListener('dblclick', (e) => {
  if (!isPointOverCharacter(e.clientX, e.clientY)) return;
  toggleQuickChat(true);
});

canvas.addEventListener('wheel', (e) => {
  if (!isPointOverCharacter(e.clientX, e.clientY)) return;
  e.preventDefault();
  const delta = e.deltaY < 0 ? 0.06 : -0.06;
  const nextScale = Math.max(0.4, Math.min(2.2, Number(((config?.scale || 1) + delta).toFixed(2))));
  window.petAPI.updateConfig({ scale: nextScale });
}, { passive: false });

function onCharacterTap(clientX, clientY) {
  if (!currentModel) return;
  const b = currentModel.getBounds();
  const relY = (clientY - b.y) / Math.max(1, b.height);
  if (relY < 0.35) {
    triggerMotion('TapHead');
    triggerMotion('Flick');
    spawnParticle('💕', 50, 25);
    showSpeech('嘿嘿～點我頭幹嘛？', 2400);
  } else {
    triggerMotion('TapBody');
    triggerMotion('Tap');
    spawnParticle('⚡', 50, 45);
    const lines = ['幹嘛戳我啦！😆', '癢癢的耶！', '想玩什麼？點 🤪 看奇葩動作！', '我在喔～有什麼事？'];
    showSpeech(lines[Math.floor(Math.random() * lines.length)], 2600);
  }
}

// ==================== Drag & Drop Model Import ====================

let dragCounter = 0;
window.addEventListener('dragenter', (e) => {
  e.preventDefault();
  dragCounter++;
  dropOverlay.classList.remove('hidden');
  window.petAPI.setIgnoreMouse(false);
});

window.addEventListener('dragover', (e) => {
  e.preventDefault();
});

window.addEventListener('dragleave', (e) => {
  e.preventDefault();
  dragCounter = Math.max(0, dragCounter - 1);
  if (dragCounter === 0) {
    dropOverlay.classList.add('hidden');
  }
});

window.addEventListener('drop', async (e) => {
  e.preventDefault();
  dragCounter = 0;
  dropOverlay.classList.add('hidden');
  const file = e.dataTransfer?.files?.[0];
  if (!file) return;
  const filePath = window.petAPI.getPathForFile(file);
  if (!filePath) return;
  try {
    showSpeech('正在匯入你的 Live2D 模型…📦', 3000);
    const imported = await window.petAPI.importModelPath(filePath);
    spawnParticle('🎉', 50, 30);
    showSpeech(`匯入成功！歡迎「${imported.name}」✨`, 4500);
  } catch (err) {
    showSpeech(`匯入失敗：${err.message || err}`, 5000);
  }
});

// ==================== AI Chat + Action Tag Parser + TTS ====================

function parseAndExecuteReply(rawText) {
  let clean = String(rawText || '');
  const actions = [];
  const exprs = [];
  const motions = [];

  clean = clean.replace(/\[ACTION:([a-zA-Z0-9_-]+)\]/gi, (_, act) => {
    actions.push(act.toLowerCase());
    return '';
  });
  clean = clean.replace(/\[EXPR:([^\]]+)\]/gi, (_, expr) => {
    exprs.push(expr.trim());
    return '';
  });
  clean = clean.replace(/\[MOTION:([^\]]+)\]/gi, (_, mot) => {
    motions.push(mot.trim());
    return '';
  });

  clean = clean.trim();

  for (const act of actions) triggerAction(act);
  for (const ex of exprs) triggerExpression(ex);
  for (const mo of motions) triggerMotion(mo);

  if (clean) {
    const speakDuration = Math.min(8000, Math.max(1800, clean.length * 110));
    lipSyncUntil = performance.now() + speakDuration;
    showSpeech(clean, Math.max(4800, speakDuration + 1500));

    if (config?.ai?.ttsEnabled && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(clean);
        utter.lang = config.ai.ttsLang || 'zh-TW';
        utter.rate = config.ai.ttsRate || 1.05;
        utter.pitch = config.ai.ttsPitch || 1.1;
        utter.onend = () => { lipSyncUntil = 0; };
        window.speechSynthesis.speak(utter);
      } catch { /* ignore */ }
    }
  }
  return clean;
}

async function sendQuickChatMessage() {
  const text = chatInput.value.trim();
  if (!text) return;
  chatInput.value = '';
  chatSend.disabled = true;
  showSpeech('思考中…💭', 15000);

  chatHistory.push({ role: 'user', content: text });
  if (chatHistory.length > 20) chatHistory = chatHistory.slice(-20);

  try {
    const res = await window.petAPI.chatSend(chatHistory);
    const cleaned = parseAndExecuteReply(res.text);
    chatHistory.push({ role: 'assistant', content: cleaned || res.text });
  } catch (err) {
    showSpeech(`AI 回覆失敗：${err.message || err}`, 6000);
  } finally {
    chatSend.disabled = false;
    chatInput.focus();
  }
}

function toggleQuickChat(forceOpen) {
  const next = typeof forceOpen === 'boolean' ? forceOpen : quickChat.classList.contains('hidden');
  quickChat.classList.toggle('hidden', !next);
  petRoot.classList.toggle('chat-open', next);
  btnChat.classList.toggle('active', next);
  if (next) {
    wackyMenu.classList.add('hidden');
    setTimeout(() => chatInput.focus(), 50);
  }
}

// ==================== Quick Dock Controls ====================

btnChat.addEventListener('click', () => toggleQuickChat());
btnWacky.addEventListener('click', () => {
  wackyMenu.classList.toggle('hidden');
  btnWacky.classList.toggle('active', !wackyMenu.classList.contains('hidden'));
});
btnStudio.addEventListener('click', () => window.petAPI.openStudio('models'));
btnMode.addEventListener('click', () => {
  const order = ['always-on-top', 'pin-to-desktop', 'floating'];
  const cur = order.indexOf(config?.windowMode || 'always-on-top');
  const nextMode = order[(cur + 1) % order.length];
  const patch = { windowMode: nextMode };
  if (nextMode === 'pin-to-desktop') patch.locked = true;
  if (nextMode === 'floating') patch.locked = false;
  window.petAPI.updateConfig(patch);
  const label = nextMode === 'always-on-top' ? '置頂在最上層 📌' : nextMode === 'pin-to-desktop' ? '固定在桌面上 🖥️' : '自由浮動模式 🪽';
  showSpeech(`已切換：${label}`, 2600);
});
btnLock.addEventListener('click', () => {
  const next = !config?.locked;
  window.petAPI.updateConfig({ locked: next });
  showSpeech(next ? '已鎖定位置 🔒' : '已解鎖，可以自由拖曳我 🔓', 2200);
});
btnReset.addEventListener('click', () => triggerAction('reset'));

wackyMenu.addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-action]');
  if (!btn) return;
  triggerAction(btn.dataset.action);
  wackyMenu.classList.add('hidden');
  btnWacky.classList.remove('active');
});

chatSend.addEventListener('click', sendQuickChatMessage);
chatInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.isComposing) {
    sendQuickChatMessage();
  } else if (e.key === 'Escape') {
    toggleQuickChat(false);
  }
});

// ==================== IPC Listeners & Init ====================

window.addEventListener('resize', fitCurrentModel);

window.petAPI.onConfigUpdated((nextCfg) => {
  const prevModelId = config?.activeModelId;
  config = nextCfg;
  applyAppearanceFromConfig();
  if (nextCfg.activeModelId && nextCfg.activeModelId !== prevModelId) {
    loadModelById(nextCfg.activeModelId);
  }
});

window.petAPI.onModelsUpdated((nextModels) => {
  models = nextModels;
  if (config?.activeModelId && config.activeModelId !== currentModelId) {
    loadModelById(config.activeModelId);
  }
});

window.petAPI.onCursorPoint((pt) => {
  lastGlobalCursor = { x: pt.screenX, y: pt.screenY };
  if (!currentModel || activeAction === 'sleep') return;
  try {
    const localX = pt.screenX - pt.winX;
    const localY = pt.screenY - pt.winY;
    currentModel.focus(localX, localY);
  } catch { /* ignore */ }
});

window.petAPI.onCommand((cmd) => {
  if (!cmd || !cmd.type) return;
  switch (cmd.type) {
    case 'action':
      triggerAction(cmd.action, cmd.duration);
      break;
    case 'expression':
      triggerExpression(cmd.name);
      break;
    case 'motion':
      triggerMotion(cmd.group, cmd.index);
      break;
    case 'say':
      parseAndExecuteReply(cmd.text);
      break;
    case 'set-param':
      paramOverrides[cmd.id] = Number(cmd.value);
      setCoreParam(cmd.id, Number(cmd.value));
      break;
    case 'set-params':
      for (const [k, v] of Object.entries(cmd.params || {})) {
        paramOverrides[k] = Number(v);
        setCoreParam(k, Number(v));
      }
      break;
    case 'reset-params':
      paramOverrides = {};
      break;
    case 'set-part-opacity':
      partOverrides[cmd.id] = Number(cmd.opacity);
      setCorePartOpacity(cmd.id, Number(cmd.opacity));
      break;
    case 'reset-parts':
      for (const id of Object.keys(partOverrides)) {
        setCorePartOpacity(id, 1);
      }
      partOverrides = {};
      break;
    case 'toggle-chat':
      toggleQuickChat(cmd.open);
      break;
  }
});

// Periodic friendly idle chatter
setInterval(() => {
  if (!config?.idleChatter || activeAction === 'sleep') return;
  if (!speechBubble.classList.contains('hidden')) return;
  if (Math.random() < 0.35) {
    const line = IDLE_LINES[Math.floor(Math.random() * IDLE_LINES.length)];
    showSpeech(line, 4200);
  }
}, 45000);

async function bootstrap() {
  initPixi();
  config = await window.petAPI.getConfig();
  models = await window.petAPI.listModels();
  applyAppearanceFromConfig();
  await loadModelById(config.activeModelId || models[0]?.id);
}

bootstrap();
