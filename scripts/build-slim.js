// 从完整 teachers.json 生成精简首屏数据与详情文件。
// - teachers.slim.json：去掉论文/项目等大块内容，保留筛选排序所需字段（约 280KB gzip）
// - details.json：按教师 id 索引的大块详情，页面打开抽屉时才加载
// 用法：node scripts/build-slim.js [完整数据路径]
import fs from 'node:fs/promises';
import { statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FULL = path.resolve(ROOT, process.argv[2] || 'public/data/teachers.json');
const SLIM = path.resolve(ROOT, 'public/data/teachers.slim.json');
const DETAILS = path.resolve(ROOT, 'public/data/details.json');

// 首屏需要的轻量字段（与 public/app.js 的筛选/排序逻辑对应）
const KEEP_DETAIL = [
  'metrics', 'score', 'scoreParts', 'direction', 'honors',
  'selfStats', 'namedFundLevel', 'paperListCount', 'projectListCount', 'statPapers',
];
// 拆到 details.json 的大块内容
const BIG_DETAIL = [
  'papers', 'projects', 'intro', 'profile', 'panels',
  'enrollment', 'enrollText', 'students', 'username',
];

const data = JSON.parse(await fs.readFile(FULL, 'utf8'));
const teachers = data.teachers || [];
if (!teachers.length) throw new Error('teachers.json 为空，拒绝生成');

const slimTeachers = teachers.map((t) => {
  const src = t.detail || {};
  const det = {};
  for (const k of KEEP_DETAIL) if (src[k] !== undefined) det[k] = src[k];
  det.__slim = 1;
  return { ...t, detail: det };
});

const slim = { meta: { ...data.meta }, taxonomy: data.taxonomy, teachers: slimTeachers };
await fs.writeFile(SLIM, JSON.stringify(slim), 'utf8');

const big = {};
for (const t of teachers) {
  const src = t.detail || {};
  const o = {};
  for (const k of BIG_DETAIL) if (src[k] !== undefined) o[k] = src[k];
  big[t.id] = o;
}
await fs.writeFile(DETAILS, JSON.stringify(big), 'utf8');

const kb = (p) => (statSync(p).size / 1024).toFixed(0) + ' KB';
console.log(`[slim] ${teachers.length} 位教师 → slim ${kb(SLIM)} / details ${(statSync(DETAILS).size / 1048576).toFixed(2)} MB`);
