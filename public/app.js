// 前端筛选逻辑
const $ = (id) => document.getElementById(id);
const state = {
  all: [],
  filtered: [],
  sortKey: 'score',
  sortAsc: false,
  page: 1,
  pageSize: 60,
  selectedRanks: new Set(),
  selectedUnits: new Set(),
};

const FUND_LEVEL_NAMES = {
  10: '国家重点研发计划',
  9: '国自然重大项目',
  8: '国自然重点项目',
  7: '国自然面上项目',
  6: '国自然青年/优青',
  5: '国自然联合/区域',
  4: '国家级其它',
  3: '省部级重点项目',
  2: '省部级一般项目',
  1: '厅局级/校级/横向',
};

const TIER_NAMES = {
  5: '顶刊/顶会',
  4: 'SCI一区/CCF-A',
  3: 'SCI二区/CCF-B',
  2: '中文核心',
  1: '一般期刊',
};

const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])
  );

// ---------- 数据载入 ----------
// 静态托管（Cloudflare Pages / GitHub Pages）优先读静态 JSON；
// 本地 start.bat 起的 Node 服务则回退到 /api/teachers。两种部署共用同一份前端。
const DATA_URL = './data/teachers.slim.json';
const DATA_FULL_URL = './data/teachers.json';
const DETAILS_URL = './data/details.json';
const META_URL = './data/meta.json';
const API_URL = '/api/teachers';
const POLL_MS = 60000;
// Cloudflare Worker 实时名录 API（部署后把地址填进 public/config.js 即可启用；留空则自动跳过）
const WORKER_URL = (typeof window !== 'undefined' && window.NJFU_WORKER_URL || '').replace(/\/$/, '');
const WORKER_TTL_MS = 30 * 60 * 1000; // 前端缓存 30 分钟，避免每次打开都现抓
let bound = false;
let lastGeneratedAt = null;
let pollTimer = null;
let refreshing = false;
let liveMeta = null; // 实时名录的来源信息

