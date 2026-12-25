#!/usr/bin/env node
/**
 * image-forge 生图/编辑 CLI v2 — 多通道（fal 默认 / Replicate 一等通道）、注册表驱动、全参数可达
 *
 * 设计：registry 的 channels[ch].ops[op] 声明 path/slug + inputs 映射 + params 规格（type/enum/default/required）。
 *       CLI 只做通用组装与校验；加模型/加参数=改 models.json，不改代码。
 *
 * 用法:
 *   node scripts/gen-image.mjs --model nb21 --prompt "..." --size 1024x1024 --out out.png
 *   node scripts/gen-image.mjs --model nb21 --prompt "retouch" --image in.png --out out.png
 *   node scripts/gen-image.mjs --model nb21 --provider replicate --prompt "..." --out out.png
 *   node scripts/gen-image.mjs --model flare --prompt "..." --quality max --param moderation=low --out out.png
 *   node scripts/gen-image.mjs --model grok2 --prompt "..." --dry-run          # 只打印请求体，不提交
 *   node scripts/gen-image.mjs --list                                            # 机器可读目录（通道×操作×参数×价格）
 *   node scripts/gen-image.mjs --report
 *
 * 鉴权：fal → FAL_KEY；replicate → REPLICATE_API_TOKEN 或 providers/token.txt。
 * 记账：每次成功生成追加 scripts/gen-log.jsonl（含通道/操作/参数快照/估算成本）。
 */
import { readFileSync, writeFileSync, appendFileSync, mkdirSync, existsSync } from 'node:fs';
import { extname, dirname, resolve, join } from 'node:path';
import { homedir } from 'node:os';
import { probeFalAuth, probeReplicateAuth } from '../lib/forge-core.mjs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { safeReadPath, safeWritePath, PathError } from './_safe_path.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const SKILL = join(HERE, '..');
const REG = JSON.parse(readFileSync(join(SKILL, 'models.json'), 'utf8'));
const FAL = JSON.parse(readFileSync(join(SKILL, 'reference', 'fal-endpoint-schemas.json'), 'utf8'));
const REP = JSON.parse(readFileSync(join(SKILL, 'reference', 'replicate-schemas.json'), 'utf8')).models;
const LOG = join(HERE, 'gen-log.jsonl');
const BUDGET = join(HERE, 'budget.json');
const MIME = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp' };
const IMAGE_EXTS = new Set(Object.keys(MIME));

const die = (msg, code = 2) => { console.error(`❌ ${msg}`); process.exit(code); };
const usageDie = (msg) => die(msg, 1);
const ok = (msg) => console.log(msg);
// 用户输入路径统一走 _safe_path：只允许 cwd 内的相对路径、拒 .. 与软链、写已有文件需 --overwrite。
const readInputPath = (p, label) => { try { return safeReadPath(p, label); } catch (e) { if (e instanceof PathError) die(e.message); throw e; } };
const writeOutputPath = (p, label, overwrite) => { try { return safeWritePath(p, { label, overwrite }); } catch (e) { if (e instanceof PathError) die(e.message); throw e; } };

// ---------------- 参数解析 ----------------
function parseArgs(argv) {
  const a = { model: null, prompt: null, images: [], out: null, n: 1, provider: null, op: null,
    params: {}, advanced: null, given: new Set(), dryRun: false, list: false, intent: false, describe: null,
    report: false, resume: null, cancel: null, fallback: true, allowUnknown: false, upload: false,
    size: null, aspect: null, resolution: null, quality: null, format: null, background: null, mask: null,
    compression: null, seed: null, force: false, overwrite: false, timeout: 600000 };
  const num = (v, name) => { const n = Number(v); if (!Number.isFinite(n)) usageDie(`--${name} 需要数字，收到 "${v}"`); return n; };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    const next = () => argv[++i] ?? usageDie(`${k} 缺少值`);
    if (k === '--model') { a.model = next(); a.given.add('model'); }
    else if (k === '--prompt') a.prompt = next();
    else if (k === '--image') { const p = next(); a.images.push(p); a.given.add('image'); }
    else if (k === '--mask') { a.mask = next(); a.given.add('mask'); }
    else if (k === '--out') a.out = next();
    else if (k === '--n') { a.n = num(next(), 'n'); a.given.add('n'); }
    else if (k === '--provider') { a.provider = next(); a.given.add('provider'); }
    else if (k === '--op' || k === '--endpoint') { a.op = next(); a.given.add('op'); }
    else if (k === '--param') { const kv = next(); const j = kv.indexOf('='); if (j < 0) usageDie(`--param 需要 k=v，收到 "${kv}"`); a.params[kv.slice(0, j)] = parseVal(kv.slice(j + 1)); a.given.add('param'); }
    else if (k === '--advanced-json') { a.advanced = next(); a.given.add('advanced'); }
    else if (k === '--dry-run') a.dryRun = true;
    else if (k === '--list' || k === '--intent') a.list = true;
    else if (k === '--describe') { a.describe = next(); a.list = true; }
    else if (k === '--report') a.report = true;
    else if (k === '--check') a.check = true;
    else if (k === '--resume') a.resume = next();
    else if (k === '--cancel') a.cancel = next();
    else if (k === '--no-fallback') a.fallback = false;
    else if (k === '--allow-unknown') a.allowUnknown = true;
    else if (k === '--upload') a.upload = true;
    else if (k === '--size') { a.size = next(); a.given.add('size'); }
    else if (k === '--aspect') { a.aspect = next(); a.given.add('aspect'); }
    else if (k === '--resolution') { a.resolution = next(); }
    else if (k === '--quality') { a.quality = next(); }
    else if (k === '--format') { a.format = next(); }
    else if (k === '--background') { a.background = next(); }
    else if (k === '--compression') a.compression = num(next(), 'compression');
    else if (k === '--seed') a.seed = num(next(), 'seed');
    else if (k === '--force') a.force = true;
    else if (k === '--overwrite') a.overwrite = true;
    else if (k === '--timeout') a.timeout = num(next(), 'timeout');
    else if (k === '--help' || k === '-h') { a.help = true; }
    else usageDie(`未知参数 ${k}（--help 查看用法）`);
  }
  return a;
}
function parseVal(v) {
  if (v === 'true') return true; if (v === 'false') return false;
  if (/^-?\d+$/.test(v)) return Number(v);
  if (/^-?\d+\.\d+$/.test(v)) return Number(v);
  if ((v.startsWith('{') && v.endsWith('}')) || (v.startsWith('[') && v.endsWith(']'))) { try { return JSON.parse(v); } catch {} }
  return v;
}

