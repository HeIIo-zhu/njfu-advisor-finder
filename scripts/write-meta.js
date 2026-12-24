// 从 teachers.json 生成轻量 meta.json，供前端每 60 秒轮询判断是否有新数据。
// 用法：node scripts/write-meta.js [数据文件路径]
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FILE = path.resolve(ROOT, process.argv[2] || 'public/data/teachers.json');
const OUT = path.resolve(ROOT, 'public/data/meta.json');

const data = JSON.parse(await fs.readFile(FILE, 'utf8'));
const m = data.meta || {};
const meta = {
  generatedAt: m.generatedAt,
  source: m.source,
  totalListed: m.totalListed ?? (data.teachers || []).length,
  fetched: m.fetched ?? (data.teachers || []).length,
  withDetail: m.withDetail ?? false,
  elapsedSec: m.elapsedSec ?? null,
};

await fs.writeFile(OUT, JSON.stringify(meta, null, 2) + '\n', 'utf8');
console.log(`[meta] 已写入 ${OUT}：${JSON.stringify(meta)}`);
