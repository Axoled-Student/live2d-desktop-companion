# Live2D Desktop Companion for Windows

Interactive Windows Live2D desktop companion built with Electron, PixiJS, and `pixi-live2d-display` (supporting both **Cubism 2** and **Cubism 3/4/5**).

## Download & Run (Windows)

Download `Live2D-Desktop-Companion-Windows-x64.exe` from the [Releases](https://github.com/Axoled-Student/live2d-desktop-companion/releases) page and double-click it — no installation or runtime required.

## Features

- **Desktop Window Modes**: Transparent frameless window with smart click-through on empty pixels, **Always on Top**, **Pin to Desktop**, **Floating**, Position Lock, Ghost Click-Through Mode, and System Tray controls.
- **Bundled Models + Unlimited Import**: Ships with 4 ready-to-use models (`Hiyori`, `Haru`, `Mao` on Cubism 4/5 + `Shizuku` on Cubism 2). Drag-and-drop or import any `.zip`, folder, `.model3.json` / `.model.json`, or remote URL.
- **Outfit & Puppet Controls**: Virtual accessories, visual filters, model expressions & motions, live Live2D part opacity toggles, and full real-time parameter puppeteering sliders.
- **Interactions & 14+ Wacky Actions**: Global cross-window cursor eye/head tracking, head-pat heart particles, poke reactions, drag-and-throw physics, plus Spin, Bounce, Shake, Rave, Headbang, DVD Screensaver Bounce, Gravity Drop, Chase/Flee Cursor, Giant/Tiny, Sleep, Edge Peek, and Glitch.
- **AI Chat & Self-Control**: Inline quick chat & Studio chat supporting OpenAI, OpenRouter, Google Gemini, Anthropic Claude, local Ollama, custom OpenAI-compatible APIs, and offline fun mode. AI replies can control the character with `[ACTION:...]`, `[EXPR:...]`, and `[MOTION:...]` tags, with mouth lip-sync and optional TTS.
- **Local HTTP Control API**: `http://127.0.0.1:23333/api/{state,action,say,expression,motion,params,model}`.

## Development

```bash
npm install
node node_modules/electron/install.js
npm start
```

Build standalone Windows portable `.exe`:

```bash
npm run build
```
