#!/usr/bin/env node
/**
 * 离线校验（CI 用）：registry ↔ schema 一致、每条 model×channel×op 的 dry-run 合法、文档不自相矛盾。
 * 用法：node scripts/verify.mjs [-v]
 */
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..');
const REG = JSON.parse(readFileSync(join(ROOT, 'models.json'), 'utf8'));
const FAL = JSON.parse(readFileSync(join(ROOT, 'reference', 'fal-endpoint-schemas.json'), 'utf8'));
const REP = JSON.parse(readFileSync(join(ROOT, 'reference', 'replicate-schemas.json'), 'utf8')).models;
const VERBOSE = process.argv.includes('-v');
// 自建夹具（不依赖 /tmp 里别人留下的文件；无 ffmpeg 时跳过需要媒体输入的 dry-run）
function ensureFixturePng() {
  const dir = join(tmpdir(), 'image-forge-verify');
  const png = join(dir, 'input.png');
  if (existsSync(png)) return png;
  mkdirSync(dir, { recursive: true });
  const r = spawnSync('ffmpeg', ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'color=c=white:s=32x32', '-frames:v', '1', png], { encoding: 'utf8' });
  return r.status === 0 && existsSync(png) ? png : null;
}
const FIX_PNG = ensureFixturePng();
if (!FIX_PNG) console.error('ℹ️ 无 ffmpeg：跳过需要输入图的 edit dry-run（其余断言照常）');
let fails = 0, checks = 0;
const bad = (msg) => { fails++; console.error('✗ ' + msg); };
const good = (msg) => { checks++; if (VERBOSE) console.log('✓ ' + msg); };

// 1) 参数规格 ⊆ schema
for (const [alias, m] of Object.entries(REG.models)) {
  for (const [ch, cfg] of Object.entries(m.channels)) {
    for (const [op, oc] of Object.entries(cfg.ops)) {
      const inputFields = Object.values(oc.inputs ?? {}).map((x) => x.field);
      if (ch === 'fal' && oc.schema?.status === 'archived') {
        const e = Object.values(FAL).find((x) => x.path === (oc.schema.path ?? oc.path));
        if (!e) bad(`${alias}/fal/${op}: schema 存档找不到 path ${oc.schema.path ?? oc.path}`);
        else {
          if (oc.schema.path && oc.schema.path !== oc.path) console.error(`⚠️ ${alias}/fal/${op}: 存档 path(${oc.schema.path}) 与调用 path(${oc.path}) 不同——参数规格按同族端点存档推断，建议重新 harvest 核实`);
          for (const k of Object.keys(oc.params)) if (!(k in (e.properties ?? {}))) bad(`${alias}/fal/${op}: 参数 ${k} 不在 schema`);
          for (const k of e.required ?? []) if (!inputFields.includes(k) && !(k in oc.params)) bad(`${alias}/fal/${op}: schema 必填 ${k} 既不是输入也不在参数表`);
          good(`${alias}/fal/${op}: schema 一致`);
        }
      }
      if (ch === 'replicate') {
        const slug = oc.slug; const rm = REP[slug];
        if (!rm || rm.error) bad(`${alias}/replicate/${op}: 采集数据缺失 ${slug}`);
        else {
          for (const k of Object.keys(oc.params)) if (!(k in rm.input.properties)) bad(`${alias}/replicate/${op}: 参数 ${k} 不在采集 schema`);
          for (const k of rm.input.required ?? []) if (!inputFields.includes(k) && !(k in oc.params)) bad(`${alias}/replicate/${op}: 必填 ${k} 未覆盖`);
          good(`${alias}/replicate/${op}: schema 一致`);
        }
      }
      // 价格
      const tiers = cfg.price?.tiers ?? [];
      if (!tiers.length) bad(`${alias}/${ch}: 无价格档`);
      for (const t of tiers) if (!Number.isFinite(t.usd)) bad(`${alias}/${ch}/${op}: 价格档非法 ${JSON.stringify(t)}`);
    }
  }
}

// 2) dry-run 矩阵（不需要 key）
function sample(opCfg, key) {
  const sp = opCfg.params[key];
  if (sp?.enum) return String(sp.enum[0]);
  if (sp?.type === 'integer' || sp?.type === 'number') return '1';
  if (sp?.type === 'boolean') return 'false';
  return 'x';
}
for (const [alias, m] of Object.entries(REG.models)) {
  for (const [ch, cfg] of Object.entries(m.channels)) {
    for (const [op, oc] of Object.entries(cfg.ops)) {
      const args = ['scripts/gen-image.mjs', '--model', alias, '--provider', ch, '--op', op, '--dry-run'];
      if (oc.inputs?.prompt) args.push('--prompt', 'verify prompt');
      if (oc.inputs?.images) { if (!FIX_PNG) { good(`${alias}/${ch}/${op} dry-run(跳过媒体输入)`); continue; } args.push('--image', FIX_PNG); }
      for (const [k, sp] of Object.entries(oc.params)) if (sp.required && sp.default === undefined) args.push('--param', `${k}=${sample(oc, k)}`);
      const r = spawnSync(process.execPath, args, { cwd: ROOT, encoding: 'utf8' });
      if (r.status !== 0) bad(`${alias}/${ch}/${op} dry-run 失败: ${(r.stderr || r.stdout).trim().split('\n').slice(0, 2).join(' | ')}`);
      else good(`${alias}/${ch}/${op} dry-run`);
    }
  }
}

// 3) 文档卫生
const docs = ['SKILL.md', 'README.md', ...['reference/channels.md','reference/params.md','reference/endpoints.md'].map((x) => x)];
const text = docs.filter((f) => existsSync(join(ROOT, f))).map((f) => readFileSync(join(ROOT, f), 'utf8')).join('\n');
for (const badStr of ['flux-schnell', 'EDIT_MAP', 'MODEL_IDS', 'gen-image.js', 'cutout.js', '_template.mjs']) if (text.includes(badStr)) bad(`文档仍含过期引用: ${badStr}`);
good('文档卫生');

console.log(`\n${fails ? '❌' : '✅'} verify: ${checks} 项通过, ${fails} 项失败`);
process.exit(fails ? 2 : 0);
