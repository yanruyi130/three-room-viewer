// 渲染「手绘进度条」多档进度截图（在加载进行中驱动）
// 方法：页面一打开就劫持 __loading 的 setProgress，把传入值替换为我们要的档位，
//       并阻止 finish()（模型加载完也不让它淡出），这样能稳定摆拍。
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer';

const PORT = 5332;
const OUT = 'E:/room/debug/loading';
mkdirSync(OUT, { recursive: true });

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

  // 页面脚本执行前注入劫持代码
  await page.evaluateOnNewDocument(() => {
    let target = null;
    const want = { v: 0.15, frozen: true };
    Object.defineProperty(window, '__loading', {
      configurable: true,
      set(inst) {
        target = inst;
        const origSet = inst.setProgress.bind(inst);
        const origFinish = inst.finish.bind(inst);
        inst.setProgress = (v) => { if (!want.frozen) origSet(v); };
        inst.setIndeterminate = () => {};
        inst.finish = () => {};   // 阻止淡出，便于摆拍
        // 用 setProgress 的真身驱动我们想要的值
        window.__drive = (v) => { want.v = v; origSet(v); };
      },
      get() { return target; },
    });
    window.__want = want;
  });

  await page.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: 'domcontentloaded', timeout: 90000 });

  const shots = [
    ['L1_进度15%', 0.15],
    ['L2_进度45%', 0.45],
    ['L3_进度78%', 0.78],
    ['L4_进度97%', 0.97],
  ];

  for (const [name, v] of shots) {
    const ok = await page.evaluate((val) => {
      if (!window.__drive) return 'no-ref';
      window.__drive(val);
      return 'ok';
    }, v);
    if (ok !== 'ok') { console.log(`✗ ${name}: ${ok}`); continue; }
    await sleep(1600); // 等 shownRatio 收敛
    await page.evaluate((val) => window.__drive(val), v);
    await sleep(400);
    await page.screenshot({ path: `${OUT}/${name}.png` });
    const stat = await page.evaluate(() => {
      const c = document.querySelector('#overlay .draw-progress');
      if (!c) return null;
      const ctx = c.getContext('2d');
      const d = ctx.getImageData(0, 0, c.width, c.height).data;
      let warm = 0, cool = 0;
      for (let k = 0; k < d.length; k += 4) {
        if (d[k + 3] <= 30) continue;
        if (d[k] > 190 && d[k + 1] > 140 && d[k + 2] < 160) warm++;
        else cool++;
      }
      return { warm, cool };
    });
    console.log(`✓ ${name}`, JSON.stringify(stat));
  }
} finally {
  await browser.close();
  vite.kill();
  try { process.kill(vite.pid); } catch {}
}
process.exit(0);
