// 端到端验证：① 加载层白底；② 加载完成后 overlay 从 DOM 彻底移除；③ 交互页面无进度条残留
import { spawn } from 'node:child_process';
import puppeteer from 'puppeteer';

const PORT = 5331;
const env = { ...process.env };
for (const k of ['HTTP_PROXY', 'HTTPS_PROXY', 'http_proxy', 'https_proxy', 'ALL_PROXY', 'all_proxy']) delete env[k];
env.NO_PROXY = '*';

const vite = spawn('npx', ['vite', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'], {
  cwd: 'E:/room', env, shell: true, stdio: 'ignore',
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
await sleep(7000);

const browser = await puppeteer.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: 'new',
  args: ['--no-proxy-server', '--proxy-bypass-list=*', '--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--hide-scrollbars'],
});

try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 800, deviceScaleFactor: 1 });
  page.on('pageerror', (e) => console.log('[pageerror]', e.message));

  await page.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: 'domcontentloaded', timeout: 90000 });

  // 加载途中采样
  for (const t of [1.0, 2.0, 3.0, 4.0]) {
    await sleep(1000);
    const s = await page.evaluate(() => {
      const o = document.getElementById('overlay');
      const cs = o ? getComputedStyle(o) : null;
      const canvas = document.querySelector('.draw-progress');
      return {
        inDom: !!o,
        bg: cs?.backgroundColor,
        display: cs?.display,
        hasCanvas: !!canvas,
        bodyBg: getComputedStyle(document.body).backgroundColor,
      };
    });
    console.log(`t=${t}s`, JSON.stringify(s));
  }

  // 等加载 + 淡出 + 移除完成
  await sleep(9000);
  const final = await page.evaluate(() => {
    return {
      overlayInDom: !!document.getElementById('overlay'),
      progressCanvasInDom: !!document.querySelector('.draw-progress'),
      overlayCount: document.querySelectorAll('#overlay').length,
      sceneChildren: null,
    };
  });
  console.log('加载完成后:', JSON.stringify(final));
  await page.screenshot({ path: 'E:/room/debug/loading/E2E_交互页面.png' });
  console.log('✓ E2E_交互页面.png');
} finally {
  await browser.close();
  vite.kill();
  try { process.kill(vite.pid); } catch {}
}
process.exit(0);
