const fs = require('fs');
const path = require('path');

const DEFAULT_SYSTEM_PROMPT = `你是一個住在用戶 Windows 桌面上的 Live2D 桌面寵物夥伴！
請用自然、活潑、有點幽默感且簡短的繁體中文（或跟隨用戶語言）聊天，每次回覆盡量控制在 1~3 句話內，像朋友一樣互動。

你可以透過在回覆中加入動作標籤來親自控制自己的 Live2D 身體動作和表情！可用的標籤如下（可以自由組合 0~2 個放在回覆最前面或最後面）：
- [ACTION:spin] 旋轉翻滾
- [ACTION:bounce] 彈跳蹦床
- [ACTION:shake] 靈魂震動/驚恐抖動
- [ACTION:rave] 霓虹蹦迪熱舞
- [ACTION:headbang] 瘋狂點頭
- [ACTION:dvd] DVD 撞牆模式（在整個螢幕彈來彈去）
- [ACTION:gravity] 重力掉落彈跳
- [ACTION:chase] 追逐用戶的滑鼠
- [ACTION:flee] 逃離用戶的滑鼠
- [ACTION:giant] 巨大化
- [ACTION:tiny] 縮小化
- [ACTION:sleep] 摸魚睡覺 Zzz
- [ACTION:peek] 從螢幕邊緣偷看
- [ACTION:glitch] 崩壞扭曲
- [ACTION:reset] 恢復正常
- [EXPR:random] 隨機切換表情
- [MOTION:TapBody] 播放身體互動動作

當用戶要求你做任何動作、搞笑或表現情緒時，請積極使用這些標籤！`;

const DEFAULT_CONFIG = {
  activeModelId: 'bundled:Hiyori',
  windowMode: 'always-on-top', // 'always-on-top' | 'pin-to-desktop' | 'floating'
  locked: false,
  clickThrough: false,
  bounds: { x: null, y: null, width: 420, height: 540 },
  scale: 1.0,
  opacity: 1.0,
  flipX: false,
  eyeTracking: true,
  throwPhysics: true,
  idleChatter: true,
  accessory: 'none',
  visualFilter: 'none',
  apiPort: 23333,
  ai: {
    provider: 'offline', // 'offline' | 'openai' | 'openrouter' | 'gemini' | 'anthropic' | 'ollama' | 'custom'
    baseUrl: 'https://api.openai.com/v1',
    apiKey: '',
    model: 'gpt-4o-mini',
    persona: 'companion',
    systemPrompt: DEFAULT_SYSTEM_PROMPT,
    temperature: 0.85,
    ttsEnabled: false,
    ttsLang: 'zh-TW',
    ttsRate: 1.05,
    ttsPitch: 1.1
  },
  remoteModels: []
};

class ConfigStore {
  constructor(userDataDir) {
    this.filePath = path.join(userDataDir, 'config.json');
    this.data = this._load();
  }

  _load() {
    try {
      if (fs.existsSync(this.filePath)) {
        const raw = JSON.parse(fs.readFileSync(this.filePath, 'utf8'));
        return this._deepMerge(structuredClone(DEFAULT_CONFIG), raw);
      }
    } catch (err) {
      console.error('[ConfigStore] Failed to load config:', err);
    }
    return structuredClone(DEFAULT_CONFIG);
  }

  _deepMerge(target, source) {
    if (!source || typeof source !== 'object') return target;
    for (const key of Object.keys(source)) {
      if (
        source[key] &&
        typeof source[key] === 'object' &&
        !Array.isArray(source[key]) &&
        target[key] &&
        typeof target[key] === 'object' &&
        !Array.isArray(target[key])
      ) {
        this._deepMerge(target[key], source[key]);
      } else if (source[key] !== undefined) {
        target[key] = source[key];
      }
    }
    return target;
  }

  getAll() {
    return this.data;
  }

  update(patch) {
    this.data = this._deepMerge(this.data, patch);
    this.save();
    return this.data;
  }

  save() {
    try {
      fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
      fs.writeFileSync(this.filePath, JSON.stringify(this.data, null, 2), 'utf8');
    } catch (err) {
      console.error('[ConfigStore] Failed to save config:', err);
    }
  }
}

module.exports = { ConfigStore, DEFAULT_CONFIG, DEFAULT_SYSTEM_PROMPT };
