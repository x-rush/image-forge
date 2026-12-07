#!/usr/bin/env node
/**
 * 用 fal 存档 + 价格文本同步 models.json：
 *  - 参数规格（type/enum/default/required/desc）按存档刷新
 *  - schema 状态/path/来源刷新（404 → 恢复）
 *  - 价格：解析 fal 目录价文本，更新 tiers；token 计费 / 无法解析 → 保留旧价并标 confidence=low + pricing_text
 * 用法：node sync-registry.mjs [--dry]
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..');
const REG = JSON.parse(readFileSync(join(ROOT, 'models.json'), 'utf8'));
const MODELS_KEY = REG.models ? 'models' : 'video_models';
const MODELS = REG[MODELS_KEY];
const ARCHIVE_FILE = REG.models ? 'fal-endpoint-schemas.json' : 'endpoint-schemas.json';
const ARCHIVE = JSON.parse(readFileSync(join(ROOT, 'reference', ARCHIVE_FILE), 'utf8'));
const DRY = process.argv.includes('--dry');

function findEntry(path) { return Object.values(ARCHIVE).find((e) => e.path === path); }

// ---------- 价格文本解析 ----------
const RES_ORDER = ['360p', '480p', '480P', '720p', '768p', '768P', '1080p', '1080P', '2K', '4K'];
function normRes(r) { return canonicalRes(r); }
function parsePerSecond(text) {
  let clean = String(text).replace(/\*\*/g, '').replace(/\n/g, ' ').replace(/\s+/g, ' ');
  // 去掉示例句（"For example..."/"5-second clip costs..."），避免与正价档混淆
  clean = clean.replace(/(?:for example|example:)[^.]*\./gi, ' ').replace(/(?:a|an) [0-9.]+-?s(?:econd)? (?:clip|video)[^.]*\./gi, ' ');
  // 去掉 token / 千 token 价
  clean = clean.replace(/\$[0-9.]+[^.]{0,20}(?:per|\/) *(?:1M|1000|million|tokens?)[^.]*\.?/gi, ' ');
  const RES = '(360p|480p|480P|720p|768p|768P|1080p|1080P|2K|4K)';
  const cand = [];
  for (const m of clean.matchAll(new RegExp(`\\$([0-9]+(?:\\.[0-9]+)?)[^$]{0,40}?${RES}`, 'g'))) {
    cand.push({ idx: m.index, res: m[2], usd: Number(m[1]) });
  }
  for (const m of clean.matchAll(new RegExp(`${RES}[^$]{0,60}?\\$([0-9]+(?:\\.[0-9]+)?)`, 'g'))) {
    cand.push({ idx: m.index, res: m[1], usd: Number(m[2]) });
  }
  if (cand.length < 2) return null;
  // 每个分辨率只取最早出现的一次（正价档通常先于示例）
  cand.sort((a, b) => a.idx - b.idx);
  const first = new Map();
  for (const c of cand) {
    const key = canonicalRes(c.res);
    if (!first.has(key) && c.usd > 0) first.set(key, c.usd);
  }
  return first.size >= 2 ? [...first.entries()].map(([res, usd]) => ({ res, usd })) : null;
}
function canonicalRes(r) {
  const s = String(r).toLowerCase();
  if (s === '2k') return '2k'; if (s === '4k') return '4k';
  return s; // 360p/480p/720p/768p/1080p
}
function parsePerImage(text) {
  const clean = String(text).replace(/\*\*/g, '').replace(/\s+/g, ' ');
  const m = clean.match(/\$([0-9]+(?:\.[0-9]+)?)\s*(?:per|\/) (?:output )?image/i);
  if (m) return { usd: Number(m[1]) };
  // 质量档："$0.04 (low) or $0.06 (medium) per image"
  const q = [...clean.matchAll(/\$([0-9.]+) ?\(([a-z]+)\)/g)].map((x) => ({ usd: Number(x[1]), quality: x[2] }));
  if (q.length >= 2) return { tiers: q };
  return null;
}
function parseImageGrid(text) {
  const clean = String(text).replace(/\*\*/g, '').replace(/\n/g, ' ');
  const resRe = /(?:for|at)\s*(1K|2K|4K)\b/gi;
  const out = [];
  let m; const marks = [];
  while ((m = resRe.exec(clean))) marks.push({ idx: m.index, end: resRe.lastIndex, res: m[1] });
  if (marks.length < 1) return null;
  for (let i = 0; i < marks.length; i++) {
    // 价格通常出现在对应分辨率短语之前（"$0.04 (low) ... for 1K"）
    const segStart = i === 0 ? 0 : marks[i - 1].end;
    const seg = clean.slice(segStart, marks[i].idx);
    for (const q of seg.matchAll(/\$([0-9]+(?:\.[0-9]+)?) ?\(([a-z]+)\)/gi)) {
      out.push({ criteria: { quality: q[2].toLowerCase(), resolution: marks[i].res }, usd: Number(q[1]) });
    }
  }
  return out.length >= 2 ? out : null;
}
function promoInfo(text) {
  const clean = String(text).replace(/\*\*/g, '').replace(/\s+/g, ' ');
  const through = clean.match(/Through ([A-Z][a-z]+ [0-9]{1,2}, [0-9]{4})/i);
  const pct = clean.match(/([0-9]{1,2})% (?:off|promotional discount)/i) ?? clean.match(/the ([0-9]{1,2})% promotional/i);
  if (!through || !pct) return null;
  return { endsAt: new Date(through[1]), pct: Number(pct[1]) };
}
function isTokenPricing(text) {
  return /tokens? ?\(per 1M\)|token consumption|per 1M tokens|input tokens|output tokens/i.test(String(text));
}
function calibrateModelPrice(texts, oldPrice) {
  const notes = [];
  const tokenText = texts.find(isTokenPricing);
  if (tokenText) return { price: { ...oldPrice, kind: oldPrice?.kind ?? 'per_image', pricing_text: tokenText, confidence: 'low', note: 'token 计费：目录未给按张/按秒价，估价仅作历史参考，实扣以账单为准' }, source: 'token' };
  // 优先用未含促销的文本（能拿到全价）
  const cleanTexts = texts.filter((t) => !promoInfo(t));
  const candidate = cleanTexts.find((t) => parsePerSecond(t)) ?? texts.find((t) => parsePerSecond(t));
  const promo = candidate ? promoInfo(candidate) : null;
  let pairs = candidate ? parsePerSecond(candidate) : null;
  if (pairs) {
    let promoApplied = false;
    if (promo && promo.endsAt.getTime() < Date.now()) {
      pairs = pairs.map((p) => ({ res: p.res, usd: Math.round((p.usd / (1 - promo.pct / 100)) * 10000) / 10000 }));
      promoApplied = true;
      notes.push(`目录促销（${promo.pct}% off）已于 ${promo.endsAt.toISOString().slice(0, 10)} 到期，已反推全价`);
    }
    const tiers = pairs.map((p) => ({ criteria: { resolution: normRes(p.res) }, usd: p.usd }));
    return { price: { kind: 'per_second', tiers, pricing_text: candidate, ...(promoApplied ? { note: notes.join('；') } : {}), confidence: promoApplied ? 'medium' : 'high' }, source: 'catalog' };
  }
  // 质量×分辨率二维定价（如 grok2）
  const gridText = texts.find((t) => { const c = String(t).replace(/\*\*/g, ''); return /\$[0-9.]+ ?\((?:low|medium|high|xhigh|max)\)/i.test(c) && /(1K|2K|4K)/i.test(c); });
  if (gridText) {
    const grid = parseImageGrid(gridText);
    if (grid) return { price: { kind: 'per_image', tiers: grid, pricing_text: gridText, confidence: 'high' }, source: 'catalog' };
  }
  if (gridText) return { price: { ...oldPrice, pricing_text: gridText, confidence: 'low', note: '质量×分辨率二维定价：保留历史档，需按目录文本校准' }, source: 'catalog' };
  const img = texts.map(parsePerImage).find(Boolean);
  if (img) {
    const tiers = img.tiers
      ? img.tiers.map((q) => ({ criteria: { quality: q.quality }, usd: q.usd }))
      : [{ criteria: {}, usd: img.usd }];
    return { price: { kind: 'per_image', tiers, pricing_text: texts.find((t) => parsePerImage(t)), confidence: 'high' }, source: 'catalog' };
  }
  return { price: { ...oldPrice, pricing_text: texts[0] ?? oldPrice?.pricing_text, confidence: 'low', note: '目录价文本无法自动解析，需人工校准' }, source: 'unparsed' };
}

