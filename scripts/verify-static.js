const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const MINI = path.join(ROOT, 'miniprogram');
const PIECES = ['.ts', '.json', '.wxml', '.wxss'];
let failures = 0;

function report(name, ok, detail) {
  const mark = ok ? 'PASS' : 'FAIL';
  console.log(`[${mark}] ${name}${detail ? ' - ' + detail : ''}`);
  if (!ok) failures += 1;
}

function walk(dir, suffix) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === 'miniprogram_npm') continue;
      out.push(...walk(full, suffix));
    } else if (entry.name.endsWith(suffix)) {
      out.push(full);
    }
  }
  return out;
}

function rel(p) {
  return path.relative(ROOT, p).replace(/\\/g, '/');
}

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

function missingPieces(base) {
  return PIECES.filter((ext) => !fs.existsSync(base + ext)).map((ext) => `${rel(base)}${ext}`);
}

function compareVersion(a, b) {
  const x = String(a).split('.').map(Number);
  const y = String(b).split('.').map(Number);
  for (let i = 0; i < Math.max(x.length, y.length); i += 1) {
    const diff = (x[i] || 0) - (y[i] || 0);
    if (diff !== 0) return diff > 0 ? 1 : -1;
  }
  return 0;
}

const wxss = walk(MINI, '.wxss').filter((f) => !f.endsWith('theme.wxss'));
const wxssBad = [];
for (const f of wxss) {
  const text = fs.readFileSync(f, 'utf8');
  const m = text.match(/#[0-9a-fA-F]{3,8}\b|rgba?\(/g);
  if (m) wxssBad.push(`${rel(f)}: ${m.join(', ')}`);
}
report('wxss 零硬编码色值', wxssBad.length === 0, wxssBad.join(' | '));

const RAW_DURATION_RE = /\b\d+(?:\.\d+)?m?s\b/;
const motionPropBad = [];
const motionDurationBad = [];
for (const f of walk(MINI, '.wxss')) {
  const text = fs.readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  for (const match of text.matchAll(/transition\s*:\s*([^;{}]+);/g)) {
    const value = match[1].trim();
    if (value === 'none') continue;
    for (const item of value.split(',').map((part) => part.trim()).filter(Boolean)) {
      const prop = item.split(/\s+/)[0];
      if (prop !== 'transform' && prop !== 'opacity') {
        motionPropBad.push(`${rel(f)} transition: ${item}`);
      }
      if (!item.includes('var(--dur-') || RAW_DURATION_RE.test(item)) {
        motionDurationBad.push(`${rel(f)} transition: ${item}`);
      }
    }
  }
  for (const match of text.matchAll(/animation\s*:\s*([^;{}]+);/g)) {
    const value = match[1].trim();
    if (value === 'none') continue;
    if (!value.includes('var(--dur-') || RAW_DURATION_RE.test(value)) {
      motionDurationBad.push(`${rel(f)} animation: ${value}`);
    }
  }
  let cursor = 0;
  for (;;) {
    const start = text.indexOf('@keyframes', cursor);
    if (start < 0) break;
    const open = text.indexOf('{', start);
    if (open < 0) break;
    let depth = 1;
    let end = open + 1;
    while (end < text.length && depth > 0) {
      if (text[end] === '{') depth += 1;
      else if (text[end] === '}') depth -= 1;
      end += 1;
    }
    const block = text.slice(open + 1, end - 1);
    for (const step of block.matchAll(/\{([^{}]*)\}/g)) {
      for (const decl of step[1].split(';')) {
        const trimmed = decl.trim();
        if (!trimmed) continue;
        const prop = trimmed.split(':')[0].trim();
        if (prop !== 'transform' && prop !== 'opacity') {
          motionPropBad.push(`${rel(f)} @keyframes: ${prop}`);
        }
      }
    }
    cursor = end;
  }
}
report(
  '动效只动 transform/opacity',
  motionPropBad.length === 0,
  motionPropBad.slice(0, 8).join(' | '),
);
report(
  '动效时长引用 --dur-* token',
  motionDurationBad.length === 0,
  motionDurationBad.slice(0, 8).join(' | '),
);

const ts = walk(MINI, '.ts').filter(
  (f) => !f.endsWith('tokens.ts') && !f.includes(`${path.sep}__tests__${path.sep}`),
);
const tsBad = [];
for (const f of ts) {
  const m = fs.readFileSync(f, 'utf8').match(/#[0-9a-fA-F]{6}\b/g);
  if (m) tsBad.push(`${rel(f)}: ${m.join(', ')}`);
}
report('生产 TS 零色值硬编码', tsBad.length === 0, tsBad.join(' | '));

let anyOk = true;
let anyDetail = '';
try {
  execFileSync(
    process.execPath,
    [
      path.join(ROOT, 'node_modules', 'eslint', 'bin', 'eslint.js'),
      'miniprogram/**/*.ts',
      '--rule',
      JSON.stringify({ '@typescript-eslint/no-explicit-any': 'error' }),
      '--quiet',
    ],
    { cwd: ROOT, stdio: 'pipe' },
  );
} catch (e) {
  anyOk = false;
  anyDetail = String(e.stdout || e.stderr || e.message).trim().split('\n').slice(0, 5).join(' | ');
}
report('TS 零 any', anyOk, anyDetail);

const privateConfigFile = path.join(ROOT, 'project.private.config.json');
const jsonFiles = [
  ...walk(MINI, '.json'),
  ...walk(path.join(ROOT, 'cloudfunctions'), '.json'),
  path.join(ROOT, 'project.config.json'),
];
if (fs.existsSync(privateConfigFile)) jsonFiles.push(privateConfigFile);
const jsonBad = [];
for (const f of jsonFiles) {
  try {
    JSON.parse(fs.readFileSync(f, 'utf8'));
  } catch (e) {
    jsonBad.push(`${rel(f)}: ${e.message}`);
  }
}
report('所有 JSON 合法', jsonBad.length === 0, jsonBad.join(' | '));

const incomplete = [];
for (const base of [
  path.join(MINI, 'components'),
  path.join(MINI, 'pages'),
  path.join(MINI, 'subpackages'),
  path.join(MINI, 'custom-tab-bar'),
]) {
  for (const dir of walk(base, '.ts')) {
    const stem = dir.slice(0, -3);
    for (const ext of ['.json', '.wxml', '.wxss']) {
      if (!fs.existsSync(stem + ext)) incomplete.push(`${rel(stem)}${ext}`);
    }
  }
}
report('组件/页面四件套完整', incomplete.length === 0, incomplete.join(', '));

const cfEntry = path.join(ROOT, 'cloudfunctions', 'sync', 'index.js');
let cfOk = true;
let cfDetail = '';
try {
  execFileSync(process.execPath, ['--check', cfEntry], { stdio: 'pipe' });
} catch (e) {
  cfOk = false;
  cfDetail = String(e.stderr || e.message);
}
report('云函数语法', cfOk, cfDetail);

const cfg = readJson(path.join(ROOT, 'project.config.json')) || {};
report('cloudfunctionRoot 已配置', cfg.cloudfunctionRoot === 'cloudfunctions/', String(cfg.cloudfunctionRoot));

const appJson = readJson(path.join(MINI, 'app.json')) || {};
const declaredPages = Array.isArray(appJson.pages) ? appJson.pages : [];
const subPackages = Array.isArray(appJson.subpackages) ? appJson.subpackages : [];

const pageEntries = [...declaredPages];
for (const sub of subPackages) {
  for (const page of sub.pages || []) pageEntries.push(`${sub.root}/${page}`);
}
const entryBad = [];
if (pageEntries.length === 0) entryBad.push('未解析到任何页面入口');
for (const entry of pageEntries) {
  if (entry.startsWith('/') || /\.(ts|json|wxml|wxss)$/.test(entry)) entryBad.push(`${entry} 路径格式非法`);
  entryBad.push(...missingPieces(path.join(MINI, entry)));
}
report('app.json 页面入口正查', entryBad.length === 0, entryBad.join(' | '));

const tabBar = appJson.tabBar || {};
const tabList = Array.isArray(tabBar.list) ? tabBar.list : [];
const tabBad = [];
if (tabList.length === 0) tabBad.push('tabBar.list 为空');
for (const item of tabList) {
  const target = item && item.pagePath;
  if (!target) tabBad.push('存在缺少 pagePath 的项');
  else if (!declaredPages.includes(target)) tabBad.push(`${target} 不在 pages`);
}
report('tabBar 页面在 pages 内', tabBad.length === 0, tabBad.join(', '));

const customDir = path.join(MINI, 'custom-tab-bar');
const customBad = [];
if (tabBar.custom === true && !fs.existsSync(customDir)) customBad.push('缺少 miniprogram/custom-tab-bar/');
if (fs.existsSync(customDir)) customBad.push(...missingPieces(path.join(customDir, 'index')));
report('custom-tab-bar 四件套', customBad.length === 0, customBad.join(', '));

const compBad = [];
for (const file of walk(MINI, '.json')) {
  const json = readJson(file);
  const using = json && json.usingComponents;
  if (!using || typeof using !== 'object') continue;
  for (const [name, spec] of Object.entries(using)) {
    if (typeof spec !== 'string') {
      compBad.push(`${rel(file)} ${name} 引用非字符串`);
      continue;
    }
    if (!spec.startsWith('.') && !spec.startsWith('/')) continue;
    const base = spec.startsWith('/')
      ? path.join(MINI, spec)
      : path.resolve(path.dirname(file), spec);
    for (const ext of ['.json', '.wxml']) {
      if (!fs.existsSync(base + ext)) compBad.push(`${rel(file)} ${name} → ${rel(base)}${ext}`);
    }
  }
}
report('usingComponents 引用存在', compBad.length === 0, compBad.join(' | '));

const compatText = fs.readFileSync(path.join(MINI, 'utils', 'compat.ts'), 'utf8');
const minVersion = (compatText.match(/compareVersion\(\s*sdkVersion\s*,\s*'([\d.]+)'\s*\)/) || [])[1];
const aboutText = fs.readFileSync(path.join(MINI, 'pages', 'about', 'index.wxml'), 'utf8');
const aboutVersion = (aboutText.match(/最低基础库<\/text>\s*<text>([\d.]+)<\/text>/) || [])[1];
const versionBad = [];
if (!minVersion) versionBad.push('compat.ts 未解析到隐私接口最低版本');
if (!aboutVersion) versionBad.push('关于页未声明最低基础库');
if (minVersion && cfg.libVersion !== minVersion) {
  versionBad.push(`project.config.json libVersion=${cfg.libVersion} ≠ ${minVersion}`);
}
if (minVersion && aboutVersion && aboutVersion !== minVersion) {
  versionBad.push(`关于页声明=${aboutVersion} ≠ ${minVersion}`);
}
report('基础库门槛一致', versionBad.length === 0, versionBad.join(', ') || `统一为 ${minVersion}`);

const privateBad = [];
if (fs.existsSync(privateConfigFile)) {
  const privateCfg = readJson(privateConfigFile);
  if (!privateCfg) privateBad.push('内容不是合法 JSON');
  else if (privateCfg.libVersion && minVersion && compareVersion(privateCfg.libVersion, minVersion) < 0) {
    privateBad.push(`libVersion=${privateCfg.libVersion} 低于 ${minVersion}`);
  }
}
report(
  '本地私有配置可用',
  privateBad.length === 0,
  privateBad.join(', ') ||
    (fs.existsSync(privateConfigFile) ? 'project.private.config.json 已校验' : '未发现 project.private.config.json'),
);

const ignoreList = cfg.packOptions && Array.isArray(cfg.packOptions.ignore) ? cfg.packOptions.ignore : [];
const legacyIgnored = ignoreList.some(
  (item) =>
    item && item.type === 'folder' && String(item.value).replace(/\/+$/, '') === 'miniprogram-1',
);
report(
  '旧脚手架已排除打包',
  legacyIgnored,
  legacyIgnored ? 'packOptions.ignore 含 miniprogram-1' : 'packOptions.ignore 缺少 miniprogram-1（folder）',
);

console.log(`\n静态走查：${failures === 0 ? '全部通过' : failures + ' 项失败'}`);
process.exit(failures === 0 ? 0 : 1);
