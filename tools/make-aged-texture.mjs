// 程序化做旧：在用户贴图基础上叠加「斑驳 + 颗粒 + 边缘积垢 + 泛黄」
// 完全保留原图的透明镂空（alpha）与 1024x1024 尺寸，UV 布局零改动
// 噪声均设计为可平铺（tileable），避免柜体上重复出现接缝
import sharp from 'sharp';
import fs from 'fs';

const SRC = 'E:/room/textures/纹理.png';
const OUTDIR = 'E:/room/textures/aged';
fs.mkdirSync(OUTDIR, { recursive: true });

const W = 1024, H = 1024;
const { data: src, info } = await sharp(SRC).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
console.log('源图:', info.width + 'x' + info.height, 'channels=' + info.channels);
if (info.width !== W || info.height !== H) { console.error('尺寸不是 1024x1024，中止'); process.exit(1); }

// ---------- 可平铺的平滑噪声（网格随机值 + 双线性 smoothstep 插值 + 环绕取模） ----------
function valueNoise(gridN) {
  const g = new Float32Array(gridN * gridN);
  for (let i = 0; i < g.length; i++) g[i] = Math.random();
  const at = (x, y) => g[((y % gridN) + gridN) % gridN * gridN + (((x % gridN) + gridN) % gridN)];
  return (px, py) => {
    const fx = (px / W) * gridN, fy = (py / H) * gridN;
    const x0 = Math.floor(fx), y0 = Math.floor(fy);
    const tx = fx - x0, ty = fy - y0;
    const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
    const a = at(x0, y0) * (1 - sx) + at(x0 + 1, y0) * sx;
    const b = at(x0, y0 + 1) * (1 - sx) + at(x0 + 1, y0 + 1) * sx;
    return a * (1 - sy) + b * sy;
  };
}

// ---------- 透明区距离场：用于把污渍堆积在镂空边缘 ----------
const trans = new Uint8Array(W * H);
for (let i = 0; i < W * H; i++) trans[i] = src[i * 4 + 3] <= 128 ? 1 : 0;
const dist = new Uint8Array(W * H).fill(255);
{
  let cur = trans;
  for (let r = 1; r <= 10; r++) {
    const next = new Uint8Array(W * H);
    for (let y = 0; y < H; y++) {
      const row = y * W;
      for (let x = 0; x < W; x++) {
        const i = row + x;
        let v = cur[i];
        if (!v) {
          if ((x > 0 && cur[i - 1]) || (x < W - 1 && cur[i + 1]) ||
              (y > 0 && cur[i - W]) || (y < H - 1 && cur[i + W])) v = 1;
        }
        next[i] = v;
      }
    }
    for (let i = 0; i < W * H; i++) if (next[i] && !cur[i] && dist[i] === 255) dist[i] = r;
    cur = next;
  }
}

const octaves = [
  { n: 3, w: 1.0 }, { n: 6, w: 0.55 }, { n: 12, w: 0.3 }, { n: 24, w: 0.16 }, { n: 48, w: 0.08 },
];
const clamp = (v) => (v < 0 ? 0 : v > 255 ? 255 : Math.round(v));

function grimeWeight(r) {
  if (r === 0) return 0;      // 透明像素
  if (r === 255) return 0;    // 深处内部
  if (r <= 1) return 1;
  if (r <= 2) return 0.75;
  if (r <= 4) return 0.45;
  if (r <= 7) return 0.2;
  if (r <= 10) return 0.08;
  return 0;
}

async function buildLevel(name, cfg) {
  const noises = octaves.map((o) => ({ fn: valueNoise(o.n), w: o.w }));
  const totW = octaves.reduce((s, o) => s + o.w, 0);
  const out = Buffer.alloc(W * H * 4);

  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x, o = i * 4;
      const a = src[o + 3];
      if (a <= 128) { out[o] = 0; out[o + 1] = 0; out[o + 2] = 0; out[o + 3] = 0; continue; }

      const base = (src[o] + src[o + 1] + src[o + 2]) / 3;

      // 大尺度斑驳（陈旧不均匀）
      let blotch = 0;
      for (const nz of noises) blotch += (nz.fn(x, y) - 0.5) * nz.w;
      blotch = (blotch / totW) * 2; // -1..1

      // 细颗粒
      const grain = (Math.random() * 2 - 1) * cfg.grain;

      // 偶发小污点
      let speck = 0;
      if (Math.random() < cfg.speckP) speck = -cfg.speck;

      // 镂空边缘积垢
      const gw = grimeWeight(dist[i]);
      const edge = -gw * cfg.edge * (0.55 + 0.45 * Math.random());

      const d = cfg.dark + blotch * cfg.blotch + grain + edge + speck;

      out[o]     = clamp(base + d + cfg.tint[0]);
      out[o + 1] = clamp(base + d + cfg.tint[1]);
      out[o + 2] = clamp(base + d + cfg.tint[2]);
      out[o + 3] = a;
    }
  }

  const file = `${OUTDIR}/${name}.png`;
  await sharp(out, { raw: { width: W, height: H, channels: 4 } }).png({ compressionLevel: 9 }).toFile(file);
  const st = fs.statSync(file);
  console.log(`✓ ${name}.png  ${(st.size / 1024).toFixed(1)}KB  (暗化${cfg.dark} 斑驳±${cfg.blotch} 颗粒±${cfg.grain} 边缘积垢${cfg.edge} 色调${cfg.tint.join(',')})`);
}

await buildLevel('aged_light',  { dark: -3,  blotch: 7,  grain: 3.5, edge: 14, speck: 10, speckP: 0.0004, tint: [2, 1, -2] });
await buildLevel('aged_medium', { dark: -6,  blotch: 12, grain: 5,   edge: 24, speck: 16, speckP: 0.0008, tint: [4, 2, -5] });
await buildLevel('aged_heavy',  { dark: -10, blotch: 18, grain: 7,   edge: 34, speck: 22, speckP: 0.0014, tint: [7, 3, -9] });
console.log('输出目录:', OUTDIR);
