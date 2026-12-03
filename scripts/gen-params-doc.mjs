#!/usr/bin/env node
// 从 models.json 生成 reference/params.md（参数总表）。改注册表后重跑：node scripts/gen-params-doc.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
const HERE = dirname(fileURLToPath(import.meta.url));
const REG = JSON.parse(readFileSync(join(HERE, '..', 'models.json'), 'utf8'));
const fam = (k) => { if (k === 'aspect_ratio') return '画幅'; if (k === 'resolution') return '分辨率'; if (k === 'quality') return '质量档'; if (k === 'output_format') return '输出格式'; if (k === 'background') return '背景'; if (k === 'output_compression') return '压缩'; if (k === 'seed') return '种子'; if (k === 'image_size') return '尺寸'; if (/num_images|number_of_images/.test(k)) return '数量'; if (/images|image_input/.test(k)) return '输入图'; if (/audio|video|pdf/.test(k)) return '多模态输入'; return '端点参数'; };
const cell = (sp) => {
  const bits = [];
  if (sp.type) bits.push(sp.type);
  if (sp.enum) bits.push('enum: ' + sp.enum.map((x) => JSON.stringify(x)).join(' / '));
  if (sp.default !== undefined) bits.push('默认 ' + JSON.stringify(sp.default));
  if (sp.required) bits.push('**必填**');
  return bits.join('<br>') || '—';
};
let md = `# 参数总表（由 \`scripts/gen-params-doc.mjs\` 从 models.json 生成，勿手改）\n\n`;
md += `> 口径：**参数名就是通道字段名**，CLI 用 \`--param k=v\` 直接传；常用参数另有专用旗标（--size/--aspect/--resolution/--quality/--format/--background/--compression/--seed/--n）。\n`;
md += `> 编辑操作默认只发 \`prompt + 输入图\`（实测多余参数会触发整幅重绘）；要传别的参数就显式给。\n\n`;
md += `约定：\`fal\` 为默认通道；\`replicate\` 为一等通道（同标准接入）。价格只作估算，实扣以各控制台为准。\n\n`;
for (const [alias, m] of Object.entries(REG.models)) {
  md += `## ${alias} — ${m.vendor} ${m.model}\n\n`;
  md += `**适用**：${m.best_for}\n`;
  if (m.edit_ssim_verified != null) md += `**编辑保真**：fal edit SSIM ${m.edit_ssim_verified}（best channel: ${m.best_edit_channel}）\n`;
  md += `\n`;
  for (const [ch, cfg] of Object.entries(m.channels)) {
    for (const [op, oc] of Object.entries(cfg.ops)) {
      const target = oc.path ?? oc.slug;
      md += `### ${ch} · ${op} → \`${target}\`${oc.schema?.status === 'missing' ? ' ⚠️ schema 未存档（参数以旧注册表为准，建议 harvest）' : ''}\n\n`;
      md += `| 参数 | 语义 | 规格 |\n|---|---|---|\n`;
      for (const [k, sp] of Object.entries(oc.params)) md += `| \`${k}\` | ${fam(k)} | ${cell(sp)} |\n`;
      const price = cfg.price;
      if (price?.kind === 'per_image') {
        md += `\n**价格**：${price.tiers?.map((t) => `${Object.keys(t.criteria ?? {}).length ? Object.entries(t.criteria).map(([k, v]) => `${k}=${v}`).join('&') : '基础'} $${t.usd}`).join(' · ') || '$?'}${price.multipliers ? ` · 倍率 ${JSON.stringify(price.multipliers)}` : ''}\n`;
      }
      md += `\n`;
    }
  }
}
md += `## 输入映射\n\n| 操作 | 通道 | 输入图字段 | 多图 |\n|---|---|---|---|\n`;
for (const [alias, m] of Object.entries(REG.models)) for (const [ch, cfg] of Object.entries(m.channels)) for (const [op, oc] of Object.entries(cfg.ops)) {
  const im = oc.inputs?.images;
  md += `| ${alias}/${op} | ${ch} | \`${im?.field ?? '—'}\` | ${im ? (im.list ? '是' : '否') : '—'} |\n`;
}
writeFileSync(join(HERE, '..', 'reference', 'params.md'), md);
console.log('写出 reference/params.md');