// ---------------- 元数据访问 ----------------
function modelOf(alias) { const m = REG.models[alias]; if (!m) usageDie(`未知模型 "${alias}"，可选：${Object.keys(REG.models).join(', ')}`); return m; }
function opsOf(model) { const s = new Set(); for (const ch of Object.values(model.channels)) for (const op of Object.keys(ch.ops)) s.add(op); return [...s]; }
function channelNames(model) { return Object.keys(model.channels).sort((x, y) => (model.channels[x].priority ?? 99) - (model.channels[y].priority ?? 99)); }
function opCfg(model, ch, op) { return model.channels[ch]?.ops?.[op] ?? null; }

function resolveTargets(a) {
  const model = modelOf(a.model);
  const ops = opsOf(model);
  let op = a.op ?? (a.images.length ? 'edit' : 't2i');
  if (!ops.includes(op)) usageDie(`模型 ${a.model} 不支持操作 "${op}"（可用：${ops.join(', ')}）`);
  const cfg = opCfg(model, a.provider ?? channelNames(model)[0], op);
  if (a.provider && !model.channels[a.provider]) usageDie(`模型 ${a.model} 未接入通道 "${a.provider}"（可用：${channelNames(model).join(', ')}）`);
  const preferred = model.pick?.[op] ?? model.pick?.default ?? REG.default_provider;
  const primary = a.provider ?? (channelNames(model).includes(preferred) && opCfg(model, preferred, op) ? preferred : channelNames(model).find((c) => opCfg(model, c, op)));
  if (!primary) usageDie(`模型 ${a.model} 没有任何通道支持操作 ${op}`);
  const candidates = [primary];
  if (a.fallback) for (const c of channelNames(model)) if (c !== primary && opCfg(model, c, op)) candidates.push(c);
  return { model, op, primary, candidates };
}

