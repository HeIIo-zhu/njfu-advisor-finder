// 校验抓取结果是否完整可用；不通过时以非 0 退出，阻止覆盖线上数据。
// 用法：node scripts/verify-data.js [待校验文件路径]
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FILE = path.resolve(ROOT, process.argv[2] || 'public/data/teachers.json');
const MIN_TEACHERS = 2000; // 南京林业大学约 2539 人，低于此值视为抓取不完整
const MIN_OFFICIAL_URL_RATIO = 0.95;

const fail = (msg) => {
  console.error(`[verify] ✗ ${msg}`);
  process.exit(1);
};

let raw;
try {
  raw = await fs.readFile(FILE, 'utf8');
} catch (e) {
  fail(`无法读取 ${FILE}：${e.message}`);
}

let data;
try {
  data = JSON.parse(raw);
} catch (e) {
  fail(`JSON 解析失败：${e.message}`);
}

const list = data.teachers;
if (!Array.isArray(list)) fail('缺少 teachers 数组');
if (list.length < MIN_TEACHERS) fail(`仅 ${list.length} 位教师（要求 ≥ ${MIN_TEACHERS}），疑似抓取不完整`);
if (!data.meta || !data.meta.generatedAt) fail('缺少 meta.generatedAt');
if (Number.isNaN(new Date(data.meta.generatedAt).getTime())) fail('meta.generatedAt 不是有效时间');

const official = list.filter((t) => (t.url || '').includes('teacher.njfu.edu.cn')).length;
if (official / list.length < MIN_OFFICIAL_URL_RATIO) {
  fail(`官方主页链接比例异常：${official}/${list.length}`);
}

const named = list.filter((t) => t.name && String(t.name).trim()).length;
if (named / list.length < 0.95) fail('姓名字段大面积缺失');

let badScore = 0;
let withDetail = 0;
for (const t of list) {
  const s = t.score ?? t.totalScore;
  if (s != null && (typeof s !== 'number' || s < 0 || s > 100)) badScore++;
  if (t.detail) withDetail++;
}
if (badScore > 0) fail(`${badScore} 条记录的分数越界`);

console.log(`[verify] ✓ 通过：${list.length} 位教师，官方链接 ${official}，` +
  `含详情 ${withDetail}，生成于 ${data.meta.generatedAt}`);
