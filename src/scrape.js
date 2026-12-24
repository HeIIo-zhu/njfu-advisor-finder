// 南京林业大学科研导师硬指标筛查器 · 数据抓取
// 用法：node src/scrape.js [--limit=50] [--detail] [--concurrency=8] [--out=public/data/teachers.json]
// 说明：名录来自 teacher.njfu.edu.cn 的检索接口（约 2539 人）；详情逐人抓主页并解析各栏目。

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  BASE,
  fetchAllTeachers,
  parseProfile,
  splitResearchSubsections,
  extractParagraphItems,
  htmlToText,
  httpGet,
} from './fetcher.js';
import {
  classifyFund,
  classifyRole,
  classifyStatus,
  classifyPaper,
  parseSelfReportedStats,
  parseStudentScale,
  fundLevelFromNamed,
  tierFromSelfReport,
  detectHonors,
  computeScore,
  rankLevel,
  rankGroup,
} from './scoring.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const m = a.match(/^--([^=]+)(?:=(.*))?$/);
    return m ? [m[1], m[2] ?? true] : [a, true];
  })
);

const LIMIT = args.limit ? Number(args.limit) : 0;
const WITH_DETAIL = args.detail !== 'false';
const CONCURRENCY = Number(args.concurrency || 8);
const OUT = path.resolve(ROOT, args.out || 'public/data/teachers.json');

const log = (...a) => console.log('[scrape]', ...a);

async function mapLimit(items, limit, fn) {
  const results = new Array(items.length);
  let idx = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    for (;;) {
      const i = idx++;
      if (i >= items.length) break;
      try {
        results[i] = await fn(items[i], i);
      } catch (e) {
        results[i] = { ...items[i], _error: e.message };
      }
    }
  });
  await Promise.all(workers);
  return results;
}

// ---------- 导师资格解析 ----------
function parseTutorTypes(tutorRaw = '') {
  const t = tutorRaw.replace(/\s+/g, '');
  const blank = !t || t === '无';
  const isDoctor = !blank && /(学博导师|专博导师|学博.{0,4}招生资格|博导)/.test(t);
  const isMaster = !blank && /(学硕导师|专硕导师|硕导)/.test(t);
  return { isDoctor, isMaster };
}

// ---------- 论文条目解析 ----------
function isPaperItem(text) {
  const t = text.trim();
  if (t.length < 10) return false;
  if (!/[\u4e00-\u9fa5A-Za-z]{4,}/.test(t)) return false;
  // 章节标题（如「第一与通讯作者论文：」「● 著作：」「SCI论文（第一/通讯作者）」）
  if (/^[●•·\s]*(著作|论文|专利|授权专利)[:：]?$/.test(t)) return false;
  if (/^.{0,30}论文[:：]$/.test(t)) return false;
  if (/^.{0,30}（第一[\/／、]?通讯作者）$/.test(t)) return false;
  if (/^\d{4}\s*年?$/.test(t)) return false;
  // 著作条目（含出版社/编著/主编等）不算论文
  if (/出版社|出版|编著|主编|译著|教材/.test(t)) return false;
  return true;
}

function parsePaperList(paperHtml) {
  const items = extractParagraphItems(paperHtml)
    .map((x) => x.replace(/^[0-9１-９]+[.、．)）]\s*/, '').trim())
    .map((x) => x.replace(/^[（(]\d+[）)]\s*/, '').trim())
    .filter(isPaperItem);

  return items.map((text) => {
    const t = text.replace(/\s+/g, ' ').trim();
    const ym = t.match(/(19|20)\d{2}/g);
    const year = ym ? ym[ym.length - 1] : '';
    const tierObj = classifyPaper(t, t) || classifyPaper(t, '');
    return {
      title: t.slice(0, 220),
      journal: '',
      year,
      meta: '',
      tier: tierObj ? tierObj.tier : 0,
      tierLabel: tierObj ? tierObj.label : '未识别',
    };
  });
}

// ---------- 科研项目条目解析 ----------
// 从 HTML 中提取表格行（<tr> → 单元格文本数组）
function extractTableRows(html = '') {
  const rows = [];
  const trRe = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
  let m;
  while ((m = trRe.exec(html))) {
    const cells = [...m[1].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)]
      .map((c) => htmlToText(c[1]).replace(/\s+/g, ' ').trim());
    if (cells.some((c) => c)) rows.push(cells);
  }
  return rows;
}