// 带超时的 JSON 请求：避免网络卡住时无限等待（这是页面一直停在"正在连接数据源"的根因）
async function fetchJson(url, bust, timeoutMs = 12000) {
  const u = bust ? `${url}${url.includes('?') ? '&' : '?'}t=${Date.now()}` : url;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(u, { cache: 'no-store', signal: controller.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } catch (e) {
    if (e.name === 'AbortError') throw new Error(`请求超时（${Math.round(timeoutMs / 1000)} 秒）`);
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

async function loadTeachers() {
  const errors = [];
  // 优先精简数据（约 280KB gzip，秒开）；失败再试完整数据 / 本地 API
  for (const url of [DATA_URL, DATA_FULL_URL, API_URL]) {
    try {
      const d = await fetchJson(url, true, url === API_URL ? 15000 : 20000);
      if (!d || !Array.isArray(d.teachers) || !d.teachers.length) throw new Error('数据为空或格式异常');
      return d;
    } catch (e) {
      errors.push(`${url} → ${e.message}`);
    }
  }
  throw new Error(errors.join('；'));
}

// 打开详情抽屉时按需加载该教师的完整详情（论文/项目/简介等），不拖慢首屏
let detailsCache = null;
let detailsLoading = null;

async function loadFullDetail(id) {
  const t = state.all.find((x) => x.id === id);
  if (!t) return null;
  if (t.detail && !t.detail.__slim) return t.detail; // 已加载过完整详情
  try {
    if (!detailsCache) {
      if (!detailsLoading) detailsLoading = fetchJson(DETAILS_URL, true, 20000);
      detailsCache = await detailsLoading;
      detailsLoading = null;
    }
    const extra = detailsCache[String(id)] || detailsCache[id];
    if (extra) {
      t.detail = Object.assign({}, t.detail || {}, extra);
      delete t.detail.__slim;
    }
  } catch (_) {
    detailsLoading = null; // 失败下次再试
  }
  return t.detail;
}

// 从 Cloudflare Worker 拉取实时名录；失败返回 null（静默回退静态快照）
async function fetchLiveRoster() {
  if (!WORKER_URL) return null;
  try {
    const cached = sessionStorage.getItem('njfuLiveRoster');
    if (cached) {
      const obj = JSON.parse(cached);
      if (Date.now() - obj.savedAt < WORKER_TTL_MS) return obj.data;
    }
  } catch (_) { /* sessionStorage 不可用时忽略 */ }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4000); // 不可达时 4 秒内回退，不拖慢页面
  try {
    const res = await fetch(`${WORKER_URL}/api/teachers`, { cache: 'no-store', signal: controller.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const d = await res.json();
    if (!d || !Array.isArray(d.teachers) || !d.teachers.length) throw new Error('实时名录为空');
    try { sessionStorage.setItem('njfuLiveRoster', JSON.stringify({ savedAt: Date.now(), data: d })); } catch (_) {}
    return d;
  } catch (_) {
    return null; // Worker 未部署 / 不可达 / 失败 → 用静态数据，不影响使用
  } finally {
    clearTimeout(timer);
  }
}

// 用实时名录覆盖静态快照的实时字段，保留快照里的论文/项目详情。
// 新增教师（快照里没有）以名录数据补入，详情留空。
function mergeLiveRoster(snapshot, live) {
  if (!live || !Array.isArray(live.teachers)) return { data: snapshot, merged: 0, added: 0 };
  const byId = new Map();
  const byName = new Map();
  for (const t of snapshot.teachers) {
    if (t.id != null) byId.set(String(t.id), t);
    if (t.name) byName.set(String(t.name).trim(), t);
  }
  let merged = 0;
  let added = 0;
  for (const r of live.teachers) {
    const target = (r.id != null && byId.get(String(r.id))) || (r.name && byName.get(String(r.name).trim()));
    if (target) {
      // 只覆盖会实时变化的字段；detail / score / 论文项目等保留快照
      for (const k of ['unit', 'gtutor', 'doctorTutor', 'academicians', 'ename', 'clicks', 'praises', 'url']) {
        if (r[k] != null && r[k] !== '') target[k] = r[k];
      }
      merged++;
    } else {
      snapshot.teachers.push({ ...r, detail: null });
      byId.set(String(r.id), snapshot.teachers[snapshot.teachers.length - 1]);
      added++;
    }
  }
  return { data: snapshot, merged, added };
}

function humanAge(ms) {
  if (!Number.isFinite(ms) || ms < 0) return '';
  const d = Math.floor(ms / 86400000);
  if (d >= 1) return `（${d} 天前更新）`;
  const h = Math.floor(ms / 3600000);
  if (h >= 1) return `（${h} 小时前更新）`;
  return '（刚刚更新）';
}

function setStatus(kind, text) {
  const el = $('syncLine');
  if (!el) return;
  el.className = `syncLine ${kind}`;
  el.textContent = `${kind === 'sync' ? '◌' : '●'} ${text}`;
}

function renderMeta(meta) {
  const n = meta.totalListed || state.all.length;
  const when = meta.generatedAt ? new Date(meta.generatedAt).toLocaleString('zh-CN') : '未知';
  const age = meta.generatedAt ? humanAge(Date.now() - new Date(meta.generatedAt).getTime()) : '';
  $('metaLine').textContent =
    `数据源：teacher.njfu.edu.cn · 共 ${n} 位教师 · 数据更新于 ${when} ${age}`;
}

// 静默刷新时重建筛选器，但保留用户已选条件
function refreshFiltersPreservingState() {
  const ranks = new Set(state.selectedRanks);
  const units = new Set(state.selectedUnits);
  buildRankFilters();
  document.querySelectorAll('#rankFilters .chip').forEach((c) => {
    if (ranks.has(c.dataset.rank)) c.classList.add('on');
  });
  buildUnitSelect();
  [...$('unitSelect').options].forEach((o) => { if (units.has(o.value)) o.selected = true; });
  state.selectedRanks = ranks;
  state.selectedUnits = units;
}

// ---------- 加载动画控制 ----------
const splashStart = Date.now();

function splashStep(step, state) {
  const el = document.querySelector(`.splashSteps .step[data-step="${step}"]`);
  if (!el) return;
  el.classList.remove('active', 'done');
  if (state) el.classList.add(state);
}

function splashProgress(pct, text) {
  const bar = $('splashBarFill');
  if (bar) bar.style.width = `${Math.max(0, Math.min(100, pct))}%`;
  const sub = $('splashSub');
  if (sub && text) sub.textContent = text;
}

function hideSplash() {
  const sp = $('splash');
  if (!sp || sp.classList.contains('hide')) return;
  splashProgress(100, '加载完成');
  document.querySelectorAll('.splashSteps .step').forEach((s) => {
    s.classList.remove('active');
    s.classList.add('done');
  });
  setTimeout(() => sp.classList.add('hide'), 260);
  setTimeout(() => { sp.style.display = 'none'; }, 900);
}

async function load({ silent = false } = {}) {
  if (!silent) { splashStep('connect', 'active'); splashProgress(18, '正在连接数据源…'); }
  try {
    const data = await loadTeachers();
    const meta = data.meta || {};
    if (!silent) { splashStep('connect', 'done'); splashStep('roster', 'active'); splashProgress(55, '正在载入导师名录…'); }

    state.all = data.teachers || [];
    lastGeneratedAt = meta.generatedAt || null;
    renderMeta(meta);
    if (silent) {
      refreshFiltersPreservingState();
    } else {
      buildRankFilters();
      buildUnitSelect();
      if (!bound) { bindEvents(); bound = true; }
    }
    if (!silent) { splashStep('roster', 'done'); splashStep('render', 'active'); splashProgress(92, '正在渲染界面…'); }

    applyFilters();
    setStatus('ok', `数据已同步 · ${new Date().toLocaleTimeString('zh-CN')}`);

    // 首屏已渲染 → 关闭动画，用户立刻可用
    // 保证动画至少显示 1.2 秒，避免本地秒开时一闪而过、看不清
    if (!silent) {
      const elapsed = Date.now() - splashStart;
      const wait = Math.max(0, 1200 - elapsed);
      setTimeout(hideSplash, wait);
    }

    // 实时名录在后台异步合并，不再阻塞首屏
    mergeLiveInBackground(data);
  } catch (e) {
    $('metaLine').textContent = '数据加载失败：' + e.message;
    setStatus('err', '数据加载失败');
    if (!silent) {
      splashProgress(100, '加载失败：' + e.message);
      splashStep('render', 'done');
      setTimeout(hideSplash, 900);
    }
  }
}

// 后台拉取 Worker 实时名录，成功则静默合并刷新（不阻塞界面）
async function mergeLiveInBackground(snapshot) {
  const live = await fetchLiveRoster();
  if (!live) return;
  const result = mergeLiveRoster(snapshot, live);
  liveMeta = { generatedAt: live.meta?.generatedAt, total: live.meta?.totalListed, source: 'worker-live' };
  state.all = snapshot.teachers || [];
  refreshFiltersPreservingState();
  applyFilters();
  const extra = result.added ? ` +新增 ${result.added}` : '';
  setStatus('ok', `实时名录已同步 ${result.merged} 人${extra} · ${new Date().toLocaleTimeString('zh-CN')}`);
}

// 每 60 秒比对轻量 meta.json，发现新数据自动重载（无需手动 F5）
async function checkUpdate() {
  if (refreshing || document.hidden) return;
  try {
    const m = await fetchJson(META_URL, true);
    if (m.generatedAt && lastGeneratedAt && m.generatedAt !== lastGeneratedAt) {
      refreshing = true;
      setStatus('sync', '检测到新数据，正在自动更新…');
      await load({ silent: true });
      setStatus('ok', '已自动同步最新数据');
      refreshing = false;
    }
  } catch (_) {
    // meta.json 不可用（如纯本地 API 模式）时静默跳过，不影响使用
  }
}

function startPolling() {
  if (pollTimer) clearInterval(pollTimer);
  pollTimer = setInterval(checkUpdate, POLL_MS);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) checkUpdate(); });
}

function buildRankFilters() {
  const counts = {};
  for (const t of state.all) {
    const r = t.rankGroup || '其他';
    counts[r] = (counts[r] || 0) + 1;
  }
  const order = ['教授', '副教授', '讲师', '研究员', '副研究员', '实验/工程', '助教', '其他'];
  const box = $('rankFilters');
  box.innerHTML = '';
  for (const r of order) {
    if (!counts[r]) continue;
    const el = document.createElement('span');
    el.className = 'chip';
    el.dataset.rank = r;
    el.innerHTML = `${r}<span class="n">${counts[r]}</span>`;
    el.onclick = () => {
      el.classList.toggle('on');
      if (el.classList.contains('on')) state.selectedRanks.add(r);
      else state.selectedRanks.delete(r);
      state.page = 1;
      applyFilters();
    };
    box.appendChild(el);
  }
}

function buildUnitSelect() {
  const counts = {};
  for (const t of state.all) {
    const u = (t.unit || '').trim() || '未标注';
    counts[u] = (counts[u] || 0) + 1;
  }
  const sorted = Object.entries(counts).sort((a, b) => b[1] - a[1]);
  const sel = $('unitSelect');
  sel.innerHTML = '';
  for (const [u, n] of sorted) {
    const o = document.createElement('option');
    o.value = u;
    o.textContent = `${u}（${n}）`;
    sel.appendChild(o);
  }
  sel.onchange = () => {
    state.selectedUnits = new Set([...sel.selectedOptions].map((o) => o.value));
    state.page = 1;
    applyFilters();
  };
}

function bindEvents() {
  $('searchBox').oninput = () => { state.page = 1; applyFilters(); };
  $('paperKw').oninput = () => { state.page = 1; applyFilters(); };

  $('fTutor').onchange = () => { state.page = 1; applyFilters(); };
  $('fDoctor').onchange = () => { state.page = 1; applyFilters(); };
  $('fHasQuota').onchange = () => { state.page = 1; applyFilters(); };

  const bindRange = (id, out, fmt) => {
    const el = $(id);
    el.oninput = () => { $(out).textContent = fmt(el.value); state.page = 1; applyFilters(); };
    $(out).textContent = fmt(el.value);
  };
  bindRange('minScore', 'minScoreVal', (v) => v);
  bindRange('minFund', 'minFundVal', (v) => v);
  bindRange('minPaper', 'minPaperVal', (v) => v);

  $('minTier').onchange = () => { state.page = 1; applyFilters(); };

  $('resetBtn').onclick = () => {
    $('searchBox').value = '';
    $('paperKw').value = '';
    $('minScore').value = 0; $('minScoreVal').textContent = '0';
    $('minFund').value = 0; $('minFundVal').textContent = '0';
    $('minPaper').value = 0; $('minPaperVal').textContent = '0';
    $('minTier').value = '0';
    $('fTutor').checked = true;
    $('fDoctor').checked = false;
    $('fHasQuota').checked = false;
    state.selectedRanks.clear();
    document.querySelectorAll('#rankFilters .chip.on').forEach((c) => c.classList.remove('on'));
    state.selectedUnits.clear();
    $('unitSelect').selectedIndex = -1;
    state.page = 1;
    applyFilters();
  };

  $('exportBtn').onclick = exportCsv;

  $('refreshBtn').onclick = async () => {
    const btn = $('refreshBtn');
    btn.disabled = true;
    const original = btn.textContent;
    btn.textContent = '刷新中…';
    setStatus('sync', '正在获取最新数据…');
    // 先同步 meta，再强制重载数据（无论是否变化都拉取一次）
    try { await fetchJson(META_URL, true); } catch (_) { /* 忽略 */ }
    await load({ silent: true });
    btn.disabled = false;
    btn.textContent = original;
  };

  document.querySelectorAll('th.sortable').forEach((th) => {
    th.onclick = () => {
      const key = th.dataset.sort;
      if (state.sortKey === key) state.sortAsc = !state.sortAsc;
      else { state.sortKey = key; state.sortAsc = false; }
      state.page = 1;
      applyFilters();
    };
  });

  $('drawerClose').onclick = closeDrawer;
  $('drawerMask').onclick = closeDrawer;
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeDrawer(); });
}

