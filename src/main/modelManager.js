const fs = require('fs');
const path = require('path');
const AdmZip = require('adm-zip');

function findModelJsonFiles(dir, depth = 0, maxDepth = 5) {
  const results = [];
  if (depth > maxDepth || !fs.existsSync(dir)) return results;
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return results;
  }
  for (const entry of entries) {
    if (entry.name.startsWith('.') || entry.name === '__MACOSX') continue;
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...findModelJsonFiles(fullPath, depth + 1, maxDepth));
    } else if (
      entry.name.endsWith('.model3.json') ||
      entry.name.endsWith('.model.json')
    ) {
      results.push(fullPath);
    }
  }
  return results;
}

function copyDirRecursive(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    if (entry.name === '__MACOSX') continue;
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      copyDirRecursive(srcPath, destPath);
    } else {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

function sanitizeSlug(name) {
  const cleaned = String(name || 'model')
    .replace(/\.zip$/i, '')
    .replace(/\.model3?\.json$/i, '')
    .replace(/[^a-zA-Z0-9_\-\u4e00-\u9fff]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
  return cleaned || 'model';
}

class ModelManager {
  constructor({ bundledDir, userModelsDir, configStore }) {
    this.bundledDir = bundledDir;
    this.userModelsDir = userModelsDir;
    this.configStore = configStore;
    fs.mkdirSync(this.userModelsDir, { recursive: true });
  }

  listModels(serverBaseUrl) {
    const models = [];

    // 1. Bundled models
    if (fs.existsSync(this.bundledDir)) {
      for (const entry of fs.readdirSync(this.bundledDir, { withFileTypes: true })) {
        if (!entry.isDirectory()) continue;
        const folder = path.join(this.bundledDir, entry.name);
        const found = findModelJsonFiles(folder);
        if (found.length > 0) {
          const modelFile = found[0];
          const relPath = path.relative(this.bundledDir, modelFile).split(path.sep).map(encodeURIComponent).join('/');
          const cubismVersion = modelFile.endsWith('.model3.json') ? 'Cubism 3/4/5' : 'Cubism 2';
          models.push({
            id: `bundled:${entry.name}`,
            name: entry.name,
            source: 'bundled',
            cubismVersion,
            url: `${serverBaseUrl}/models/bundled/${relPath}`,
            removable: false
          });
        }
      }
    }

    // 2. User-imported local models
    if (fs.existsSync(this.userModelsDir)) {
      for (const entry of fs.readdirSync(this.userModelsDir, { withFileTypes: true })) {
        if (!entry.isDirectory()) continue;
        const folder = path.join(this.userModelsDir, entry.name);
        const found = findModelJsonFiles(folder);
        if (found.length > 0) {
          const modelFile = found[0];
          const relPath = path.relative(this.userModelsDir, modelFile).split(path.sep).map(encodeURIComponent).join('/');
          const cubismVersion = modelFile.endsWith('.model3.json') ? 'Cubism 3/4/5' : 'Cubism 2';
          const displayName = entry.name.replace(/_\d{10,}$/, '');
          models.push({
            id: `user:${entry.name}`,
            name: displayName,
            folderName: entry.name,
            source: 'imported',
            cubismVersion,
            url: `${serverBaseUrl}/models/user/${relPath}`,
            removable: true
          });
        }
      }
    }

    // 3. Remote URL models
    const remoteModels = this.configStore.getAll().remoteModels || [];
    for (const rm of remoteModels) {
      models.push({
        id: rm.id,
        name: rm.name,
        source: 'remote',
        cubismVersion: rm.url.endsWith('.model3.json') ? 'Cubism 3/4/5' : 'Cubism 2/Auto',
        url: rm.url,
        removable: true
      });
    }

    return models;
  }

  importFromPath(inputPath, serverBaseUrl) {
    if (!inputPath || !fs.existsSync(inputPath)) {
      throw new Error('找不到指定的檔案或資料夾');
    }
    const stat = fs.statSync(inputPath);
    const baseName = path.basename(inputPath);
    const stamp = Date.now();

    if (stat.isFile() && baseName.toLowerCase().endsWith('.zip')) {
      const slug = `${sanitizeSlug(baseName)}_${stamp}`;
      const destDir = path.join(this.userModelsDir, slug);
      fs.mkdirSync(destDir, { recursive: true });
      const zip = new AdmZip(inputPath);
      zip.extractAllTo(destDir, true);
      const found = findModelJsonFiles(destDir);
      if (found.length === 0) {
        fs.rmSync(destDir, { recursive: true, force: true });
        throw new Error('ZIP 檔案中找不到 .model3.json 或 .model.json 模型設定檔');
      }
      return this._entryFromFolder(slug, destDir, found[0], serverBaseUrl);
    }

    if (stat.isDirectory()) {
      const foundInSrc = findModelJsonFiles(inputPath);
      if (foundInSrc.length === 0) {
        throw new Error('資料夾內找不到 .model3.json 或 .model.json 模型設定檔');
      }
      const slug = `${sanitizeSlug(baseName)}_${stamp}`;
      const destDir = path.join(this.userModelsDir, slug);
      copyDirRecursive(inputPath, destDir);
      const found = findModelJsonFiles(destDir);
      return this._entryFromFolder(slug, destDir, found[0], serverBaseUrl);
    }

    if (
      stat.isFile() &&
      (baseName.endsWith('.model3.json') || baseName.endsWith('.model.json'))
    ) {
      const parentDir = path.dirname(inputPath);
      const slug = `${sanitizeSlug(baseName)}_${stamp}`;
      const destDir = path.join(this.userModelsDir, slug);
      copyDirRecursive(parentDir, destDir);
      const found = findModelJsonFiles(destDir);
      if (found.length === 0) {
        fs.rmSync(destDir, { recursive: true, force: true });
        throw new Error('匯入模型資料夾失敗');
      }
      return this._entryFromFolder(slug, destDir, found[0], serverBaseUrl);
    }

    throw new Error('請選擇 .zip 壓縮檔、Live2D 模型資料夾，或 .model3.json / .model.json 檔案');
  }

  async importFromUrl(rawUrl, customName, serverBaseUrl) {
    const url = String(rawUrl || '').trim();
    if (!/^https?:\/\//i.test(url)) {
      throw new Error('請輸入有效的 http:// 或 https:// 網址');
    }

    if (url.toLowerCase().split('?')[0].endsWith('.zip')) {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`下載失敗 (HTTP ${res.status})`);
      const buf = Buffer.from(await res.arrayBuffer());
      const urlName = decodeURIComponent(path.basename(new URL(url).pathname)) || 'remote_model.zip';
      const slug = `${sanitizeSlug(customName || urlName)}_${Date.now()}`;
      const destDir = path.join(this.userModelsDir, slug);
      fs.mkdirSync(destDir, { recursive: true });
      const zip = new AdmZip(buf);
      zip.extractAllTo(destDir, true);
      const found = findModelJsonFiles(destDir);
      if (found.length === 0) {
        fs.rmSync(destDir, { recursive: true, force: true });
        throw new Error('下載的 ZIP 中找不到 .model3.json 或 .model.json');
      }
      return this._entryFromFolder(slug, destDir, found[0], serverBaseUrl);
    }

    const name =
      (customName && customName.trim()) ||
      sanitizeSlug(decodeURIComponent(path.basename(new URL(url).pathname))) ||
      'Remote Model';
    const id = `remote:${Date.now()}`;
    const entry = { id, name, url };
    const cfg = this.configStore.getAll();
    const next = [...(cfg.remoteModels || []), entry];
    this.configStore.update({ remoteModels: next });
    return {
      id,
      name,
      source: 'remote',
      cubismVersion: url.endsWith('.model3.json') ? 'Cubism 3/4/5' : 'Cubism 2/Auto',
      url,
      removable: true
    };
  }

  deleteModel(modelId) {
    if (modelId.startsWith('user:')) {
      const folderName = modelId.slice('user:'.length);
      const target = path.join(this.userModelsDir, path.basename(folderName));
      if (fs.existsSync(target)) {
        fs.rmSync(target, { recursive: true, force: true });
      }
      return true;
    }
    if (modelId.startsWith('remote:')) {
      const cfg = this.configStore.getAll();
      const next = (cfg.remoteModels || []).filter((m) => m.id !== modelId);
      this.configStore.update({ remoteModels: next });
      return true;
    }
    throw new Error('內建範例模型無法刪除');
  }

  _entryFromFolder(slug, destDir, modelFile, serverBaseUrl) {
    const relPath = path.relative(this.userModelsDir, modelFile).split(path.sep).map(encodeURIComponent).join('/');
    return {
      id: `user:${slug}`,
      name: slug.replace(/_\d{10,}$/, ''),
      folderName: slug,
      source: 'imported',
      cubismVersion: modelFile.endsWith('.model3.json') ? 'Cubism 3/4/5' : 'Cubism 2',
      url: `${serverBaseUrl}/models/user/${relPath}`,
      removable: true
    };
  }
}

module.exports = { ModelManager, findModelJsonFiles };