function parseProjectList(projectHtml) {
  // 优先解析表格（常见列：序号 | 项目名称 | 项目性质 | 起止年度）
  const rows = extractTableRows(projectHtml);
  const items = [];
  if (rows.length > 1) {
    const header = rows[0].join(' ');
    const hasHeader = /序号|项目名称|项目性质|起止年度|项目来源/.test(header);
    for (let i = hasHeader ? 1 : 0; i < rows.length; i++) {
      const cells = rows[i].map((c) => c.replace(/\s+/g, ' ').trim()).filter((c) => c !== '');
      if (!cells.length) continue;
      let title = '', nature = '', period = '';
      if (cells.length >= 4) { title = cells[1]; nature = cells[2]; period = cells[3]; }
      else if (cells.length === 3) { title = cells[1] || cells[0]; nature = cells[2]; }
      else if (cells.length === 2) { title = cells[1] || cells[0]; nature = cells[1]; period = cells[1]; }
      else title = cells[0];
      if (!title || /^(序号|项目名称)$/.test(title)) continue;
      const combined = `${title} ${nature}`.trim();
      const fund = classifyFund(combined);
      items.push({
        title: title.slice(0, 180),
        agency: fund ? fund.name : '其他/未标注',
        role: classifyRole(combined),
        status: classifyStatus(period || combined),
        amount: (combined.match(/(\d+(?:\.\d+)?)\s*万/) || ['', ''])[1],
        fundLevel: fund ? fund.level : 0,
        fundName: fund ? fund.name : '其他/未标注',
        endDate: period,
      });
    }
    if (items.length) return items;
  }

  // 兜底：按段落/换行逐条解析
  const rawItems = extractParagraphItems(projectHtml);
  for (const raw of rawItems) {
    const text = raw.replace(/^[0-9１-９]+[.、．)）]\s*/, '').trim();
    if (!text || text.length < 6) continue;
    if (/^(主持|参与|科研项目|在研项目)[:：]$/.test(text)) continue;
    // 跳过纯日期/年度碎片（如 "07-2028.06"）
    if (/^[\d\s.\-—/年月至今~～]+$/.test(text)) continue;
    const fund = classifyFund(text);
    const role = classifyRole(text);
    const status = classifyStatus(text);
    items.push({
      title: text.slice(0, 180),
      agency: fund ? fund.name : '其他/未标注',
      role,
      status,
      amount: (text.match(/(\d+(?:\.\d+)?)\s*万/) || ['', ''])[1],
      fundLevel: fund ? fund.level : 0,
      fundName: fund ? fund.name : '其他/未标注',
      endDate: '',
    });
  }
  return items;
}

// ---------- 单教师详情 ----------
async function buildTeacher(row) {
  const base = {
    id: row.columnId,
    name: row.title || '',
    ename: '',
    sex: '',
    unit: row.department || row.exField1 || '',
    prorank: row.career || '',
    gtutor: '',
    doctorTutor: '',
    academicians: '',
    url: row.cnUrl || '',
    clicks: Number(row.visitCount) || 0,
    praises: 0,
    rankGroup: rankGroup(row.career || ''),
    isDoctor: false,
    isMaster: false,
    detail: null,
  };

  if (!WITH_DETAIL || !row.cnUrl) return base;

  let html;
  try {
    html = await httpGet(row.cnUrl);
  } catch (e) {
    return { ...base, detail: { error: `主页抓取失败: ${e.message}` } };
  }
  const parsed = parseProfile(html);
  const { isDoctor, isMaster } = parseTutorTypes(parsed.tutorRaw);

  const read = (k) => parsed.sections[k] || '';
  const introText = htmlToText(read('个人简介'));
  const directionText = htmlToText(read('研究方向')).replace(/\n+/g, ' ');
  const researchHtml = read('研究成果');
  const researchSubs = splitResearchSubsections(researchHtml);
  const papers = parsePaperList(researchSubs['发表论文'] || '');
  const projects = parseProjectList(read('科研项目'));
  const awardsText = htmlToText(read('获奖情况'));
  const teachingText = htmlToText(read('教学情况'));

  const introCompact = introText.replace(/\s+/g, '');
  const selfStats = parseSelfReportedStats(introCompact);
  const students = parseStudentScale(`${introCompact} ${teachingText.replace(/\s+/g, '')}`);
  const honors = detectHonors(`${introCompact} ${awardsText.replace(/\s+/g, '')}`);

  // 论文总数：明细数优先，其次自述/统计句式
  const statPapersMatch = `${researchHtml} ${introCompact}`.replace(/\s+/g, '').match(/发表[^。；;]{0,20}?论文[^。；;]{0,12}?(\d{1,3})\s*余?篇/);
  const statPapers = statPapersMatch ? Number(statPapersMatch[1]) : 0;
  const paperCount = Math.max(papers.length, statPapers, selfStats.paperCount || 0);
  const paperTier = Math.max(
    papers.length ? Math.max(...papers.map((p) => p.tier)) : 0,
    tierFromSelfReport(papers.length ? { ...selfStats, paperCount } : selfStats)
  );
  const paperT4 = Math.max(
    papers.filter((p) => p.tier >= 3).length,
    selfStats.topPapers || selfStats.aPapers || 0
  );

  const namedLevel = fundLevelFromNamed(selfStats.namedFunds || []);
  const fundLevel = projects.length
    ? Math.max(...projects.map((p) => p.fundLevel))
    : (selfStats.aggFundLevel || 0);
  const fundCount = Math.max(
    projects.filter((p) => p.fundLevel >= 4).length,
    projects.length ? 0 : (selfStats.fundCount || 0)
  );
  const fundTotal = Math.max(projects.length, selfStats.fundCount || 0);
  const fundHosted = projects.filter((p) => /主持|负责人|首席/.test(p.role)).length;

  const majors = parsed.majors || [];
  const hasQuota = majors.length > 0 || isDoctor || isMaster;
  const quotaNum = 0;

  const metrics = {
    fundLevel,
    fundCount,
    fundTotal,
    fundHosted,
    paperTier,
    paperT4,
    paperCount,
    hasQuota,
    quotaNum,
    isDoctor,
    isMaster,
    selfTutor: !isDoctor && !isMaster && !!selfStats.selfTutorSignal,
    rankLevel: rankLevel(row.career || ''),
    honorWeight: honors.reduce((s, h) => s + h.weight, 0),
    students:
      students.master + students.bachelor + students.team +
      (selfStats.currentStudents || 0) + (selfStats.graduated || 0),
    citations: selfStats.citations || 0,
    hIndex: selfStats.hIndex || 0,
    clicks: Number(row.visitCount) || 0,
    majorCount: majors.length,
  };
  const { total, parts } = computeScore(metrics);

  const panels = {};
  if (teachingText) panels['教学情况'] = teachingText.slice(0, 1500);
  if (awardsText) panels['获奖情况'] = awardsText.slice(0, 1500);

  const enrollText = majors.length ? `招生专业：${majors.join('、')}` : '';

  const detail = {
    username: '',
    profile: {
      title: row.career || '',
      unit: parsed.unit || row.department || '',
      email: parsed.email || '',
      school: '',
      office: '',
      discipline: row.organization || '',
    },
    tutorRaw: parsed.tutorRaw,
    majors,
    intro: introText.slice(0, 1500),
    direction: directionText.slice(0, 200),
    panels,
    papers: papers.slice(0, 60),
    paperListCount: papers.length,
    projectListCount: projects.length,
    statPapers,
    projects: projects.slice(0, 30),
    enrollment: {
      hasQuota,
      quotaNum,
      quotaText: '',
      majors,
      majorNames: majors,
    },
    enrollText,
    students,
    selfStats,
    honors: honors.map((h) => ({ key: h.key, label: h.label })),
    metrics,
    namedFundLevel: namedLevel,
    score: total,
    scoreParts: parts,
  };

  return {
    ...base,
    gtutor: parsed.tutorRaw || '',
    doctorTutor: isDoctor ? parsed.tutorRaw || '' : '',
    isDoctor,
    isMaster,
    detail,
  };
}