// ---------------- 语义旗标 → 通道字段 ----------------
function nearestRatio(r, list) {
  let best = null, diff = Infinity;
  for (const c of list) {
    if (!/^\d+(\.\d+)?:\d+(\.\d+)?$/.test(c)) continue; // 跳过 match_input_image/auto/adaptive
    const [w, h] = c.split(':').map(Number); const d = Math.abs(w / h - r);
    if (d < diff) { diff = d; best = c; }
  }
  return best;
}
function nearestOaiSize(w, h) {
  const r = w / h;
  if (r >= 1.6) return 'landscape_16_9';
  if (r >= 1.15) return 'landscape_4_3';
  if (r > 0.87) return 'square_hd';
  if (r > 0.625) return 'portrait_4_3';
  return 'portrait_16_9';
}
function applyFlagParams(a, spec) {
  const p = { ...a.params };
  const has = (k) => k in spec;
  const set = (k, v) => { if (has(k)) p[k] = v; else return false; return true; };
  let used = {};
  if (a.aspect) {
    if (has('aspect_ratio')) used.aspect = set('aspect_ratio', a.aspect);
    else if (has('ratio')) used.aspect = set('ratio', a.aspect);
    else usageDie(`该端点无 aspect_ratio 参数，画幅只能用 --size 或 --param`);
  }
  if (a.size) {
    const isEnum = /^[a-z_]+$/.test(a.size);
    const m = a.size.match(/^(\d+)x(\d+)$/);
    if (isEnum) { if (has('image_size')) { if (!spec.image_size.enum?.includes(a.size)) usageDie(`--size ${a.size} 不在 image_size 枚举 ${JSON.stringify(spec.image_size.enum)}`); used.size = set('image_size', a.size); } else usageDie('该端点不接受枚举式 --size（如 square_hd）'); }
    else if (m) {
      const w = Number(m[1]), h = Number(m[2]);
      if (has('image_size')) used.size = set('image_size', spec.image_size.enum?.includes(a.size) ? a.size : nearestOaiSize(w, h));
      else if (has('aspect_ratio')) {
        const exact = `${w}x${h}`;
        used.size = set('aspect_ratio', spec.aspect_ratio.enum?.includes(exact) ? exact : nearestRatio(w / h, spec.aspect_ratio.enum ?? []));
      } else usageDie('该端点无尺寸/画幅参数');
    } else usageDie(`--size 需要 WxH 或枚举，收到 "${a.size}"`);
  }
  for (const [key, val] of [['resolution', a.resolution], ['quality', a.quality], ['format', a.format], ['background', a.background], ['compression', a.compression], ['seed', a.seed]]) {
    if (val == null) continue;
    if (key === 'format') { if (!has('output_format')) usageDie('该端点无 output_format 参数'); used.format = set('output_format', normalizeFormat(val, spec.output_format.enum)); }
    else if (key === 'compression') { if (!has('output_compression')) usageDie('该端点无 output_compression 参数'); used.compression = set('output_compression', val); }
    else if (!set(key, val)) usageDie(`该端点无 ${key} 参数（可用：${Object.keys(spec).join(', ')})`);
  }
  if (a.n > 1) {
    const k = ['num_images', 'number_of_images'].find((x) => has(x));
    if (!k) usageDie(`该端点不支持多图（--n）；可用参数：${Object.keys(spec).join(', ')}`);
    p[k] = a.n;
  }
  if (a.advanced) {
    const j = JSON.parse(readFileSync(readInputPath(a.advanced, '--advanced-json 文件'), 'utf8'));
    for (const [k, v] of Object.entries(j)) p[k] = v;
  }
  return { params: p, used };
}
function normalizeFormat(v, enums) {
  const list = enums ?? [];
  const candidates = [v, v.replace('jpeg', 'jpg'), v.replace('jpg', 'jpeg')];
  const hit = candidates.find((c) => list.includes(c));
  if (!hit) usageDie(`--format ${v} 不在枚举 ${JSON.stringify(list)} 内`);
  return hit;
}

// ---------------- 校验 ----------------
function suggest(key, keys) {
  let best = null, bestD = Infinity;
  for (const k of keys) { const d = levenshtein(key, k); if (d < bestD) { bestD = d; best = k; } }
  return bestD <= Math.max(2, Math.floor(key.length / 3)) ? best : null;
}
function levenshtein(a, b) { const m = a.length, n = b.length; const dp = Array.from({ length: m + 1 }, (_, i) => [i, ...Array(n).fill(0)]); for (let j = 1; j <= n; j++) dp[0][j] = j; for (let i = 1; i <= m; i++) for (let j = 1; j <= n; j++) dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); return dp[m][n]; }
function typeOk(spec, v) {
  if (!spec.type || spec.type === 'anyOf') return true;
  if (spec.type === 'integer') return Number.isInteger(v) || (typeof v === 'string' && /^-?\d+$/.test(v));
  if (spec.type === 'number') return typeof v === 'number' || (typeof v === 'string' && Number.isFinite(Number(v)));
  if (spec.type === 'boolean') return typeof v === 'boolean';
  if (spec.type === 'string') return typeof v === 'string' || typeof v === 'number';
  return true;
}
function validatePlan(params, spec, ctx) {
  const keys = Object.keys(spec);
  for (const k of Object.keys(params)) {
    if (!(k in spec)) {
      if (ctx.allowUnknown) { console.error(`⚠️ 参数 ${k} 不在 ${ctx.label} 的规格里（--allow-unknown 已放行）`); continue; }
      const s = suggest(k, keys);
      die(`参数 ${k} 不在 ${ctx.label} 的参数表里${s ? `（是不是想写 ${s}？）` : ''}\n   可用参数: ${keys.join(', ')}`);
    }
    const sp = spec[k];
    if (sp.enum && !sp.enum.some((e) => String(e) === String(params[k]))) die(`参数 ${k}=${JSON.stringify(params[k])} 不在 ${ctx.label} 的枚举 ${JSON.stringify(sp.enum)} 内`);
    if (!typeOk(sp, params[k])) die(`参数 ${k}=${JSON.stringify(params[k])} 类型应为 ${sp.type}`);
  }
  const missing = keys.filter((k) => spec[k].required && spec[k].default === undefined && !(k in params));
  if (missing.length) die(`缺少必填参数: ${missing.join(', ')}（${ctx.label}；用 --param k=v 传）`);
}

