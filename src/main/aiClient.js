// Universal AI Chat Client (OpenAI / OpenRouter / Gemini / Anthropic / Ollama / Custom / Offline)

const OFFLINE_COMMAND_RULES = [
  { re: /旋轉|轉圈|翻滾|spin|roll/i, reply: '[ACTION:spin] 咻咻咻～轉起來了啦！頭好暈喔 🌀' },
  { re: /跳|彈|蹦|bounce|jump/i, reply: '[ACTION:bounce] 蹦蹦跳跳！像彈簧一樣起飛～ 🦘' },
  { re: /抖|怕|震|驚|shake|panic/i, reply: '[ACTION:shake] 嗚哇哇哇發生什麼事了！我在發抖啦 😱' },
  { re: /舞|蹦迪|party|rave|disco|嗨/i, reply: '[ACTION:rave] 音樂放下去！桌面夜店開張啦 🪩✨' },
  { re: /點頭|搖滾|headbang|metal/i, reply: '[ACTION:headbang] 同意！超同意！瘋狂點頭中 🤘' },
  { re: /dvd|撞牆|彈牆|螢幕保護/i, reply: '[ACTION:dvd] 啟動 DVD 撞牆模式！賭你猜我什麼時候撞到角落 📺' },
  { re: /丟|掉|重力|gravity|drop/i, reply: '[ACTION:gravity] 救命啊重力太強了——碰！🪂' },
  { re: /追|抓|滑鼠|chase/i, reply: '[ACTION:chase] 你的滑鼠別跑！我要抓到它了 🏃💨' },
  { re: /躲|逃|不要碰|flee|run away/i, reply: '[ACTION:flee] 抓不到我抓不到我～略略略 💨' },
  { re: /變大|巨大|giant|big/i, reply: '[ACTION:giant] 巨大化！現在整個桌面都歸我管了 🦖' },
  { re: /變小|縮小|tiny|small/i, reply: '[ACTION:tiny] 縮成迷你版了…不要不小心把我當圖示刪掉喔 🐜' },
  { re: /睡|晚安|zzz|sleep|累/i, reply: '[ACTION:sleep] 呼…先摸魚睡五分鐘…Zzz 😴' },
  { re: /偷看|躲邊邊|peek/i, reply: '[ACTION:peek] 偷偷從螢幕邊邊觀察你在寫什麼程式 👀' },
  { re: /崩壞|壞掉|亂動|glitch|chaos|奇葩/i, reply: '[ACTION:glitch] 系統過載——進入奇葩崩壞模式！🤪⚡' },
  { re: /停|正常|復原|reset|stop|回來/i, reply: '[ACTION:reset] 好啦好啦乖乖站好，恢復正常！✨' },
  { re: /表情|笑|開心|生氣|哭|expr/i, reply: '[EXPR:random] 換個表情給你看！怎麼樣？' },
  { re: /你好|哈囉|嗨|hi|hello|早安|安安/i, reply: '[ACTION:bounce] 哈囉！今天想看我做什麼奇葩動作？輸入「跳舞」「DVD」「追滑鼠」或去設定連 AI 跟我聊更多喔！' }
];

const OFFLINE_FALLBACKS = [
  '[MOTION:TapBody] 嘿嘿，我在聽喔！想讓我更聰明的話，可以點「控制面板 → AI 設定」接上 OpenAI / Gemini / Claude / Ollama！',
  '[ACTION:bounce] 收到！話說你可以叫我「跳舞」、「轉圈」、「追滑鼠」、「DVD 撞牆」或「崩壞」喔～',
  '[EXPR:random] 嗯哼～如果現在沒接 API Key，我也能用離線模式陪你玩各種動作！試試說「逃離滑鼠」或「巨大化」？',
  '[ACTION:headbang] 很有道理欸（瘋狂點頭）！要不要拖我起來甩出去看看物理彈跳？'
];

function buildOfflineReply(userMessage) {
  const text = String(userMessage || '');
  for (const rule of OFFLINE_COMMAND_RULES) {
    if (rule.re.test(text)) return rule.reply;
  }
  return OFFLINE_FALLBACKS[Math.floor(Math.random() * OFFLINE_FALLBACKS.length)];
}

async function sendChatCompletion({ aiConfig, messages }) {
  const provider = aiConfig?.provider || 'offline';
  const lastUserMsg = [...messages].reverse().find((m) => m.role === 'user')?.content || '';

  if (provider === 'offline' || (!aiConfig.apiKey && provider !== 'ollama' && provider !== 'custom')) {
    return {
      text: buildOfflineReply(lastUserMsg),
      provider: 'offline'
    };
  }

  const systemPrompt = aiConfig.systemPrompt || '';
  const temperature = typeof aiConfig.temperature === 'number' ? aiConfig.temperature : 0.85;

  if (provider === 'anthropic') {
    const baseUrl = (aiConfig.baseUrl || 'https://api.anthropic.com/v1').replace(/\/+$/, '');
    const res = await fetch(`${baseUrl}/messages`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': aiConfig.apiKey,
        'anthropic-version': '2023-06-01'
      },
      body: JSON.stringify({
        model: aiConfig.model || 'claude-3-5-haiku-latest',
        max_tokens: 400,
        temperature,
        system: systemPrompt,
        messages: messages.map((m) => ({
          role: m.role === 'assistant' ? 'assistant' : 'user',
          content: m.content
        }))
      })
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`Anthropic API Error (${res.status}): ${errText.slice(0, 200)}`);
    }
    const json = await res.json();
    const content = (json.content || []).map((b) => b.text || '').join('').trim();
    return { text: content || '…', provider: 'anthropic' };
  }

  // OpenAI-compatible (OpenAI, OpenRouter, Gemini OpenAI endpoint, Ollama, LM Studio, Custom)
  let baseUrl = (aiConfig.baseUrl || 'https://api.openai.com/v1').replace(/\/+$/, '');
  if (provider === 'openrouter' && !aiConfig.baseUrl) {
    baseUrl = 'https://openrouter.ai/api/v1';
  } else if (provider === 'gemini' && !aiConfig.baseUrl) {
    baseUrl = 'https://generativelanguage.googleapis.com/v1beta/openai';
  } else if (provider === 'ollama' && !aiConfig.baseUrl) {
    baseUrl = 'http://127.0.0.1:11434/v1';
  }

  const endpoint = baseUrl.endsWith('/chat/completions')
    ? baseUrl
    : `${baseUrl}/chat/completions`;

  const headers = {
    'Content-Type': 'application/json'
  };
  if (aiConfig.apiKey) {
    headers.Authorization = `Bearer ${aiConfig.apiKey}`;
  }
  if (provider === 'openrouter') {
    headers['HTTP-Referer'] = 'https://github.com/Axoled-Student';
    headers['X-Title'] = 'Live2D Desktop Companion';
  }

  const payloadMessages = [];
  if (systemPrompt) {
    payloadMessages.push({ role: 'system', content: systemPrompt });
  }
  for (const m of messages.slice(-16)) {
    payloadMessages.push({ role: m.role, content: m.content });
  }

  const res = await fetch(endpoint, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      model: aiConfig.model || 'gpt-4o-mini',
      temperature,
      max_tokens: 400,
      messages: payloadMessages
    })
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`AI API Error (${res.status}): ${errText.slice(0, 220)}`);
  }

  const json = await res.json();
  const text = json?.choices?.[0]?.message?.content?.trim() || '…';
  return { text, provider };
}

module.exports = { sendChatCompletion, buildOfflineReply };
