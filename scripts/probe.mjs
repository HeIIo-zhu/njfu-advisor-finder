// 预检：用与抓取器完全一致的请求路径（Node fetch + POST generalQuery）探测南林名录接口
// 退出码 0 = 接口可达且返回人数正常；1 = 不可达（GitHub Actions 据此跳过本次抓取，保持线上数据不变）
// 背景：只探测 list.htm 页面会误判（页面 200 但接口 POST 超时），导致定时任务每天失败发邮件

import dns from 'node:dns';
import net from 'node:net';

// 跨境环境（如 GitHub Actions）修复：Node 的 autoSelectFamily 单地址连接尝试默认仅 250ms，
// 而连国内站点常需 1~2 秒，会在 250ms 就被判 ETIMEDOUT（同机 curl 用系统默认超时则正常）。
// 这里强制 IPv4 优先并关闭 autoSelectFamily，行为与 curl 一致。
dns.setDefaultResultOrder('ipv4first');
if (typeof net.setDefaultAutoSelectFamily === 'function') net.setDefaultAutoSelectFamily(false);

const URL = 'https://teacher.njfu.edu.cn/_wp3services/generalQuery?queryObj=teacherHome';
const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

const body = new URLSearchParams({
  pageIndex: '1',
  rows: '1',
  conditions: JSON.stringify([
    { field: 'language', value: '1', judge: '=' },
    { field: 'published', value: '1', judge: '=' },
  ]),
  orders: JSON.stringify([
    { field: 'exField5', type: 'asc' },
    { field: 'letter', type: 'asc' },
  ]),
  returnInfos: JSON.stringify([{ field: 'title', name: 'title' }]),
  articleType: '1',
  level: '0',
  pageEvent: 'doSearchByPage',
});

const ctrl = new AbortController();
const timer = setTimeout(() => ctrl.abort(), 25000);
try {
  const res = await fetch(URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded; charset=utf-8',
      'User-Agent': UA,
      Referer: 'https://teacher.njfu.edu.cn/jsjs/list.htm',
      Origin: 'https://teacher.njfu.edu.cn',
    },
    body,
    signal: ctrl.signal,
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const d = await res.json();
  const total = Number(d.total || 0);
  console.log(`名录接口连通，total=${total}，首条=${d.data?.[0]?.title ?? '-'}`);
  if (total < 2000) throw new Error(`返回人数异常：${total}（要求 ≥ 2000）`);
  process.exit(0);
} catch (e) {
  console.error('名录接口不可达:', e.name === 'AbortError' ? '超时(25s)' : e.message);
  process.exit(1);
} finally {
  clearTimeout(timer);
}