// ---------------- 价格 ----------------
function effective(params, spec, k) { return params[k] ?? spec[k]?.default; }
function matchVal(crit, v) { return String(crit).toLowerCase() === String(v ?? '').toLowerCase(); }
function estimateUsd(chCfg, opCfg, params, n) {
  const price = chCfg.price;
  let usd = null, bestSpecificity = -1;
  for (const tier of price?.tiers ?? []) {
    const crit = tier.criteria ?? {};
    const ks = Object.keys(crit);
    if (!ks.length) { if (bestSpecificity < 0) { usd = tier.usd; bestSpecificity = 0; } continue; }
    if (ks.every((k) => matchVal(crit[k], effective(params, opCfg.params, k)))) {
      if (ks.length > bestSpecificity) { usd = tier.usd; bestSpecificity = ks.length; }
    }
  }
  if (usd == null) usd = price?.base ?? 0;
  for (const [k, map] of Object.entries(price?.multipliers ?? {})) {
    const v = String(effective(params, opCfg.params, k) ?? '').toLowerCase();
    const hit = Object.entries(map).find(([kk]) => kk.toLowerCase() === v);
    if (hit) usd *= hit[1];
  }
  if (usd == null) return null;
  return Math.round(usd * n * 1000) / 1000;
}

// ---------------- 请求体 ----------------
function toDataUri(p) {
  const abs = readInputPath(p, '--image/--mask 输入');
  const ext = extname(abs).toLowerCase();
  const mime = MIME[ext];
  if (!mime) usageDie(`不支持的图片格式: ${abs}（支持 png/jpg/jpeg/webp）`);
  return { uri: `data:${mime};base64,${readFileSync(abs).toString('base64')}`, path: abs, mime };
}

async function buildPlan({ model, op, channel, a }) {
  const chCfg = model.channels[channel];
  const opCfg = chCfg.ops[op];
  const spec = opCfg.params ?? {};
  if (a.images.length && !opCfg.inputs?.images && a.op) usageDie(`操作 ${op} 不接受 --image`);
  if (op === 'edit' && !a.images.length) usageDie('编辑操作需要 --image 输入图');
  if (!a.prompt && !a.resume) usageDie('缺少 --prompt');
  const { params } = applyFlagParams(a, spec);
  // 遮罩（局部重绘）：端点参数名 mask_url；本地文件转 data URI，http(s) 原样透传
  if (a.mask) {
    const maskField = ['mask_url', 'mask'].find((k) => k in spec);
    if (!maskField) usageDie(`该端点不支持 --mask（可用参数：${Object.keys(spec).join(', ')}）`);
    const v = a.mask.startsWith('http://') || a.mask.startsWith('https://') ? a.mask : toDataUri(a.mask).uri;
    params[maskField] = v;
  }

  const label = channel === 'fal' ? opCfg.path : `${opCfg.slug}${opCfg.official === false ? ' @' + (opCfg.version || '?') : ''}`;
  validatePlan(params, spec, { label: `${channel}:${op} (${label})`, allowUnknown: a.allowUnknown });

  // 输入文件
  let imageEntries = [];
  if (a.images.length) {
    imageEntries = a.images.map(toDataUri);
    if (!opCfg.inputs?.images) usageDie(`操作 ${op} 不接受图片输入`);
    if (!opCfg.inputs.images.list && imageEntries.length > 1) usageDie(`该通道编辑只接受 1 张输入图（${opCfg.inputs.images.field}），收到 ${imageEntries.length}`);
  }
  if (channel === 'fal' && a.upload) console.error('ℹ️ --upload 仅用于 Replicate 通道；fal 忽略该旗标');
  if (channel === 'replicate') {
    for (const ie of imageEntries) {
      if (ie.uri.length > 1_000_000) {
        if (a.upload && a.dryRun) {
          console.error(`ℹ️ dry-run 跳过上传（${ie.path} 约 ${(ie.uri.length / 1024).toFixed(0)}KB data URI）`);
        } else if (a.upload) {
          const { uploadFile } = await import(pathToFileURL(join(SKILL, 'providers', 'replicate.mjs')).href);
          const key = resolveKey('replicate');
          const url = key ? await uploadFile({ path: ie.path, mime: ie.mime, apiKey: key }) : null;
          ie.uri = url ?? ie.uri;
          if (!url) console.error(`⚠️ 文件 ${ie.path} >1MB 且上传失败，仍用 data URI（官方建议 ≤1MB；可改用公网 URL）`);
        } else {
          console.error(`⚠️ ${ie.path} 的 data URI 约 ${(ie.uri.length / 1024).toFixed(0)}KB（Replicate 官方建议 ≤1MB）。大文件可用 --upload 走 Files API`);
        }
      }
    }
  }

  let body, endpoint, official, version;
  if (channel === 'fal') {
    endpoint = opCfg.path;
    body = {};
    if (opCfg.inputs?.prompt) body[opCfg.inputs.prompt.field] = a.prompt;
    if (opCfg.inputs?.images) body[opCfg.inputs.images.field] = opCfg.inputs.images.list ? imageEntries.map((x) => x.uri) : imageEntries[0].uri;
    Object.assign(body, params);
  } else {
    endpoint = opCfg.slug;
    official = opCfg.official !== false;
    version = opCfg.version ?? null;
    body = {};
    body[opCfg.inputs?.prompt?.field ?? 'prompt'] = a.prompt;
    if (opCfg.inputs?.images) body[opCfg.inputs.images.field] = opCfg.inputs.images.list ? imageEntries.map((x) => x.uri) : imageEntries[0].uri;
    Object.assign(body, params);
  }
  const est = (a.resume || a.cancel) ? 0 : estimateUsd(chCfg, opCfg, params, a.n);
  return { model, op, channel, chCfg, opCfg, endpoint, official, version, body, params, est, label };
}

