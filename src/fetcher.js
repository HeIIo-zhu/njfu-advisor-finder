// 南京林业大学教师主页（teacher.njfu.edu.cn，苏迪/Sudy 平台）抓取核心
// - 名录：POST /_wp3services/generalQuery?queryObj=teacherHome（返回 JSON，全校约 2539 人）
// - 详情：逐人抓主页 HTML，解析导师资格、招生专业、个人简介、研究方向、科研项目、研究成果、获奖情况

import dns from 'node:dns';
import net from 'node:net';

// 跨境环境（如 GitHub Actions）修复：Node 的 autoSelectFamily 单地址连接尝试默认仅 250ms，
// 而连国内站点常需 1~2 秒，会在 250ms 就被判 ETIMEDOUT（同机 curl 用系统默认超时则正常）。
// 这里强制 IPv4 优先并关闭 autoSelectFamily，行为与 curl 一致。
dns.setDefaultResultOrder('ipv4first');
if (typeof net.setDefaultAutoSelectFamily === 'function') net.setDefaultAutoSelectFamily(false);

export const BASE = 'https://teacher.njfu.edu.cn';
const SEARCH_API = `${BASE}/_wp3services/generalQuery?queryObj=teacherHome`;
const LIST_REFERER = `${BASE}/jsjs/list.htm`;

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** JSON DOM 解析用的返回字段 */
const RETURN_INFOS = [
  { field: 'title', name: 'title' },
  { field: 'visitCount', name: 'visitCount' },
  { field: 'headerPic', name: 'headerPic' },
  { field: 'cnUrl', name: 'cnUrl' },
  { field: 'degree', name: 'degree' },
  { field: 'career', name: 'career' },
  { field: 'department', name: 'department' },
  { field: 'post', name: 'post' },
  { field: 'exField1', name: 'exField1' },
  { field: 'exField6', name: 'exField6' },
  { field: 'organization', name: 'organization' },
  { field: 'exField5', name: 'exField5' },
];

export async function httpGet(url, { timeout = 25000, retries = 3 } = {}) {
  let lastErr;
  for (let i = 0; i < retries; i++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeout);
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': UA, Referer: LIST_REFERER, 'Accept-Language': 'zh-CN,zh;q=0.9' },
        signal: ctrl.signal,
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.text();
    } catch (e) {
      lastErr = e;
      if (i < retries - 1) await sleep(800 * (i + 1));
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastErr;
}

/** 调用名录检索接口（POST form-urlencoded），一页返回 rows 条 */
export async function searchTeachers(pageIndex = 1, rows = 200) {
  const body = new URLSearchParams({
    pageIndex: String(pageIndex),
    rows: String(rows),
    conditions: JSON.stringify([
      { field: 'language', value: '1', judge: '=' },
      { field: 'published', value: '1', judge: '=' },
    ]),
    orders: JSON.stringify([
      { field: 'exField5', type: 'asc' },
      { field: 'letter', type: 'asc' },
    ]),
    returnInfos: JSON.stringify(RETURN_INFOS),
    articleType: '1',
    level: '0',
    pageEvent: 'doSearchByPage',
  });

  let lastErr;
  for (let i = 0; i < 3; i++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 30000);
    try {
      const res = await fetch(SEARCH_API, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded; charset=utf-8',
          'User-Agent': UA,
          Referer: LIST_REFERER,
          Origin: BASE,
          'Accept-Language': 'zh-CN,zh;q=0.9',
        },
        body,
        signal: ctrl.signal,
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const d = await res.json();
      if (!Array.isArray(d.data)) throw new Error(`接口返回异常: ${JSON.stringify(d).slice(0, 120)}`);
      return d;
    } catch (e) {
      lastErr = e;
      if (i < 2) await sleep(1000 * (i + 1));
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastErr;
}

/** 抓取全校教师名录（分页，每页 200，约 13 页） */
export async function fetchAllTeachers({ onProgress } = {}) {
  const rows = 200;
  const first = await searchTeachers(1, rows);
  const total = Number(first.total) || 0;
  const totalPage = Number(first.pageCount) || 1;
  const all = [...(first.data || [])];
  onProgress?.({ page: 1, totalPage, fetched: all.length, total });

  for (let page = 2; page <= totalPage; page++) {
    const d = await searchTeachers(page, rows);
    all.push(...(d.data || []));
    onProgress?.({ page, totalPage, fetched: all.length, total });
    await sleep(250);
  }
  return { total, teachers: all };
}

// ---------- HTML 工具 ----------

function decodeEntities(s = '') {
  return String(s)
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&ldquo;/g, '“')
    .replace(/&rdquo;/g, '”')
    .replace(/&mdash;/g, '—')
    .replace(/&hellip;/g, '…')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)));
}