// ---------- 同步 ----------
const seenKeys = new Set();
for (const [alias, m] of Object.entries(MODELS)) {
  const fal = m.channels?.fal;
  if (!fal?.ops) continue;
  const texts = [];
  for (const [op, oc] of Object.entries(fal.ops)) {
    const e = findEntry(oc.path);
    if (!e || e.error) { oc.schema = { status: 'missing', source: 'fal-model-api', note: e?.error ?? '未采集到' }; continue; }
    const inputFields = Object.values(oc.inputs ?? {}).map((x) => x.field);
    const params = {};
    for (const [k, p] of Object.entries(e.properties ?? {})) {
      if (inputFields.includes(k)) continue;
      params[k] = { ...p, ...(e.required?.includes(k) ? { required: true } : {}) };
    }
    oc.params = params;
    oc.schema = { status: 'archived', source: 'fal-model-api', path: e.path, required: e.required ?? [], harvested_at: e.harvested_at };
    if (e.pricing_text) texts.push(e.pricing_text);
    seenKeys.add(`${alias}-${op}`);
  }
  const calibration = calibrateModelPrice(texts, fal.price);
  fal.price = calibration.price;
  fal.price.verified_at = new Date().toISOString().slice(0, 10);
  fal.price.source = calibration.source;
}
REG._fal_harvested_at = new Date().toISOString();
if (!DRY) writeFileSync(join(ROOT, 'models.json'), JSON.stringify(REG, null, 2) + '\n');
console.log(`同步 ${seenKeys.size} 个 fal 操作；价格来源：${Object.entries(MODELS).map(([a, m]) => `${a}=${m.channels?.fal?.price?.source}/${m.channels?.fal?.price?.confidence}`).join(' · ')}`);