// ---------------- 鉴权 ----------------
// 密钥来源优先级：环境变量 → 仓库内 token 文件 → ~/.dsh/keys/<渠道>（本机私有，不进仓库）
function keyPaths(channel) {
  const p = REG.providers[channel];
  const paths = [];
  if (p?.auth_file) paths.push(join(SKILL, p.auth_file));
  paths.push(join(homedir(), '.dsh', 'keys', channel));
  return paths;
}
function resolveKey(channel) {
  const p = REG.providers[channel];
  const names = Array.isArray(p?.auth_env) ? p.auth_env : [p?.auth_env].filter(Boolean);
  for (const n of names) if (process.env[n]) return process.env[n];
  for (const f of keyPaths(channel)) { if (existsSync(f)) { const t = readFileSync(f, 'utf8').trim().split(/\r?\n/)[0].trim(); if (t) return t; } }
  return null;
}
function keySource(channel) {
  const p = REG.providers[channel];
  const names = Array.isArray(p?.auth_env) ? p.auth_env : [p?.auth_env].filter(Boolean);
  for (const n of names) if (process.env[n]) return `env:${n}`;
  for (const f of keyPaths(channel)) if (existsSync(f) && readFileSync(f, 'utf8').trim()) return `file:${f}`;
  return 'none';
}
function loadProvider(channel) { const file = { fal: 'fal', replicate: 'replicate' }[channel] ?? channel; return import(pathToFileURL(join(SKILL, 'providers', `${file}.mjs`)).href); }

// ---------------- 账本反查 ----------------
function findLogById(id) {
  if (!id || !existsSync(LOG)) return null;
  const rows = readFileSync(LOG, 'utf8').split(/\r?\n/).filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
  const hits = rows.filter((r) => r.task_id === id);
  if (!hits.length) return null;
  return hits.find((r) => (r.est_usd ?? 0) > 0) ?? hits.find((r) => !String(r.note ?? '').includes('resume')) ?? hits[hits.length - 1];
}

// ---------------- 预算 ----------------
function budgetBlocked(est) {
  if (!est) return false;
  const conf = existsSync(BUDGET) ? JSON.parse(readFileSync(BUDGET, 'utf8')) : null;
  const limit = conf?.monthly_usd;
  if (!limit) return false;
  const spent = monthSpend();
  return spent + est > limit ? { spent, limit, est } : false;
}
function monthSpend() {
  if (!existsSync(LOG)) return 0;
  const now = new Date();
  return readFileSync(LOG, 'utf8').split(/\r?\n/).filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } })
    .filter((e) => e && (e.actual_usd ?? e.est_usd) != null && ((d) => d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth())(new Date(e.ts)))
    .reduce((s, e) => s + (e.actual_usd ?? e.est_usd ?? 0), 0);
}

// ---------------- 下载 ----------------
async function downloadAll(images, outBase, expectedN, overwrite = false) {
  const pending = [];
  for (let i = 0; i < images.length; i++) {
    const img = images[i];
    let bytes;
    if (img.b64_json) bytes = Buffer.from(img.b64_json, 'base64');
    else if (img.url) {
      let lastErr;
      for (let attempt = 1; attempt <= 3; attempt++) {
        try { const r = await fetch(img.url, { signal: AbortSignal.timeout(60000) }); if (!r.ok) throw new Error(`HTTP ${r.status}`); bytes = Buffer.from(await r.arrayBuffer()); break; }
        catch (e) { lastErr = e; if (attempt === 3) die(`下载失败（3 次）：${e.message}（Replicate 输出 1 小时后失效，请尽快）`); await new Promise((r2) => setTimeout(r2, 2000 * attempt)); }
        }
    } else die(`响应第 ${i + 1} 张无 url/b64_json`);
    const sig = bytes.subarray(0, 4).toString('hex');
    const fmt = sig.startsWith('89504e47') ? 'png' : sig.startsWith('ffd8ff') ? 'jpg' : sig.startsWith('52494646') ? 'webp' : null;
    let file = outBase;
    if (images.length > 1 || expectedN > 1) file = outBase.replace(/\.(png|jpe?g|webp)$/i, '') + `-${i + 1}.` + (fmt ?? 'png');
    else if (fmt) file = outBase.replace(/\.(png|jpe?g|webp)$/i, '') + '.' + fmt;
    pending.push({ file, bytes });
  }
  // 先全部校验写路径（cwd 内、非软链、不覆盖已有文件除非 --overwrite），再落盘。
  for (const f of pending) writeOutputPath(f.file, '--out 输出文件', overwrite);
  const files = [];
  for (const f of pending) {
    mkdirSync(dirname(f.file), { recursive: true });
    writeFileSync(f.file, f.bytes);
    files.push({ file: f.file, bytes: f.bytes });
  }
  return files;
}

