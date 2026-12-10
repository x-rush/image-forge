#!/usr/bin/env node
/**
 * 用 fal 存档同步 models.json（params/required/schema 状态/价格）— 实现在 lib/forge-core.mjs（syncFalRegistry）
 * 用法：node sync-registry.mjs [--dry]
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { syncFalRegistry } from '../lib/forge-core.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..');
const REG = JSON.parse(readFileSync(join(ROOT, 'models.json'), 'utf8'));
const ARCHIVE_FILE = REG.models ? 'fal-endpoint-schemas.json' : 'endpoint-schemas.json';
const ARCHIVE = JSON.parse(readFileSync(join(ROOT, 'reference', ARCHIVE_FILE), 'utf8'));
const DRY = process.argv.includes('--dry');
const { ops } = syncFalRegistry(REG, ARCHIVE);
if (!DRY) writeFileSync(join(ROOT, 'models.json'), JSON.stringify(REG, null, 2) + '\n');
console.log(`同步 ${ops} 个 fal 操作；价格来源：${Object.entries(REG.models ?? REG.video_models).map(([a, m]) => `${a}=${m.channels?.fal?.price?.source}/${m.channels?.fal?.price?.confidence}`).join(' · ')}`);