// ---------- 筛选 ----------
function applyFilters() {
  const kw = $('searchBox').value.trim().toLowerCase();
  const pkw = $('paperKw').value.trim().toLowerCase();
  const minScore = Number($('minScore').value);
  const minFund = Number($('minFund').value);
  const minPaper = Number($('minPaper').value);
  const minTier = Number($('minTier').value);
  const onlyTutor = $('fTutor').checked;
  const onlyDoctor = $('fDoctor').checked;
  const onlyQuota = $('fHasQuota').checked;

  state.filtered = state.all.filter((t) => {
    const m = (t.detail && t.detail.metrics) || {};
    const d = t.detail || {};

    if (onlyDoctor && !t.isDoctor) return false;
    // 官网字段为空但主页自述招研究生的老师也算导师候选（如「欢迎加入本团队」）
    if (onlyTutor && !t.isDoctor && !t.isMaster && !m.selfTutor) return false;
    if (onlyQuota && !(m.hasQuota || (m.quotaNum || 0) > 0)) return false;

    if (state.selectedRanks.size && !state.selectedRanks.has(t.rankGroup)) return false;
    if (state.selectedUnits.size && !state.selectedUnits.has((t.unit || '').trim() || '未标注')) return false;

    const score = d.score || 0;
    if (score < minScore) return false;
    if ((m.fundCount || 0) < minFund) return false;
    if ((m.paperCount || 0) < minPaper) return false;
    if ((m.paperTier || 0) < minTier) return false;

    if (kw) {
      const hay = [
        t.name, t.ename, t.unit, t.prorank, d.direction, d.intro,
        (d.profile || {}).email, (d.profile || {}).discipline,
      ].join(' ').toLowerCase();
      if (!hay.includes(kw)) return false;
    }
    if (pkw) {
      const hits = (d.papers || []).some(
        (p) => `${p.title} ${p.journal || ''} ${p.meta || ''}`.toLowerCase().includes(pkw)
      ) || (d.intro || '').toLowerCase().includes(pkw);
      if (!hits) return false;
    }
    return true;
  });

  sortRows();
  renderStats();
  renderTable();
  renderPager();
}