// ---------------- 输出计划 ----------------
function printPlan(plan, a) {
  const shown = JSON.stringify({ channel: plan.channel, op: plan.op, endpoint: plan.endpoint, params: plan.body }, (k, v) => (typeof v === 'string' && v.startsWith('data:') ? v.slice(0, 40) + `…(${v.length}b)` : v), 1);
  ok(`📤 ${plan.channel}:${plan.op} → ${plan.endpoint}`);
  ok(`   参数: ${Object.keys(plan.body).join(', ')}`);
  if (plan.est != null) {
    const pr = plan.chCfg.price ?? {};
    const warn = pr.confidence === 'low' ? ` · ⚠️ 价格待校准（${pr.note ?? '见 reference/params.md'}）` : '';
    ok(`💳 估算 $${plan.est.toFixed(3)}（${pr.kind ?? 'per_image'}；账面口径，实扣以控制台为准）${warn}`);
  }
  if (a.dryRun) ok('🧪 DRY RUN 请求体:\n' + shown);
}


// ---------------- 帮助 / 目录 / 报表 ----------------
function authEnvText(channel) {
  const p = REG.providers[channel];
  const names = Array.isArray(p?.auth_env) ? p.auth_env : [p?.auth_env].filter(Boolean);
  return names.join(' / ') + (p?.auth_file ? `（或 ${p.auth_file}）` : '');
}
function printHelp() {
  const models = Object.keys(REG.models);
  console.log(`image-forge gen-image v2 — 多通道生图/编辑（${REG.schema_version ? 'registry v' + REG.schema_version : 'registry'}）

必选:
  --model <${models.join('|')}>   模型别名
  --prompt "<文本>"              提示词（--resume 时可不填）
  --image <路径>                 编辑输入图（cwd 内相对路径，可重复；自动切到 edit 操作）
  --mask <路径|URL>              局部重绘遮罩（仅支持 mask_url 的端点，如 gpt2/flare 的 fal edit；URL 原样透传）

通道/操作:
  --provider <${Object.keys(REG.providers).join('|')}>  默认 ${REG.default_provider}；失败可按 --fallback 切通道
  --op <t2i|edit>                操作（默认：有 --image→edit，否则 t2i）
  --no-fallback                  禁止自动切通道

参数（按端点支持自动路由；不支持会报错并列出可用参数）:
  --size WxH | 枚举              --aspect R      --resolution 档
  --quality 档                   --format F      --background B
  --compression N                --seed N        --n 数量
  --param k=v                   任意端点参数（可重复；键名用 --list 查）
  --advanced-json <文件>         合并任意 JSON（cwd 内相对路径，仍按 schema 校验）
  --allow-unknown               放行规格外参数（危险，schema 会静默忽略）
  --upload                      显式开启：Replicate >1MB 输入图走 Files API 上传（默认不上传；dry-run 不联网）

其他:
  --dry-run                     只组装+校验+估价，不提交、不需要 key
  --list [--describe 文本]       机器可读目录（模型×通道×操作×参数×价格）
  --report                       本机账本报表
  --resume <id>                  重取任务（fal request_id / replicate prediction_id；不重复扣费）
  --cancel <id>                  取消任务（fal request_id / replicate prediction_id；ID 可从账本推断 model/通道/操作）
  --timeout <秒>                 轮询超时（默认 600）
  --force                        忽略本地月预算拦截
  --overwrite                    允许覆盖已存在的输出文件（默认拒绝）

路径: 输入/输出一律相对当前工作目录（cwd），不接受绝对路径、.. 或软链

鉴权: fal → FAL_KEY；replicate → REPLICATE_API_TOKEN 或 providers/token.txt`);
}
function printCatalog(describe) {
  const catalog = Object.fromEntries(Object.entries(REG.models).map(([alias, m]) => [alias, {
    vendor: m.vendor, model: m.model, best_for: m.best_for,
    edit_ssim_verified: m.edit_ssim_verified, best_edit_channel: m.best_edit_channel,
    pick: m.pick,
    channels: Object.fromEntries(Object.entries(m.channels).map(([ch, c]) => [ch, {
      priority: c.priority,
      price: c.price,
      ops: Object.fromEntries(Object.entries(c.ops).map(([op, oc]) => [op, {
        endpoint: oc.path ?? oc.slug, official: oc.official ?? null, version: oc.version ?? null,
        schema: oc.schema?.status ?? 'unknown',
        inputs: oc.inputs,
        params: oc.params,
      }])),
    }])),
  }]));
  console.log(JSON.stringify({
    describe: describe ?? null,
    generated_from: 'models.json',
    default_provider: REG.default_provider,
    howto: '按本目录选择通道/操作/参数：params[*].enum 是合法值，default 是服务端默认；required=true 且无 default 的字段必须用 --param 传。参数名=通道字段名，直接用 --param k=v。',
    models: catalog,
  }, null, 1));
}
function report() {
  if (!existsSync(LOG)) { console.log('暂无生图记录（scripts/gen-log.jsonl 尚未生成）'); return; }
  const rows = readFileSync(LOG, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));
  let sum = 0, actualSum = 0, actualN = 0, estSum = 0, estN = 0;
  for (const r of rows) {
    const actual = r.actual_usd != null;
    const cost = actual ? r.actual_usd : r.est_usd ?? 0;
    sum += cost;
    if (actual) { actualSum += cost; actualN++; } else { estSum += cost; estN++; }
    console.log(`${(r.ts || '').slice(0, 16).replace('T', ' ')}  ${String(r.model).padEnd(8)} ${(r.channel ?? 'fal').padEnd(9)} ${(r.op ?? 't2i').padEnd(4)}  $${cost.toFixed(actual ? 4 : 3)}${actual ? ' (实扣)' : ''}  ${Array.isArray(r.out) ? r.out[0] : r.out ?? ''}`);
  }
  const parts = [];
  if (actualN) parts.push(`实扣 $${actualSum.toFixed(4)}（${actualN} 次，provider usage.cost）`);
  if (estN) parts.push(`估算 $${estSum.toFixed(3)}（${estN} 次，仅供参考）`);
  console.log(`—— 共 ${rows.length} 次：${parts.join(' + ')} = 合计 $${sum.toFixed(4)}`);
}

