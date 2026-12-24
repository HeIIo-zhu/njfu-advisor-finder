// 启动器：确保数据就绪 → 启动本地 Web 服务
// 用法：node src/server.js [--port=5173] [--rescrape]
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn, exec } from 'node:child_process';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const m = a.match(/^--([^=]+)(?:=(.*))?$/);
    return m ? [m[1], m[2] ?? true] : [a, true];
  })
);
const PORT = Number(args.port || 5173);
const DATA_FILE = path.resolve(ROOT, 'public/data/teachers.json');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

function openBrowser(url) {
  let cmd;
  if (process.platform === 'win32') cmd = `cmd /c start "" "${url}"`;
  else if (process.platform === 'darwin') cmd = `open "${url}"`;
  else cmd = `xdg-open "${url}"`;
  exec(cmd, (err) => {
    if (err) console.warn(`[server] 无法自动打开浏览器，请手动访问 ${url}`);
  });
}

function runScrape() {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(__dirname, 'scrape.js'), '--detail'], {
      cwd: ROOT,
      stdio: 'inherit',
    });
    child.on('exit', (code) =>
      code === 0 ? resolve() : reject(new Error(`抓取进程退出码 ${code}`))
    );
  });
}

async function ensureData() {
  // 打包为单文件(exe)后无法重新抓取，直接使用内置导师数据启动
  if (process.pkg) {
    try {
      await fs.stat(DATA_FILE);
      console.log('[server] 使用内置导师数据启动（单文件版，数据更新请使用完整工程）');
      return;
    } catch {
      throw new Error('内置数据缺失，无法启动');
    }
  }
  let hasData = false;
  try {
    const st = await fs.stat(DATA_FILE);
    hasData = true;
    const ageHours = (Date.now() - st.mtimeMs) / 3600000;
    if (ageHours < 24 && !args.rescrape) {
      console.log(`[server] 已有数据（${ageHours.toFixed(1)} 小时前生成），直接启动`);
      return;
    }
    console.log('[server] 数据已过期，尝试重新抓取最新数据...');
  } catch {
    console.log('[server] 未找到数据文件，开始抓取...');
  }
  try {
    await runScrape();
  } catch (e) {
    if (hasData) {
      console.warn(`[server] 重新抓取失败（可能离线），将使用已有数据启动：${e.message}`);
      return;
    }
    throw e; // 没有任何数据且抓取失败，才真正失败
  }
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host}`);
    let pathname = decodeURIComponent(url.pathname);

    if (pathname === '/api/teachers') {
      const buf = await fs.readFile(DATA_FILE);
      res.writeHead(200, { 'Content-Type': MIME['.json'] });
      res.end(buf);
      return;
    }

    if (pathname === '/') pathname = '/index.html';
    const filePath = path.join(ROOT, 'public', pathname);
    // 防目录穿越
    if (!filePath.startsWith(path.join(ROOT, 'public'))) {
      res.writeHead(403).end('Forbidden');
      return;
    }
    const buf = await fs.readFile(filePath);
    const ext = path.extname(filePath);
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
    res.end(buf);
  } catch (e) {
    res.writeHead(e.code === 'ENOENT' ? 404 : 500, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end(e.code === 'ENOENT' ? '404 Not Found' : String(e.message));
  }
});

server.on('error', (e) => {
  if (e.code === 'EADDRINUSE') {
    console.error('');
    console.error(`  ✗ 端口 ${PORT} 已被占用（可能之前已启动过本程序）。`);
    console.error(`    请先关闭占用该端口的程序，或在下方修改端口后重试。`);
  } else {
    console.error('[server] 服务异常:', e.message);
  }
  process.exit(1);
});

ensureData()
  .then(() => {
    server.listen(PORT, '127.0.0.1', () => {
      console.log('');
      console.log('  ┌─────────────────────────────────────────────┐');
      console.log('  │  南林大科研导师硬指标筛查器                  │');
      console.log(`  │  → http://127.0.0.1:${PORT}                │`);
      console.log('  │  按 Ctrl+C 停止                            │');
      console.log('  └─────────────────────────────────────────────┘');
      console.log('');
      if (args.open) openBrowser(`http://127.0.0.1:${PORT}/`);
    });
  })
  .catch((e) => {
    console.error('[server] 启动失败:', e.message);
    process.exit(1);
  });