function sortRows() {
  const k = state.sortKey;
  const dir = state.sortAsc ? 1 : -1;
  state.filtered.sort((a, b) => {
    const da = a.detail || {}, db = b.detail || {};
    const ma = da.metrics || {}, mb = db.metrics || {};
    let va, vb;
    if (k === 'score') { va = da.score || 0; vb = db.score || 0; }
    else if (k === 'name') { va = a.name; vb = b.name; return va.localeCompare(vb, 'zh-CN') * dir; }
    else { va = ma[k] || 0; vb = mb[k] || 0; }
    return (va - vb) * dir;
  });
}

// ---------- 渲染 ----------
function scoreClass(s) {
  if (s >= 60) return 's5';
  if (s >= 45) return 's4';
  if (s >= 30) return 's3';
  if (s >= 18) return 's2';
  return 's1';
}

function numCell(v, good = false) {
  if (!v) return '<span class="num zero">—</span>';
  return `<span class="num ${good ? 'good' : ''}">${v}</span>`;
}

function renderStats() {
  const f = state.filtered;
  const withDetail = f.filter((t) => t.detail);
  const quota = f.filter((t) => {
    const m = (t.detail && t.detail.metrics) || {};
    return m.hasQuota || (m.quotaNum || 0) > 0;
  });
  const doctors = f.filter((t) => t.isDoctor);
  const nsfc = f.filter((t) => {
    const m = (t.detail && t.detail.metrics) || {};
    return (m.fundCount || 0) > 0;
  });
  const topPaper = f.filter((t) => {
    const m = (t.detail && t.detail.metrics) || {};
    return (m.paperTier || 0) >= 4;
  });

  const cards = [
    ['符合条件', f.length, true],
    ['硕导/博导', f.filter((t) => t.isDoctor || t.isMaster).length, false],
    ['博导', doctors.length, false],
    ['明确招生', quota.length, false],
    ['有国家级项目', nsfc.length, false],
    ['有一区/顶刊', topPaper.length, false],
  ];
  $('statBar').innerHTML = cards
    .map(([k, v, hl]) => `<div class="stat ${hl ? 'hl' : ''}"><div class="v">${v}</div><div class="k">${k}</div></div>`)
    .join('');
}

