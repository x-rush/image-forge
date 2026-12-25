#!/usr/bin/env node
/**
 * 离线校验（CI 用）：registry ↔ schema 一致、每条 model×channel×op 的 dry-run 合法、文档不自相矛盾。
 * 用法：node scripts/verify.mjs [-v]
 */
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, relative } from 'node:path';
import { spawnSync } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..');
const REG = JSON.parse(readFileSync(join(ROOT, 'models.json'), 'utf8'));
const FAL = JSON.parse(readFileSync(join(ROOT, 'reference', 'fal-endpoint-schemas.json'), 'utf8'));
const REP = JSON.parse(readFileSync(join(ROOT, 'reference', 'replicate-schemas.json'), 'utf8')).models;
const VERBOSE = process.argv.includes('-v');
// 自建夹具（不依赖 /tmp 里别人留下的文件；无 ffmpeg 时跳过需要媒体输入的 dry-run）
function ensureFixturePng() {
  // 夹具放在 skill 目录内（.verify-tmp/），这样 --image 是 cwd 内的相对路径，符合 CLI 的路径边界规则。
  const dir = join(ROOT, '.verify-tmp');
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

// 1) vendored core 完整性 + registry↔schema 一致性（核心逻辑复用 lib/forge-core.mjs）
import { createHash } from 'node:crypto';
import { checkRegistryAgainstSchemas } from '../lib/forge-core.mjs';
const CORE = join(ROOT, 'lib', 'forge-core.mjs');
const LOCK = join(ROOT, 'lib', 'forge-core.sha256');
if (!existsSync(CORE) || !existsSync(LOCK)) bad('缺少 lib/forge-core.mjs 或 sha256 锁（运行 scripts/sync-core.mjs）');
else {
  const sha = createHash('sha256').update(readFileSync(CORE)).digest('hex');
  const lock = readFileSync(LOCK, 'utf8').trim();
  if (sha !== lock) bad(`lib/forge-core.mjs 与 sha256 锁不一致（${sha.slice(0, 12)} ≠ ${lock.slice(0, 12)}）——运行 scripts/sync-core.mjs`);
  else good('vendored forge-core sha256 一致');
}
const chk = checkRegistryAgainstSchemas({ REG, FAL, REP, modelsKey: 'models', label: 'image-forge' });
for (const f of chk.fails) bad(f);
if (!chk.fails.length) { checks += chk.checked; good(`registry ↔ schema ↔ 价格档一致（${chk.checked} 个操作）`); }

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
      if (oc.inputs?.images) { if (!FIX_PNG) { good(`${alias}/${ch}/${op} dry-run(跳过媒体输入)`); continue; } args.push('--image', relative(ROOT, FIX_PNG)); }
      for (const [k, sp] of Object.entries(oc.params)) if (sp.required && sp.default === undefined) args.push('--param', `${k}=${sample(oc, k)}`);
      const r = spawnSync(process.execPath, args, { cwd: ROOT, encoding: 'utf8' });
      if (r.status !== 0) bad(`${alias}/${ch}/${op} dry-run 失败: ${(r.stderr || r.stdout).trim().split('\n').slice(0, 2).join(' | ')}`);
      else good(`${alias}/${ch}/${op} dry-run`);
    }
  }
}

// 2b) --check 体检（离线可测：不给 key 应报不可用并退出 2）
const NOKEY_ENV = { PATH: process.env.PATH, HOME: '/nonexistent-home-for-verify' };
const doctor = spawnSync(process.execPath, ['scripts/gen-image.mjs', '--check'], { cwd: ROOT, encoding: 'utf8', env: NOKEY_ENV });
if (doctor.status !== 2) bad(`--check 无密钥时应退出 2（实际 ${doctor.status}）`);
else good('--check 无密钥退出 2');
for (const ch of Object.keys(REG.providers ?? {})) {
  const out = spawnSync(process.execPath, ['scripts/gen-image.mjs', '--check', '--provider', ch], { cwd: ROOT, encoding: 'utf8', env: NOKEY_ENV });
  if (!/未找到密钥|密钥无效/.test(out.stdout + out.stderr)) bad(`--check --provider ${ch} 未报缺密钥`);
}
good('--check 覆盖全部渠道');

// 2c) README 引用的演示资产必须存在（避免 README 挂空图）
for (const f of ['README.md', 'README.zh.md']) {
  if (!existsSync(join(ROOT, f))) continue;
  const t = readFileSync(join(ROOT, f), 'utf8');
  for (const m of t.matchAll(/src="(docs\/assets\/[^"]+)"/g)) {
    if (!existsSync(join(ROOT, m[1]))) bad(`${f} 引用了不存在的资产 ${m[1]}`);
    else good(`${f} 资产 ${m[1]}`);
  }
}

// 3) 文档卫生
const docs = ['SKILL.md', 'README.md', 'README.zh.md', ...['reference/channels.md','reference/params.md','reference/endpoints.md'].map((x) => x)];
const text = docs.filter((f) => existsSync(join(ROOT, f))).map((f) => readFileSync(join(ROOT, f), 'utf8')).join('\n');
for (const badStr of ['flux-schnell', 'EDIT_MAP', 'MODEL_IDS', 'gen-image.js', 'cutout.js', '_template.mjs']) if (text.includes(badStr)) bad(`文档仍含过期引用: ${badStr}`);
good('文档卫生');

try { rmSync(join(ROOT, '.verify-tmp'), { recursive: true, force: true }); } catch {}
console.log(`\n${fails ? '❌' : '✅'} verify: ${checks} 项通过, ${fails} 项失败`);
process.exit(fails ? 2 : 0);
