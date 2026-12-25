/**
 * 路径边界（SkillHub 审核 S2）：
 * 用户输入的文件路径一律限定在当前工作目录（cwd）内：
 *   - 只接受相对路径，拒绝绝对路径
 *   - 拒绝任何 ".." 段
 *   - 拒绝经过或指向软链的路径
 *   - 写入：目标已存在时必须显式 --overwrite；拒绝覆盖软链/目录
 * 所有错误都抛 PathError，调用方用中文说明并 exit 2。
 */
import { lstatSync, realpathSync } from 'node:fs';
import { resolve, relative, isAbsolute, sep } from 'node:path';

export class PathError extends Error {
  constructor(message) { super(message); this.name = 'PathError'; }
}

function assertRelative(p, label) {
  if (typeof p !== 'string' || !p.trim()) throw new PathError(`${label}为空`);
  if (/\0/.test(p)) throw new PathError(`${label}含非法字符`);
  if (isAbsolute(p)) throw new PathError(`${label}必须是相对当前工作目录的路径，不能是绝对路径（收到 ${p}）；请先 cd 到目标目录再运行`);
  if (p.split(/[\\/]+/).includes('..')) throw new PathError(`${label}禁止 .. 段（收到 ${p}）；请使用当前工作目录内的相对路径`);
}

/** 校验用户给的读路径；返回绝对路径。 */
export function safeReadPath(p, label = '输入路径') {
  assertRelative(p, label);
  let root;
  try { root = realpathSync(process.cwd()); } catch { root = process.cwd(); }
  const full = resolve(process.cwd(), p);
  const rel = relative(process.cwd(), full);
  if (rel === '' || rel.startsWith('..') || isAbsolute(rel)) throw new PathError(`${label}越出当前工作目录（收到 ${p}）`);
  const parts = rel.split(sep).filter(Boolean);
  let cur = process.cwd();
  for (let i = 0; i < parts.length; i++) {
    cur = resolve(cur, parts[i]);
    let st;
    try { st = lstatSync(cur); } catch (e) {
      if (e.code === 'ENOENT') throw new PathError(`${label}不存在：${p}`);
      throw new PathError(`${label}无法访问（${e.code}）：${p}`);
    }
    if (st.isSymbolicLink()) throw new PathError(`${label}不能是软链，也不能经过软链：${p}`);
    if (i < parts.length - 1 && !st.isDirectory()) throw new PathError(`${label}所在目录不是文件夹：${p}`);
  }
  let st;
  try { st = lstatSync(full); } catch { throw new PathError(`${label}不存在：${p}`); }
  if (!st.isFile()) throw new PathError(`${label}不是普通文件：${p}`);
  // 真实路径必须仍在 cwd 下（防止挂载点/软链逃逸）
  try {
    const real = realpathSync(full);
    const relReal = relative(root, real);
    if (relReal.startsWith('..') || isAbsolute(relReal)) throw new PathError(`${label}越出当前工作目录：${p}`);
  } catch (e) {
    if (e instanceof PathError) throw e;
  }
  return full;
}

/** 校验用户给的写路径；返回绝对路径。existing 存在且 overwrite=false 时抛错。 */
export function safeWritePath(p, { label = '输出路径', overwrite = false } = {}) {
  assertRelative(p, label);
  const full = resolve(process.cwd(), p);
  const rel = relative(process.cwd(), full);
  if (rel === '' || rel.startsWith('..') || isAbsolute(rel)) throw new PathError(`${label}越出当前工作目录（收到 ${p}）`);
  const parts = rel.split(sep).filter(Boolean);
  let cur = process.cwd();
  for (let i = 0; i < parts.length; i++) {
    cur = resolve(cur, parts[i]);
    let st;
    try { st = lstatSync(cur); } catch (e) {
      if (e.code === 'ENOENT') break;
      throw new PathError(`${label}无法访问（${e.code}）：${p}`);
    }
    if (st.isSymbolicLink()) throw new PathError(`${label}不能是软链，也不能经过软链：${p}`);
    if (i < parts.length - 1 && !st.isDirectory()) throw new PathError(`${label}所在目录不是文件夹：${p}`);
    if (i === parts.length - 1) {
      if (st.isDirectory()) throw new PathError(`${label}是目录，不能覆盖：${p}`);
      if (st.isSymbolicLink()) throw new PathError(`${label}是软链，拒绝覆盖：${p}`);
      if (!overwrite) throw new PathError(`${label}已存在：${p}；确需覆盖请加 --overwrite`);
    }
  }
  return full;
}