function renderTable() {
  const start = (state.page - 1) * state.pageSize;
  const rows = state.filtered.slice(start, start + state.pageSize);
  const tb = $('tbody');

  if (!rows.length) {
    tb.innerHTML = '';
    $('empty').hidden = false;
    return;
  }
  $('empty').hidden = true;

  tb.innerHTML = rows
    .map((t) => {
      const d = t.detail || {};
      const m = d.metrics || {};
      const score = d.score || 0;

      const flags = [];
      if (t.isDoctor) flags.push('<span class="tag doc">博导</span>');
      else if (t.isMaster) flags.push('<span class="tag mas">硕导</span>');
      else if (m.selfTutor) flags.push('<span class="tag self">自述带生</span>');
      else flags.push('<span class="tag none">非导师</span>');

      if (m.hasQuota || (m.quotaNum || 0) > 0)
        flags.push(`<span class="tag quota">招生${m.quotaNum ? ' ' + m.quotaNum + '名' : ''}</span>`);

      for (const h of (d.honors || []).slice(0, 1))
        flags.push(`<span class="tag honor">${esc(h.label)}</span>`);

      const direction = (d.direction || '').slice(0, 46) || '—';

      return `<tr data-id="${t.id}">
        <td class="colRank"><span class="score ${scoreClass(score)}">${score}</span></td>
        <td class="colName"><span class="nm">${esc(t.name)}</span></td>
        <td class="colUnit">${esc(t.unit || '—')}</td>
        <td class="colTitle">${esc(t.prorank || '—')}</td>
        <td class="colFlag">${flags.join('')}</td>
        <td class="colNum">${numCell(m.fundCount, true)}</td>
        <td class="colNum">${numCell(m.paperCount)}</td>
        <td class="colNum">${numCell(m.paperT4, true)}</td>
        <td class="colNum">${numCell(m.majorCount)}</td>
        <td class="colDir" title="${esc(d.direction || '')}">${esc(direction)}</td>
        <td class="colLink"><a class="link" href="${esc(t.url)}" target="_blank" rel="noopener">主页 ↗</a></td>
      </tr>`;
    })
    .join('');

  tb.querySelectorAll('tr').forEach((tr) => {
    tr.onclick = (e) => {
      if (e.target.tagName === 'A') return;
      const id = Number(tr.dataset.id);
      tb.querySelectorAll('tr').forEach((x) => x.classList.remove('sel'));
      tr.classList.add('sel');
      openDrawer(id);
    };
  });
}

