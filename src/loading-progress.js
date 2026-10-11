// 加载进度：手绘（蜡笔）风格进度条
// 表现：一条略微弯曲的细线，笔画带抖动与粗细变化，像小孩子随手画出来的；
//      已完成的段落涂成暖黄色，未完成的段落保持淡淡的灰线；
//      线头附近随机冒出几点小碎屑，像笔尖蹭出来的。全部在 canvas 上逐帧重画。
//
// 实现要点：
//  1) 画布按 devicePixelRatio × 2 超采样设置内部分辨率（清晰），
//     但 CSS 显示尺寸固定，外部无需关心分辨率；
//  2) 逐帧重画会产生闪烁感，因此抖动频率被钉在 60fps（而不是跟随显示器刷新率）；
//  3) 抖动幅度把固定种子与逐帧变化的种子混合，笔画会「原地微微蠕动」。

const TAU = Math.PI * 2;

// 已完成笔画的颜色：明亮黄（白底上醒目，像蜡笔黄）
// 想换成别的颜色只改这一处；下面各处以不同透明度复用它
const INK = '255, 212, 0'; // #FFD400 明亮黄
const INK_STRONG = 'rgba(255, 212, 0, 0.95)'; // 主线 / 线头
const TRACK_IDLE = 'rgba(120, 116, 108, 0.20)';  // 未完成段（灰，白底上可辨）