// ---------- 主流程 ----------
async function main() {
  const t0 = Date.now();
  log('拉取南京林业大学教师名录...');
  const { total, teachers } = await fetchAllTeachers({
    onProgress: (p) => log(`  第 ${p.page}/${p.totalPage} 页，已取 ${p.fetched}/${p.total}`),
  });
  log(`名录共 ${total} 人`);

  let rows = teachers.map((t) => ({
    columnId: t.columnId,
    title: t.title,
    cnUrl: t.cnUrl,
    career: t.career,
    department: t.department,
    exField1: t.exField1,
    exField6: t.exField6,
    organization: t.organization,
    degree: t.degree,
    visitCount: t.visitCount,
  }));
  if (LIMIT > 0) rows = rows.slice(0, LIMIT);

  let result = rows.map((r) => ({
    id: r.columnId,
    name: r.title || '',
    unit: r.department || r.exField1 || '',
    prorank: r.career || '',
    rankGroup: rankGroup(r.career || ''),
    url: r.cnUrl || '',
    clicks: Number(r.visitCount) || 0,
    isDoctor: false,
    isMaster: false,
    detail: null,
  }));

  if (WITH_DETAIL) {
    log(`开始抓取详情（并发 ${CONCURRENCY}）...`);
    let done = 0;
    result = await mapLimit(rows, CONCURRENCY, async (r) => {
      const t = await buildTeacher(r);
      done++;
      if (done % 50 === 0 || done === rows.length) log(`  详情 ${done}/${rows.length}`);
      return t;
    });
  }

  const payload = {
    meta: {
      generatedAt: new Date().toISOString(),
      source: `${BASE}/jsjs/list.htm`,
      totalListed: total,
      fetched: result.length,
      withDetail: WITH_DETAIL,
      elapsedSec: Math.round((Date.now() - t0) / 1000),
    },
    teachers: result,
  };

  await fs.mkdir(path.dirname(OUT), { recursive: true });
  await fs.writeFile(OUT, JSON.stringify(payload, null, 2), 'utf8');
  log(`已写入 ${OUT}  (${result.length} 条, 用时 ${payload.meta.elapsedSec}s)`);
}

main().catch((e) => {
  console.error('[scrape] 失败:', e);
  process.exit(1);
});