function renderPager() {
  const total = state.filtered.length;
  const totalPages = Math.max(1, Math.ceil(total / state.pageSize));
  if (state.page > totalPages) state.page = totalPages;
  const p = state.page;

  const btns = [];
  const add = (label, page, on, cls = '') =>
    btns.push(`<button class="pg ${cls}" ${on ? `data-p="${page}"` : 'disabled'}>${label}</button>`);

  add('‹ 上一页', p - 1, p > 1);
  const range = [];
  for (let i = Math.max(1, p - 2); i <= Math.min(totalPages, p + 2); i++) range.push(i);
  if (range[0] > 1) { add('1', 1, true); if (range[0] > 2) btns.push('<span class="pgInfo">…</span>'); }
  for (const i of range) add(String(i), i, true, i === p ? 'on' : '');
  if (range[range.length - 1] < totalPages) {
    if (range[range.length - 1] < totalPages - 1) btns.push('<span class="pgInfo">…</span>');
    add(String(totalPages), totalPages, true);
  }
  add('下一页 ›', p + 1, p < totalPages);

  $('pager').innerHTML =
    btns.join('') +
    `<span class="pgInfo">共 ${total} 位 · 第 ${p}/${totalPages} 页</span>`;

  $('pager').querySelectorAll('.pg[data-p]').forEach((b) => {
    b.onclick = () => {
      state.page = Number(b.dataset.p);
      renderTable();
      renderPager();
      $('pager').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    };
  });
}