// 固定种子的伪随机：保证线条的形状（弯曲趋势、粗细位置）每次加载都一致
function seededRandom(seed) {
  let t = seed >>> 0;
  return function next() {
    t += 0x6d2b79f5;
    let x = Math.imul(t ^ (t >>> 15), 1 | t);
    x ^= x + Math.imul(x ^ (x >>> 7), 61 | x);
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

// 一维值噪声（平滑插值）：让抖动是连续起伏的，而非逐点乱跳
function valueNoise(rand, x) {
  const i = Math.floor(x);
  const f = x - i;
  const a = rand(i);
  const b = rand(i + 1);
  const u = f * f * (3 - 2 * f);
  return a + (b - a) * u;
}

/**
 * 挂载手绘进度条。
 * @param {HTMLElement|null} overlay 覆盖层元素（#overlay），加载完成后整层淡出移除
 * @returns {{
 *   setProgress: (ratio: number) => void,
 *   setIndeterminate: () => void,
 *   finish: (options?: { duration?: number, holdMs?: number }) => void,
 *   dispose: () => void,
 * }}
 */
export function mountLoadingProgress(overlay) {
  const canvas = overlay?.querySelector?.('.draw-progress');
  if (!canvas) {
    return {
      setProgress: () => {},
      setIndeterminate: () => {},
      finish: () => {},
      dispose: () => {},
    };
  }

  const ctx = canvas.getContext('2d');

  // 逻辑尺寸（CSS 像素）；画布内部分辨率 = 逻辑尺寸 × SCALE，避免高分屏发虚
  const W = 384;
  const H = 60;
  const SCALE = Math.min(window.devicePixelRatio || 1, 2) * 2;
  canvas.width = Math.round(W * SCALE);
  canvas.height = Math.round(H * SCALE);
  canvas.style.width = `${W}px`;
  canvas.style.height = `${H}px`;

  // 基线在垂直中线上再抬一点（给线头下方的碎屑留位置），两端与画布边缘留出边距
  const X0 = 16;
  const X1 = W - 16;
  const BASE_Y = H * 0.54;

  // 形状种子：每次加载都一样
  const shapeRand = seededRandom(20261011);
  const wobbleAmp = Array.from({ length: 7 }, () => 1.1 + shapeRand() * 1.5); // 抖动幅度
  const wobblePhase = Array.from({ length: 7 }, () => shapeRand() * TAU);      // 相位错开
  const widthWavePhase = shapeRand() * TAU;                                    // 粗细变化相位
  const widthWaveFreq = 2.2 + shapeRand() * 1.6;
  const sprinkleSeeds = Array.from({ length: 3 }, () => ({
    t: 0.35 + shapeRand() * 0.6,
    arc: 2.5 + shapeRand() * 3.5,
  }));

  // 采样密度：约 2.2px 一个采样点，够平滑也不至于太慢
  const SEGMENTS = 170;
  const TRACK = new Array(SEGMENTS + 1).fill(0).map((_, i) => {
    // 横向 0..1
    const p = i / SEGMENTS;
    const x = X0 + (X1 - X0) * p;
    // 整体趋势：一条非常轻微的上凸弧线
    const bow = -2.2 * Math.sin(p * Math.PI);
    return { p, x, baseY: BASE_Y + bow };
  });

  // 每段笔画的随机抖动值（固定种子 → 形状稳定）
  const jitter = TRACK.map((s) => ({
    n1: valueNoise(shapeRand, s.p * 5.3),
    n2: valueNoise(shapeRand, s.p * 11.7 + 3.1),
    n3: valueNoise(shapeRand, s.p * 21.4 + 7.9),
  }));

  let ratio = 0;            // 目标进度 0..1
  let shownRatio = 0;       // 平滑跟随后的进度
  let indeterminate = false;
  let finished = false;
  let disposed = false;
  let rafId = 0;
  let lastDraw = 0;
  let noiseRand = seededRandom(1234567);

  const TARGET_FRAME_MS = 1000 / 60;

  function strokePath(fromP, toP, colorTag) {
    // 沿采样点描出一条带抖动的曲线
    ctx.beginPath();
    let started = false;
    for (let i = 0; i <= SEGMENTS; i++) {
      const s = TRACK[i];
      if (s.p < fromP - 0.001 || s.p > toP + 0.001) continue;
      const j = jitter[i];
      // 抖动幅度在两端收窄（起笔收笔更听话），中间最松开
      const edgeFade = Math.min(1, Math.min(s.p, 1 - s.p) / 0.12);
      const amp = (wobbleAmp[0] * (0.55 + edgeFade * 0.45)) * (0.7 + j.n1 * 0.6);
      const dy =
        Math.sin(s.p * 9.1 + wobblePhase[1]) * amp * 0.65 +
        Math.sin(s.p * 17.3 + wobblePhase[2]) * amp * 0.35 +
        (j.n2 - 0.5) * 2.0 +
        (j.n3 - 0.5) * 1.1;
      const y = s.baseY + dy;
      if (!started) {
        ctx.moveTo(s.x, y);
        started = true;
      } else {
        ctx.lineTo(s.x, y);
      }
    }
    if (!started) return false;

    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (colorTag === 'done') {
      // 已完成段：先铺一层极淡的浅棕描边（白底上把黄线"托"出来，避免被白色吃掉），
      // 再用宽而淡的一遍做蜡笔毛边，最后窄而实的一遍做芯线
      ctx.strokeStyle = 'rgba(120, 104, 40, 0.16)';
      ctx.lineWidth = 4.6;
      ctx.globalAlpha = 1;
      ctx.stroke();

      ctx.strokeStyle = INK_STRONG;
      ctx.lineWidth = 3.6;
      ctx.globalAlpha = 0.38;
      ctx.stroke();

      ctx.lineWidth = 2.4 + Math.sin(fromP * widthWaveFreq * Math.PI * 2 + widthWavePhase) * 0.6;
      ctx.globalAlpha = 1;
      ctx.stroke();
    } else {
      // 未完成段：淡淡的灰线
      ctx.strokeStyle = TRACK_IDLE;
      ctx.lineWidth = 3.0;
      ctx.globalAlpha = 1;
      ctx.stroke();
      ctx.lineWidth = 2.0;
      ctx.globalAlpha = 0.7;
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    return true;
  }

  function drawHeadDot(p) {
    // 进度线头的一个小亮点（像笔尖停在纸上）
    const i = Math.round(p * SEGMENTS);
    const s = TRACK[Math.max(0, Math.min(SEGMENTS, i))];
    const j = jitter[Math.max(0, Math.min(SEGMENTS, i))];
    const y =
      s.baseY +
      Math.sin(s.p * 9.1 + wobblePhase[1]) * 1.2 * 0.65 +
      Math.sin(s.p * 17.3 + wobblePhase[2]) * 1.2 * 0.35 +
      (j.n2 - 0.5) * 2.0;
    ctx.beginPath();
    ctx.arc(s.x, y, 2.6, 0, TAU);
    ctx.fillStyle = INK_STRONG;
    ctx.fill();
  }

  function drawSprinkles(p) {
    for (let k = 0; k < sprinkleSeeds.length; k++) {
      const seed = sprinkleSeeds[k];
      if (p < seed.t) continue;
      // 用逐帧变化的噪声控制是否有碎屑、多大、在哪
      const alive = noiseRand(Math.floor(performance.now() / 90) * 0.7 + k * 13.3);
      if (alive < 0.42) continue;
      const i = Math.round(seed.t * SEGMENTS);
      const s = TRACK[Math.max(0, Math.min(SEGMENTS, i))];
      const j = jitter[Math.max(0, Math.min(SEGMENTS, i))];
      const ang = noiseRand(Math.floor(performance.now() / 70) * 1.1 + k * 7.7) * TAU;
      const rad = 3 + noiseRand(Math.floor(performance.now() / 80) + k * 3.3) * seed.arc;
      const x = s.x + Math.cos(ang) * rad;
      const y = s.baseY + (j.n2 - 0.5) * 2 + Math.sin(ang) * rad * 0.6;
      ctx.beginPath();
      ctx.arc(x, y, 0.9 + noiseRand(Math.floor(performance.now() / 120) + k) * 1.1, 0, TAU);
      ctx.fillStyle = `rgba(${INK}, 0.7)`;
      ctx.fill();
    }
  }

  function render() {
    ctx.setTransform(SCALE, 0, 0, SCALE, 0, 0);
    ctx.clearRect(0, 0, W, H);

    const p = shownRatio;
    if (p > 0.002) {
      strokePath(0, p, 'done');
      drawHeadDot(p);
      drawSprinkles(p);
    }
    if (p < 0.998) {
      strokePath(Math.max(0, p - 0.004), 1, 'todo');
    }
  }

  function tick(now) {
    if (disposed || finished) return;
    // 抖动频率钉在 60fps，避免高刷屏下闪烁太碎
    if (now - lastDraw >= TARGET_FRAME_MS) {
      lastDraw = now;
      // 高刷新率下噪声也要随时间推进，重新播种让蠕动是连续的
      noiseRand = seededRandom(1000 + Math.floor(now / 16.7));
      const speed = indeterminate ? 0.0035 : 0.055;
      shownRatio += (ratio - shownRatio) * speed * 1.6;
      if (indeterminate) {
        // 未知进度：缓慢爬升到 0.92 附近假装在动
        ratio = Math.min(0.92, ratio + 0.0018);
      }
      render();
    }
    rafId = requestAnimationFrame(tick);
  }

  rafId = requestAnimationFrame(tick);

  // 加载完成后的收尾：淡出 → 从文档中彻底移除。
  // 不移除会让重叠的 fixed 层继续存在（虽然看不见，但会一直占着渲染层），
  // 而且「交互页面里不残留进度条」这个要求，只有真正 remove() 才算干净。
  let removing = false;
  function removeOverlay() {
    if (removing) return;
    removing = true;
    finished = true;
    disposed = true;
    cancelAnimationFrame(rafId);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    overlay.classList.add('fade-out');
    setTimeout(() => {
      overlay.style.display = 'none';
      overlay.classList.remove('loading', 'fade-out');
      // 彻底移出文档流；卸载后 canvas 与动画都不再存在
      if (overlay.parentNode) overlay.parentNode.removeChild(overlay);
    }, 520);
  }

  return {
    setProgress(nextRatio) {
      if (disposed) return;
      indeterminate = false;
      ratio = Math.max(0, Math.min(1, Number(nextRatio) || 0));
    },
    setIndeterminate() {
      if (disposed) return;
      indeterminate = true;
    },
    finish(options = {}) {
      if (disposed || finished) return;
      const { duration = 500, holdMs = 160 } = options;
      indeterminate = false;
      ratio = 1;

      // 兜底：无论补满动画是否正常走完，最多 2.5 秒后一定移除加载层
      const hardTimeout = setTimeout(() => removeOverlay(), 2500);

      // 让线快速补满，再淡出整层
      const start = performance.now();
      const from = shownRatio;
      const step = (now) => {
        if (disposed) return;
        const t = Math.min(1, (now - start) / duration);
        const k = 1 - Math.pow(1 - t, 3);
        shownRatio = from + (1 - from) * k;
        render();
        if (t < 1) {
          requestAnimationFrame(step);
        } else {
          finished = true;
          cancelAnimationFrame(rafId);
          setTimeout(() => {
            clearTimeout(hardTimeout);
            removeOverlay();
          }, holdMs);
        }
      };
      requestAnimationFrame(step);
    },
    // 加载失败：把加载层变成错误提示（白底 + 红字），并停掉绘制循环
    fail(message) {
      if (disposed) return null;
      disposed = true;
      cancelAnimationFrame(rafId);
      const el = overlay;
      if (!el || !el.parentNode) return null;
      el.classList.remove('loading', 'fade-out');
      el.classList.add('error');
      el.style.display = 'flex';
      el.style.background = '#ffffff';
      el.style.color = '#d84a4a';
      el.style.font = '16px system-ui, -apple-system, "Segoe UI", "Microsoft YaHei", sans-serif';
      el.style.lineHeight = '1.6';
      el.style.textAlign = 'center';
      el.style.padding = '24px';
      el.style.whiteSpace = 'pre-wrap';
      const c = el.querySelector('.draw-progress');
      if (c && c.parentNode) c.parentNode.removeChild(c);
      el.textContent = message;
      return el;
    },
    dispose() {
      disposed = true;
      cancelAnimationFrame(rafId);
    },
  };
}