/** HTML 转纯文本（保留段落换行） */
export function htmlToText(html = '') {
  let s = String(html)
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ');
  s = s
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|tr|h\d)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ');
  s = decodeEntities(s);
  return s
    .replace(/[ \t\r]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n')
    .split('\n')
    .map((x) => x.trim())
    .filter(Boolean)
    .join('\n')
    .trim();
}

const clean = (html = '') => htmlToText(html).replace(/\s+/g, ' ').trim();

// ---------- 主页解析 ----------

/**
 * 解析教师主页 HTML，产出：
 *   tutorRaw    导师资格原文（学博导师 / 学硕导师 / 专硕导师 / 无 / 兼职...）
 *   majors      招生专业列表（如 "055101 英语笔译"）
 *   unit/email
 *   sections    按栏目标题索引的纯文本
 */
export function parseProfile(html) {
  const out = {
    tutorRaw: '',
    majors: [],
    unit: '',
    email: '',
    sections: {},
  };

  // 导师资格（p1）
  const m1 = html.match(/<p[^>]*class="news_text p1"[^>]*>([\s\S]*?)<\/p>/);
  if (m1) out.tutorRaw = clean(m1[1]);
  if (!out.tutorRaw) out.tutorRaw = '';

  // 招生专业（zyinfo 若干条）
  const majorRe = /<div[^>]*class="zyinfo[^"]*"[^>]*>([\s\S]*?)<\/div>/g;
  let mm;
  while ((mm = majorRe.exec(html))) {
    const t = clean(mm[1]);
    if (t) out.majors.push(t);
  }
  // 去除重复/空
  out.majors = [...new Set(out.majors)];

  // 所在单位（p3）
  const m3 = html.match(/class="news_text p3"[^>]*>\s*所在单位[:：]\s*<span[^>]*>([\s\S]*?)<\/span>/);
  if (m3) out.unit = clean(m3[1]);

  // 电子邮件（p6）
  const m6 = html.match(/class="news_text p6"[^>]*>\s*电子邮件[:：]\s*<span[^>]*>([\s\S]*?)<\/span>/);
  if (m6) out.email = clean(m6[1]);

  // 各栏目：按 <h3 class="tit"><span class="title" > 标题 </span></h3> 切块
  const headRe = /<h3[^>]*class="tit"[^>]*>\s*<span[^>]*class="title"[^>]*>([\s\S]*?)<\/span>\s*<\/h3>/g;
  const heads = [];
  let hm;
  while ((hm = headRe.exec(html))) heads.push({ title: clean(hm[1]), start: hm.index, end: hm.index + hm[0].length });
  for (let i = 0; i < heads.length; i++) {
    const title = heads[i].title;
    const from = heads[i].end;
    const to = i + 1 < heads.length ? heads[i + 1].start : html.length;
    let seg = html.slice(from, to);
    // 截断到该栏目自己的 .con 容器结束（遇到下一个栏目区块或页脚容器）
    const conEnd = seg.search(/<div[^>]*class="tt"[^>]*id="/);
    if (conEnd >= 0) seg = seg.slice(0, conEnd);
    out.sections[title] = seg;
  }

  return out;
}

/** 从「研究成果」区块中拆出各子栏目（出版著作 / 发表论文 / 授权专利） */
export function splitResearchSubsections(html = '') {
  const subs = {};
  const re = /<div[^>]*class="sz_title"[^>]*>([\s\S]*?)<\/div>/g;
  const marks = [];
  let m;
  while ((m = re.exec(html))) marks.push({ name: clean(m[1]), start: m.index, end: m.index + m[0].length });
  for (let i = 0; i < marks.length; i++) {
    const from = marks[i].end;
    const to = i + 1 < marks.length ? marks[i + 1].start : html.length;
    subs[marks[i].name] = html.slice(from, to);
  }
  return subs;
}

/** 从 HTML 片段中提取 <p> 条目（或按换行切分） */
export function extractParagraphItems(html = '') {
  const ps = [...html.matchAll(/<p[^>]*>([\s\S]*?)<\/p>/g)]
    .map((x) => clean(x[1]))
    .filter(Boolean);
  if (ps.length) return ps;
  return htmlToText(html)
    .split('\n')
    .map((x) => x.trim())
    .filter(Boolean);
}

/** 抓取并解析一位教师的主页 */
export async function fetchProfile(row) {
  const url = row.cnUrl;
  if (!url) return null;
  const html = await httpGet(url);
  const parsed = parseProfile(html);

  const researchHtml = parsed.sections['研究成果'] || '';
  const researchSubs = splitResearchSubsections(researchHtml);
  const paperHtml = researchSubs['发表论文'] || '';
  const projectHtml = parsed.sections['科研项目'] || '';

  return {
    ...parsed,
    researchHtml,
    researchSubs,
    paperHtml,
    projectHtml,
  };
}

export { sleep };