// ---------- 抽屉详情 ----------
async function openDrawer(id) {
  const t = state.all.find((x) => x.id === id);
  if (!t) return;

  // 首屏只加载了精简数据；打开抽屉时按需拉取该教师完整详情
  if (t.detail && t.detail.__slim) {
    $('drawerBody').innerHTML = '<div class="dLoading">正在加载该导师的论文与项目详情…</div>';
    $('drawer').hidden = false;
    $('drawerMask').hidden = false;
    document.body.classList.add('drawerOpen');
    await loadFullDetail(id);
  }

  const d = t.detail || {};
  const m = d.metrics || {};
  const p = d.profile || {};

  const parts = d.scoreParts || {};
  const bars = [
    ['科研项目', parts.fund, 35],
    ['论文质量', parts.paper, 25],
    ['招生信号', parts.enroll, 20],
    ['导师身份', parts.identity, 12],
    ['团队影响', parts.team, 8],
  ]
    .map(
      ([k, v, max]) => `<div class="barRow">
        <span>${k}</span>
        <div class="barTrack"><div class="barFill" style="width:${Math.min(100, ((v || 0) / max) * 100)}%"></div></div>
        <span class="barVal">${(v || 0).toFixed(1)}/${max}</span>
      </div>`
    )
    .join('');

  const projects = (d.projects || [])
    .map(
      (pr) => `<li>
        <span class="lv l${pr.fundLevel || 0}">${pr.fundLevel || '—'}</span>
        <div class="tt">
          <div>${esc(pr.title)}</div>
          <div class="mt">${esc(pr.fundName)}${pr.role ? ' · ' + esc(pr.role) : ''}${pr.amount ? ' · ' + pr.amount + '万' : ''}${pr.endDate ? ' · 至 ' + pr.endDate : ''}</div>
        </div>
      </li>`
    )
    .join('');

  const papers = (d.papers || [])
    .slice(0, 25)
    .map(
      (pa) => `<li>
        <span class="lv l${pa.tier || 0}">${pa.tier || '—'}</span>
        <div class="tt">
          <div>${esc(pa.title || pa.journal || '')}</div>
          <div class="mt">${esc(pa.journal || '')}${pa.year ? ' · ' + pa.year : ''} · ${esc(pa.tierLabel || '')}</div>
        </div>
      </li>`
    )
    .join('');

  const honors = (d.honors || []).map((h) => `<span class="tag honor">${esc(h.label)}</span>`).join('');
  const ss = d.selfStats || {};

  const kv = [];
  kv.push(['所在单位', esc(p.unit || t.unit || '—')]);
  kv.push(['职称', esc(p.title || t.prorank || '—')]);
  kv.push(['学科方向', esc(p.discipline || '—')]);
  if (p.email) kv.push(['邮箱', `<a class="link" href="mailto:${esc(p.email)}">${esc(p.email)}</a>`]);
  if (p.office) kv.push(['办公地点', esc(p.office)]);
  kv.push(['毕业院校', esc(p.school || '—')]);
  if (ss.citations) kv.push(['引用次数', `${ss.citations}（H 指数 ${ss.hIndex || 0}）`]);
  if (d.students && (d.students.master || d.students.bachelor || d.students.team))
    kv.push(['团队规模', `硕士生 ${d.students.master || 0} · 本科生 ${d.students.bachelor || 0} · 团队 ${d.students.team || 0}`]);
  if (d.enrollment && d.enrollment.majors && d.enrollment.majors.length)
    kv.push(['招生专业', esc(d.enrollment.majors.join('、'))]);
  kv.push(['主页链接', `<a class="link" href="${esc(t.url)}" target="_blank" rel="noopener">${esc(t.url)}</a>`]);

  const enrollBlock = d.enrollText
    ? `<div class="dSection"><h4>招生信息原文</h4><div class="introBox">${esc(d.enrollText)}</div></div>`
    : '';

  // 主页选项卡里的其它面板（研究方向 / 教育经历 / 工作经历 / 团队成员 / 社会兼职 / 获奖信息）
  const panels = d.panels || {};
  const SKIP = new Set(['个人简介', '其他联系方式', '研究方向']);
  const panelTitles = Object.keys(panels).filter((k) => !SKIP.has(k));
  const panelBlocks = panelTitles.length
    ? panelTitles
        .map(
          (k) => `<div class="dSection"><h4>${esc(k)}</h4><div class="introBox">${esc(panels[k])}</div></div>`
        )
        .join('')
    : '';

  $('drawerBody').innerHTML = `
    <div class="dHead">
      <h2>${esc(t.name)} <span style="font-size:13px;color:var(--text-3);font-weight:400">${esc(t.ename || '')}</span></h2>
      <div class="dUnit">${esc(t.unit || '')}</div>
      <div class="dTags">
        ${t.isDoctor ? '<span class="tag doc">博士生导师</span>' : t.isMaster ? '<span class="tag mas">硕士生导师</span>' : m.selfTutor ? '<span class="tag self">主页自述带研究生（官网未标注导师资格）</span>' : ''}
        ${honors}
        ${(m.hasQuota || m.quotaNum) ? `<span class="tag quota">招生${m.quotaNum ? ' ' + m.quotaNum + '名' : ''}</span>` : ''}
      </div>
    </div>

    <div class="dScoreRow">
      <div class="dScore"><div class="v" style="color:var(--brand)">${d.score || 0}</div><div class="k">综合硬指标分</div></div>
      <div class="dScore"><div class="v">${m.fundCount || 0}</div><div class="k">国家级项目</div></div>
      <div class="dScore"><div class="v">${m.paperCount || 0}</div><div class="k">论文总数</div></div>
      <div class="dScore"><div class="v">${m.paperT4 || 0}</div><div class="k">高水平论文</div></div>
    </div>

    <div class="dSection"><h4>评分构成</h4><div class="bars">${bars}</div></div>

    ${projects ? `<div class="dSection"><h4>科研项目（${(d.projects || []).length}）</h4><ul class="dList">${projects}</ul></div>` : ''}
    ${papers ? `<div class="dSection"><h4>论文成果（展示前 ${Math.min(25, (d.papers || []).length)} / 共 ${m.paperCount || 0}）</h4><ul class="dList">${papers}</ul></div>` : ''}
    ${enrollBlock}

    <div class="dSection"><h4>基本信息</h4><dl class="kv">${kv.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl></div>

    ${d.intro ? `<div class="dSection"><h4>个人简介</h4><div class="introBox">${esc(d.intro)}</div></div>` : ''}
    ${panelBlocks}
  `;

  $('drawer').hidden = false;
  $('drawerMask').hidden = false;
  document.body.classList.add('drawerOpen');
  $('drawer').scrollTop = 0;
}