// ---------------- 主流程 ----------------
const a = parseArgs(process.argv.slice(2));
if (a.help) { printHelp(); process.exit(0); }
if (a.list) { printCatalog(a.describe); process.exit(0); }
if (a.report) { report(); process.exit(0); }
if (a.check) { const code = await runCheck(a); process.exit(code); }
// 早失败：--out 的路径边界（相对 cwd / 非软链）在任何网络请求前校验；是否覆盖已有文件在下载落盘时按最终扩展名再校验。
if (a.out) writeOutputPath(a.out, '--out 输出', true);

async function runCheck(a) {
  const channels = a.provider ? [a.provider] : Object.keys(REG.providers ?? {});
  console.log('🔍 渠道体检（零成本：只读探测，不提交任何任务）');
  let bad = 0;
  for (const ch of channels) {
    const prov = REG.providers?.[ch];
    if (!prov) { console.log(`  ✗ ${ch}: 未在 models.json providers 注册`); bad++; continue; }
    const key = resolveKey(ch);
    const src = keySource(ch);
    if (!key) { console.log(`  ✗ ${ch}: 未找到密钥（${[].concat(prov.auth_env ?? []).join('/')} 或 ${[].concat(prov.auth_file ?? []).join('/')}；也可放 ~/.dsh/keys/${ch}）`); bad++; continue; }
    try {
      const probe = ch === 'fal' ? await probeFalAuth({ apiKey: key }) : await probeReplicateAuth({ apiKey: key });
      if (probe.ok) console.log(`  ✓ ${ch}: ${probe.detail}  (${src})`);
      else { bad++; console.log(`  ✗ ${ch}: ${probe.reason === 'invalid_key' ? '密钥无效' : probe.reason}${probe.detail ? ' — ' + probe.detail : ''}  (${src})`); }
    } catch (e) {
      bad++;
      console.log(`  ✗ ${ch}: 探测失败（可能是网络）— ${e.message.slice(0, 120)}  (${src})`);
    }
  }
  console.log(bad ? `\n❌ ${bad} 个渠道不可用` : '\n✅ 全部渠道可用（可以放心批量生成）');
  return bad ? 2 : 0;
}