function closeDrawer() {
  $('drawer').hidden = true;
  $('drawerMask').hidden = true;
  document.body.classList.remove('drawerOpen');
  document.querySelectorAll('#tbody tr.sel').forEach((x) => x.classList.remove('sel'));
}

// ---------- 导出 ----------
function exportCsv() {
  const head = [
    '姓名', '英文名', '单位', '职称', '导师资格', '综合分',
    '国家级项目数', '项目总数', '最高项目层级', '最高项目层级名称',
    '论文总数', '高水平论文数', '最高论文层级', '最高论文层级名称',
    '明确招生', '招生专业数', '研究方向', '邮箱', '主页',
  ];
  const rows = state.filtered.map((t) => {
    const d = t.detail || {};
    const m = d.metrics || {};
    const p = d.profile || {};
    return [
      t.name, t.ename || '', t.unit || '', t.prorank || '',
      t.isDoctor ? '博士生导师' : t.isMaster ? '硕士生导师' : '',
      d.score || 0,
      m.fundCount || 0, m.fundTotal || 0, m.fundLevel || 0,
      FUND_LEVEL_NAMES[m.fundLevel] || '',
      m.paperCount || 0, m.paperT4 || 0, m.paperTier || 0,
      TIER_NAMES[m.paperTier] || '',
      m.hasQuota ? '是' : '否', m.majorCount || 0,
      (d.direction || '').replace(/[\r\n]+/g, ' '),
      p.email || '', t.url || '',
    ];
  });

  const csv = '﻿' + [head, ...rows]
    .map((r) => r.map((c) => `"${String(c ?? '').replace(/"/g, '""')}"`).join(','))
    .join('\r\n');

  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `南林导师筛查_${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
}

// 兜底：即使加载异常/网络挂死，动画最多停留 15 秒也必须让用户进入界面
const splashGuard = setTimeout(() => {
  splashProgress(100, '加载较慢，正在进入界面…');
  setTimeout(hideSplash, 600);
}, 15000);

load()
  .then(() => { clearTimeout(splashGuard); startPolling(); })
  .catch(() => { clearTimeout(splashGuard); hideSplash(); });