async function main() {
  // --resume/--cancel 时允许从账本反查 model/通道/操作（账本含 task_id）
  if (a.resume || a.cancel) {
    const rec = findLogById(a.resume ?? a.cancel);
    if (rec) {
      if (!a.model && rec.model) a.model = rec.model;
      if (!a.provider && rec.channel) a.provider = rec.channel;
      if (!a.op && rec.op) a.op = rec.op;
    }
  }
  if (!a.model) usageDie('缺少 --model（或提供账本中存在的 task_id 以便 --resume/--cancel 自动推断）');
  const { model, op, primary, candidates } = resolveTargets(a);
  if (a.cancel) {
    const channel = a.provider ?? primary;
    const chCfg = model.channels[channel];
    if (!chCfg) usageDie(`模型 ${a.model} 未接入通道 ${channel}`);
    const opKey = (a.op && chCfg.ops[a.op]) ? a.op : Object.keys(chCfg.ops)[0];
    const oc = chCfg.ops[opKey];
    const key = resolveKey(channel);
    if (!key) die(`缺少鉴权：${authEnvText(channel)}`);
    const provider = await loadProvider(channel);
    const res = channel === 'fal'
      ? await provider.cancel({ request_id: a.cancel, endpoint: oc.path, apiKey: key })
      : await provider.cancel(a.cancel, key);
    if (res?.already_completed) ok(`ℹ️ ${a.cancel} 已完成/不可取消（${channel}，HTTP ${res.status}）`);
    else ok(`✅ 已请求取消 ${a.cancel}（${channel}:${opKey}）`);
    return;
  }
  if (a.resume) {
    const plan = await buildPlan({ model, op, channel: primary, a });
    return finish(await resumePlan(plan, a, Date.now()), plan, a, Date.now());
  }

  // 预算门（按主通道估算）
  const primaryPlan = await buildPlan({ model, op, channel: primary, a });
  const blocked = budgetBlocked(primaryPlan.est);
  if (blocked && !a.force) die(`[BLOCKED:BUDGET] ⛔ 本月已花 $${blocked.spent.toFixed(2)} / $${blocked.limit}，这一发估算 $${blocked.est.toFixed(2)} 会超预算 —— 继续须用户明示同意（或 --force）`);
  if (a.dryRun) { printPlan(primaryPlan, a); return; }

  const started = Date.now();
  let plan = primaryPlan, result = null, lastErr = null;
  for (let idx = 0; idx < candidates.length; idx++) {
    const ch = candidates[idx];
    try {
      plan = ch === primary ? primaryPlan : await buildPlan({ model, op, channel: ch, a });
      const key = resolveKey(ch);
      if (!key) { const e = new Error(`缺少鉴权：${ch} 需要 ${authEnvText(ch)}`); e.retryable = true; e.phase = 'submit'; e.status = 401; throw e; }
      printPlan(plan, a);
      const provider = await loadProvider(ch);
      if (ch === 'fal') {
        result = await provider.generate({ endpoint: plan.endpoint, body: plan.body, apiKey: key, timeoutMs: a.timeout, onLog: (m) => console.log('  ' + m) });
      } else {
        result = await provider.generate({ slug: plan.endpoint, official: plan.official, version: plan.version, input: plan.body, apiKey: key, timeoutMs: a.timeout, onLog: (m) => console.log('  ' + m) });
      }
      lastErr = null;
      break;
    } catch (e) {
      lastErr = e;
      const canSwitch = a.fallback && e.retryable && idx < candidates.length - 1;
      if (!canSwitch) break;
      console.error(`⚠️ ${ch} 提交失败（${e.status ?? '?'}）：${String(e.message).split('\n')[0]} → 切换通道 ${candidates[idx + 1]}`);
    }
  }
  if (!result) die(`生成失败（${plan.channel}:${plan.op}）：\n${lastErr?.message ?? '未知错误'}`);

  const files = await downloadAll(result.images, a.out ?? `samples/${Date.now()}.png`, a.n, a.overwrite);
  await finish({ result, files }, plan, a, started);
}

async function resumePlan(plan, a, t0) {
  const key = resolveKey(plan.channel);
  if (!key) die(`缺少鉴权：${plan.channel} 需要 ${authEnvText(plan.channel)}`);
  const provider = await loadProvider(plan.channel);
  const result = plan.channel === 'fal'
    ? await provider.resume({ request_id: a.resume, endpoint: plan.endpoint, apiKey: key, timeoutMs: a.timeout, onLog: (m) => console.log('  ' + m) })
    : await provider.resume({ prediction_id: a.resume, apiKey: key, timeoutMs: a.timeout, onLog: (m) => console.log('  ' + m) });
  const files = await downloadAll(result.images, a.out ?? `samples/${Date.now()}.png`, a.n, a.overwrite);
  return { result, files, t0 };
}

async function finish({ result, files, t0 }, plan, a, started) {
  const secs = ((Date.now() - (t0 || started || Date.now())) / 1000).toFixed(1);
  const n = files.length;
  const est = a.resume ? 0 : plan.est ?? 0;
  const primary = resolveTargets(a).primary;
  appendFileSync(LOG, JSON.stringify({
    ts: new Date().toISOString(), model: a.model, channel: plan.channel, op: plan.op, endpoint: plan.endpoint,
    task_id: result?.request_id ?? result?.prediction_id ?? undefined,
    actual_usd: result?.actual_cost_usd ?? null,
    n, params: Object.fromEntries(Object.entries(plan.body).map(([k, v]) => [k, typeof v === 'string' && v.startsWith('data:') ? `<data ${v.length}b>` : v])), secs: +secs, kb: Math.round(files.reduce((s, f) => s + f.bytes.length, 0) / 1024),
    out: files.map((f) => f.file), est_usd: est, fallback_from: plan.channel !== primary ? primary : undefined,
  }) + '\n');
  for (const f of files) ok(`✅ ${plan.channel}:${plan.op} ${secs}s ${(f.bytes.length / 1024).toFixed(0)}KB → ${f.file}`);
  const actual = result?.actual_cost_usd;
  ok(`📒 记账 ${actual != null ? `实扣 $${actual.toFixed(4)}（provider usage.cost）` : `est $${est.toFixed(3)}`} · 报表: node scripts/gen-image.mjs --report`);
}

main().catch((e) => { console.error("❌ " + String(e?.message ?? e)); process.exit(3); });
