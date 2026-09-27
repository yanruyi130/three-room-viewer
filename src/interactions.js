import * as THREE from 'three';

// ====================================================================
// 房间点击交互（动画全部由渲染循环 clock.getDelta() 驱动，不用动画库）
//
//   1. pillow            一次性动作：上浮 0.5s → 悬停 3s（轻微浮动 + 膨胀脉动）
//                        → 平滑落回；进行中忽略点击
//   2. chair             平滑转身面向镜头（最短路径，每帧靠近 10%，开关式）
//   3. screen            屏幕贴图切换为 /screen.jpg（再点恢复，开关式）
//   4. clock             一次性动作：整体上浮悬停，ring 仅悬停阶段高频震动
//                        （±0.15rad，约 8Hz）→ 平滑落回精确复位
//   5. box → cabinet     抽屉沿自身局部 Z 轴拉出深度一半（1 秒 easeOutCubic，开关式）
//   6. fan               落地扇一键开关（点任意部位）：风叶只绕自身局部 Z 轴
//                        （rotation.z = 初始值 + 累计角度）连续旋转（渐启渐停），
//                        头部绕局部 Y 正弦摇头（±35°，4s 周期），关闭后风叶精确复位
//   7. cat               点击猫（chair 子树内）：猫头顶弹出 HTML 对话气泡
//                        （#ui-layer 覆盖层，每帧跟随猫的世界坐标投影，2.5s 后淡出）
//                        命中 cat 时只出气泡、不触发 chair 转身
//   8. note              点击便签：旋转到纸面正对镜头 → CanvasTexture 逐字手写 hello
//                        → 停留 2s → 文字淡出恢复空白 → 转回原位（一次性动作）
//   9. screen.001 (tv)   电视屏幕：播放 /tv.mp4（VideoTexture，静音循环），再点暂停并恢复原贴图
// ====================================================================

// ---------- 物体名称（GLB 节点名，按顺序查找，找到即用） ----------
// 当前 room.glb 的实际情况：
//   · 没有名为 clock 的父级分组：钟体节点叫 Back_Clock_0，ring 是它的平级节点
//   · 没有名为 chair 的节点：椅子是 Sketchfab 模型子树，根节点叫 Sketchfab_model
//   · 没有名为 box 的父级分组：cabinet（抽屉）直接挂在场景根下
//   · 没有名为 fan 的分组：落地扇的 head（含 blades 子级）与 base 平级挂在场景根
// 以后重新导出带 chair / clock / box 节点的模型时，无需改代码即可生效。
const OBJECT_NAMES = {
  pillow: ['pillow'],
  chair: ['chair', 'Sketchfab_model'], // 椅子：chair 节点 → 后备 Sketchfab_model 子树
  screen: ['screen'],
  clock: ['clock', 'Back_Clock_0'], // 钟体：clock 父级 → 后备 Back_Clock_0
  ring: ['ring'],
  box: ['box', 'cabinet'],          // 抽屉点击目标：box 父级 → 后备 cabinet 本体
  cabinet: ['cabinet'],
  // 落地扇：一个开关同时控制「风叶自转」与「头部摇头」，点整棵子树都算命中
  fan: ['fan'],                                  // 整体分组（以后导出规范结构时优先使用）
  fanHead: ['fan_head', 'head'],                 // 头部：规范名 fan_head → 后备当前实际名 head
  fanBlades: ['fblades', 'fan_blades', 'blades'], // 风叶：规范名 fblades → 后备当前实际名 blades
  fanBase: ['fan_base', 'base'],                 // 底座：fan 分组缺失时底座需单独算命中区
  // 新增交互（room.glb 已更新）
  cat: ['cat'],                                  // 猫：在 chair 子树内，命中时只触发气泡（优先级高于 chair）
  note: ['note'],                                // 便签（Sweep_Mat_0，纸面材质名 page）：转身 + 手写
  // 电视屏幕：GLTFLoader 会用 sanitizeNodeName 去掉节点名里的 '.'，
  // 所以 GLB 中的 "screen.001" 进场景后实际叫 "screen001"，两个名字都列上
  tv: ['screen001', 'screen.001', 'tv'],
};

// ---------- 抽屉配置 ----------
// 拉出方向（cabinet 自身局部坐标系的单位向量），默认局部 +Z。
// 如果实际拉出方向不对，改成：
//   局部 -Z：new THREE.Vector3(0, 0, -1)
//   局部 +X：new THREE.Vector3(1, 0, 0)    局部 -X：new THREE.Vector3(-1, 0, 0)
const DRAWER_PULL_DIRECTION = new THREE.Vector3(0, 0, 1);
// 抽屉拉出 / 推回动画时长（秒）
const DRAWER_DURATION = 1;

// ---------- 通用参数 ----------
// 鼠标按下→抬起位移小于该像素值才算点击，避免与视角拖拽混淆
const CLICK_DRAG_THRESHOLD = 5;

// ---------- 一次性动作节奏（pillow / clock：上浮 → 悬停 → 自动落回） ----------
const RISE_DURATION = 0.4;    // 上升时长（秒）
const HOLD_DURATION = 2;      // 高位悬停时长（秒）
const FALL_DURATION = 0.4;    // 下落时长（秒）

// ---------- 悬浮参数 ----------
const FLOAT_AMPLITUDE = 0.25;      // 点击后上浮的高度（相对原位置）
const HOLD_BOB_AMPLITUDE = 0.03;   // 悬停期间轻微上下浮动幅度（保持「活」感，不完全静止）
const HOLD_BOB_PERIOD = 2;         // 悬停期间浮动周期（秒）
// pillow 膨胀收缩：scale 在 1.0 ~ 1.1 之间脉动（仅悬停阶段）
const PULSE_MIN = 0;
const PULSE_MAX = 0.1;
const PULSE_PERIOD = 1.5;          // 脉动周期（秒）

// ---------- chair 转身参数 ----------
const CHAIR_TURN_FACTOR = 0.1;   // 每帧向目标角度靠近的比例
// 朝向偏移量：该椅子模型的「正面」与其局部 +Z 轴正好相差半圈（180°），
// 直接按局部 +Z 计算目标角会让椅子背对镜头，需加 Math.PI 修正。
// 若转向仍不对：差 90° 改 ±Math.PI / 2；正好对上则改回 0。
const CHAIR_FACING_OFFSET = Math.PI;
// 椅子「正面」在自身局部坐标系的朝向，默认局部 +Z。
// 配合上面的偏移量一起决定转身后是否面向镜头，可按需改成：
//   局部 -Z：new THREE.Vector3(0, 0, -1)
//   局部 +X：new THREE.Vector3(1, 0, 0)    局部 -X：new THREE.Vector3(-1, 0, 0)
const CHAIR_FORWARD_LOCAL = new THREE.Vector3(0, 0, 1);

// ---------- clock 内 ring 震动参数 ----------
const RING_AMPLITUDE = 0.15;     // 摆动幅度（弧度）
const RING_FREQUENCY = 8;        // 每秒摆动次数
const RING_AXIS = 'z';           // 摆动轴（ring 局部欧拉轴），不明显时可改 'x' / 'y'

// ---------- 落地扇参数（交互 6：一个开关同时控制风叶旋转与摇头） ----------
const FAN_INITIAL_ACTIVE = false;   // 初始开关状态：页面加载后风扇是否自动开启
const FAN_BLADES_MAX_SPEED = 18;  // 风叶满速角速度（弧度/秒），连续单向旋转、不往复
                                    // （实测观感只有预期的 0.6 倍，故按 10 / 0.6 ≈ 16.7 补偿）
const FAN_SPIN_UP_DURATION = 1.5;   // 开启后从 0 渐加速到满速的时长（秒），禁止瞬间启停
const FAN_SPIN_DOWN_DURATION = 3;   // 关闭后从当前转速渐减速到 0 的时长（秒），摇头幅度也按此时长衰减回位
const FAN_HEAD_SWING_AMPLITUDE = THREE.MathUtils.degToRad(35); // 摇头幅度：左右各 35°
const FAN_HEAD_SWING_PERIOD = 5.6;    // 摇头往复周期（秒），正弦摆动

// 风叶旋转轴：固定为节点自身的局部 Y 轴（欧拉 rotation.y）。
// ⚠️ 历史结论，勿再改回 Z：Blender 中该物体绕局部 Z 转，但 glTF 导出时轴向上转换
//    （Blender Z-up → glTF Y-up）会让浏览器里节点的局部轴与 Blender 不一致，实测正确轴为 Y。
// 全代码只允许这一行旋转逻辑：
//   fanBlades.rotation.y = fanBladesInitialRotationY + 累计角度
// 其中 fanBladesInitialRotationY 是加载时记录的初始 rotation.y。
// 禁止四元数 / quaternion.multiply / 任何会带动 x、z 轴的写法；x、z 轴全程保持初始值。
// 禁止直接 rotation.y += 无基准累加（要从初始值加偏移量，关闭后才能精确复位）。
// 风叶旋转正负号（+1 / -1）：只影响转向（顺 / 逆时针），不影响转轴。转反了改这里
const FAN_BLADES_SPIN_SIGN = 1;
// 风叶 rotation 验证日志的打印间隔（秒），避免每帧刷屏
const FAN_LOG_INTERVAL = 0.5;

// ---------- 交互 7：cat 气泡 ----------
const CAT_NODE_NAME = 'cat';                // 猫节点名（在 chair 子树内，命中优先级高于 chair）
const CAT_BUBBLE_TEXT = '喵o(=•ェ•=)m';     // 气泡文案
const CAT_BUBBLE_DURATION = 2.5;            // 气泡显示时长（秒），到时淡出消失（淡出由 CSS transition 完成）
const CAT_BUBBLE_OFFSET_RATIO = 0.08;       // 气泡相对猫头顶的额外上移量 = 猫世界高度 × 该比例

// ---------- 交互 8：note 手写 ----------
const NOTE_TEXT = 'hello';                  // 要手写的内容（逐字母描边）
const NOTE_CANVAS_SIZE = 512;               // 画布边长（note 贴图分辨率）
const NOTE_PAPER_COLOR = '#d9d9d2';         // 纸面底色（原 page 贴图是一张空白纸，取同色）
const NOTE_INK_COLOR = '#3a3a3a';           // 笔迹颜色：深灰
const NOTE_INK_WIDTH_RATIO = 0.14;          // 笔迹粗细 = 字格宽度 × 该比例（越大越粗）
const NOTE_LETTER_DURATION = 0.4;           // 每个字母的手写时长（秒）
const NOTE_HOLD_DURATION = 2.5;             // 写完停留时长（秒），随后平滑回到原位
const NOTE_TEXT_MARGIN = 0.12;              // 文字相对纸面 UV 区域的内缩比例
const NOTE_TEXTURE_FLIP_Y = true;           // 与 screen 一致；若文字上下颠倒改成 false
const NOTE_GLYPH_WIDTH_FIX = 0.72;          // 字形横向补偿：画布是正方形而纸面是竖长方形，
                                            // 直接画会显得字太高，压缩字形宽度让比例正常
const NOTE_PAGE_MATERIAL = 'page';          // 写字的目标材质名（note 网格的纸面材质）

// ---------- 交互 8：note 观赏位（点击后移到镜头前、基本铺满屏幕） ----------
const NOTE_VIEW_DISTANCE = 1.2;             // 观赏位：从相机沿视线方向前进的距离（米）。
                                            // 太近会被相机近平面裁掉，画面缺一块就加大它
const NOTE_VIEW_SCALE = 1.55;               // 观赏时的放大倍数（相对初始尺寸）。
                                            // 纸面本身是 0.311m × 0.433m 的竖长方形，放大 1.55 倍时
                                            // 实测占屏幕高度约 75%（改大就会上下被裁）
const NOTE_MOVE_DURATION = 0.8;             // 移到观赏位的时长（秒），easeInOutCubic
const NOTE_RETURN_DURATION = 0.8;           // 回到原位的时长（秒），easeInOutCubic
// 文字朝上的方向（note 局部坐标）：由纸面 UV 反推 —— UV 的 +v 对应局部 -Z，
// 而画布 y 轴向下（flipY = true 时画布向上 = +v），所以文字朝上 = 局部 -Z。
// 若观赏位上文字是倒的 / 转了 90°，改这里；若把 NOTE_TEXTURE_FLIP_Y 改成 false，这里要改成 (0, 0, 1)
const NOTE_TEXT_UP_LOCAL = new THREE.Vector3(0, 0, -1);
// 观赏时看到的是纸背（写不上字）时改成 true，把纸面法线取反
const NOTE_FLIP_FACE = false;

// ---------- 交互 9：tv 视频贴图 ----------
const TV_VIDEO_URL = '/tv.mp4';             // 电视播放的视频（缺失时控制台提示，不崩溃）
const TV_TEXTURE_FLIP_Y = true;             // 与 screen 一致；若画面上下颠倒改成 false
const TV_FIT_UV_RECT = true;                // 把视频铺满屏幕的 UV 子区域，避免只显示视频一角

// 视频画面旋转（弧度）：画面方向不对时只改这一个常量微调。
//   -Math.PI / 2 → 顺时针 90°（three.js 里 rotation 正值为逆时针，所以顺时针要用负值）
//   Math.PI / 2  → 逆时针 90°      0 → 不旋转      Math.PI → 180°
// 取 ±π/2 的整数倍时画面能精确铺满屏幕（脚本按角度自动换算 repeat / offset）；
// 其它角度也能转，但会绕贴图中心旋转、四角露黑边。
const TV_TEXTURE_ROTATION = -Math.PI / 2;

// ---------- screen 换图 ----------
const SCREEN_TEXTURE_URL = '/screen.jpg';

// 点击时的控制台提示文案（一次性动作为字符串，开关式为 [开启, 关闭])
const LOG_TEXTS = {
  pillow: 'pillow 上浮，悬停 3 秒后自动落回',
  clock: 'clock 闹钟响起，悬停 3 秒后自动平息',
  chair: ['chair 转向镜头', 'chair 转回原位'],
  box: ['抽屉拉出', '抽屉推回'],
  fan: ['落地扇开启：风叶渐加速旋转 + 头部摇头', '落地扇关闭：风叶渐停 + 摇头平滑回位'],
  cat: 'cat 弹出对话气泡',
  note: 'note 移到镜头前并手写 hello',
  tv: ['电视开始播放视频', '电视暂停并恢复原贴图'],
};

function easeOutCubic(t) {
  return 1 - Math.pow(1 - t, 3);
}

function easeInOutCubic(t) {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

// 角度差归一化到 (-π, π]，保证最短旋转路径（处理 2π 回绕）
function shortestAngleDiff(target, current) {
  const TWO_PI = Math.PI * 2;
  let diff = (target - current) % TWO_PI;
  if (diff > Math.PI) diff -= TWO_PI;
  if (diff < -Math.PI) diff += TWO_PI;
  return diff;
}

function isDescendantOf(node, ancestor) {
  let parent = node.parent;
  while (parent) {
    if (parent === ancestor) return true;
    parent = parent.parent;
  }
  return false;
}

// ---------- note 手写：字母笔画表 ----------
// 每个字母 = 若干「笔画」，每条笔画是单位方格内的折线点列（x 向右 0~1、y 向下 0~1）。
// 手写动画按笔画顺序、沿折线弧长逐步描出，所以点越密曲线越顺滑。
function makeCircleStrokes(cx, cy, rx, ry, startAngle) {
  const pts = [];
  const N = 28;
  for (let i = 0; i <= N; i++) {
    const a = startAngle + (i / N) * Math.PI * 2;
    pts.push([cx + rx * Math.cos(a), cy + ry * Math.sin(a)]);
  }
  return pts;
}

const NOTE_LETTER_STROKES = {
  h: [
    [[0.12, 0.06], [0.12, 0.94]],
    [[0.12, 0.52], [0.32, 0.32], [0.5, 0.36], [0.58, 0.56], [0.58, 0.94]],
  ],
  e: (() => {
    // 生成顺滑手写 e：先横杠起笔向左 → 绕过顶部沿右侧下来兜到底部 → 右下小尾巴
    const pts = [
      // 横杠（e 的开口横，从右向左，略带上弧显得自然）
      [0.60, 0.52], [0.45, 0.48], [0.30, 0.49], [0.20, 0.54],
    ];
    // 主体圈：椭圆弧约 243°，26 个点保证曲线顺滑（与 o 的 makeCircleStrokes 同思路）
    const cx = 0.40, cy = 0.60, rx = 0.21, ry = 0.33;
    const N = 26;
    const start = Math.PI;         // 左侧起弧（接横杠左端）
    const sweep = Math.PI * 1.35; // 到右下方收笔，不闭合整圈
    for (let i = 1; i <= N; i++) {
      const a = start + (i / N) * sweep;
      pts.push([cx + rx * Math.cos(a), cy + ry * Math.sin(a)]);
    }
    // 收尾小尾巴（微微上扬，像手写收笔）
    pts.push([0.56, 0.90], [0.62, 0.86]);
    return [pts];
  })(),
  l: [
    [[0.44, 0.06], [0.44, 0.88], [0.58, 0.82]],
  ],
  o: [makeCircleStrokes(0.5, 0.58, 0.3, 0.36, -Math.PI / 2)],
};

// 折线总弧长
function strokeLength(points) {
  let len = 0;
  for (let i = 1; i < points.length; i++) {
    len += Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
  }
  return len;
}

// 只描出折线前 len 段弧长（模拟笔尖走到哪里画到哪里），不 stroke，由调用方设置笔迹样式
function tracePartialPath(ctx, points, len) {
  ctx.beginPath();
  ctx.moveTo(points[0][0], points[0][1]);
  let remain = len;
  for (let i = 1; i < points.length; i++) {
    const dx = points[i][0] - points[i - 1][0];
    const dy = points[i][1] - points[i - 1][1];
    const seg = Math.hypot(dx, dy);
    if (seg <= remain) {
      ctx.lineTo(points[i][0], points[i][1]);
      remain -= seg;
    } else {
      const t = remain / seg;
      ctx.lineTo(points[i - 1][0] + dx * t, points[i - 1][1] + dy * t);
      break;
    }
  }
}

// 在字格 (x, y, w, h) 内按进度 p（0~1）描出一个字母
function drawLetterInCell(ctx, strokes, x, y, w, h, p) {
  const padY = h * 0.06;
  const centerX = x + w / 2;
  const sx = (u) => centerX + (u - 0.5) * w * NOTE_GLYPH_WIDTH_FIX;
  const sy = (v) => y + padY + v * (h - padY * 2);
  const scaled = strokes.map((stroke) => stroke.map(([u, v]) => [sx(u), sy(v)]));
  const lens = scaled.map(strokeLength);
  let budget = lens.reduce((a, b) => a + b, 0) * p;
  for (let i = 0; i < scaled.length && budget > 0; i++) {
    tracePartialPath(ctx, scaled[i], Math.min(lens[i], budget));
    // 先描一层淡而粗的「墨迹晕染」，再描实笔，得到笔迹粗细感
    ctx.lineWidth = w * NOTE_INK_WIDTH_RATIO * 1.9;
    ctx.strokeStyle = 'rgba(58, 58, 58, 0.16)';
    ctx.stroke();
    ctx.lineWidth = w * NOTE_INK_WIDTH_RATIO;
    ctx.strokeStyle = NOTE_INK_COLOR;
    ctx.stroke();
    budget -= lens[i];
  }
}

// 网格 UV 范围（用于把文字限制在纸面真正可见的区域，避免被裁掉）
function computeUvBounds(geometry) {
  const uv = geometry?.getAttribute?.('uv');
  if (!uv) return null;
  let uMin = Infinity;
  let uMax = -Infinity;
  let vMin = Infinity;
  let vMax = -Infinity;
  for (let i = 0; i < uv.count; i++) {
    const u = uv.getX(i);
    const v = uv.getY(i);
    if (u < uMin) uMin = u;
    if (u > uMax) uMax = u;
    if (v < vMin) vMin = v;
    if (v > vMax) vMax = v;
  }
  if (!Number.isFinite(uMin) || uMax - uMin < 1e-6 || vMax - vMin < 1e-6) return null;
  return { uMin, uMax, vMin, vMax };
}

// 按旋转角度算出「把贴图精确铺满网格 UV 子区域」所需的 repeat / offset。
//
// three.js 的 UV 变换实际是（见 Matrix3.setUvTransform）：
//     uv' = S · R(-rotation) · (uv - center) + center + offset
// 即「先绕 center 旋转，再缩放 / 平移」，rotation 正值是逆时针。
// 因为屏幕 quad 的 UV 只占贴图的一小块（非 0~1），若照搬 rotation 会绕 center
// 把画面转出可见区域（整屏变黑），所以这里按旋转角度反推 repeat / offset，
// 保证旋转后画面仍然正好铺满该 UV 子区域。
// rotation 取 ±π/2 的整数倍时可精确铺满；其它角度按最近的 90° 整数倍处理。
function computeUvRectFit(uv, rotation, center = 0.5) {
  const w = uv.uMax - uv.uMin;
  const h = uv.vMax - uv.vMin;
  const a = (uv.uMin + uv.uMax) / 2 - center; // UV 子区域中心相对旋转中心的偏移
  const b = (uv.vMin + uv.vMax) / 2 - center;
  // 旋转折算成 0~3 个 90° 步（负数也取模到 0~3）
  const quarter = ((Math.round(rotation / (Math.PI / 2)) % 4) + 4) % 4;

  if (quarter === 1) {
    // 逆时针 90°：u / v 轴互换
    return { repeat: [1 / h, 1 / w], offset: [-b / h, a / w] };
  }
  if (quarter === 3) {
    // 顺时针 90°：u / v 轴互换（TV_TEXTURE_ROTATION = -π/2 走这里）
    return { repeat: [1 / h, 1 / w], offset: [b / h, -a / w] };
  }
  if (quarter === 2) {
    // 180°
    return { repeat: [1 / w, 1 / h], offset: [a / w, b / h] };
  }
  // 0°：等同不旋转时的铺满逻辑
  return { repeat: [1 / w, 1 / h], offset: [-a / w, -b / h] };
}

// 节点在其自身局部坐标下的包围盒（用几何 bbox 变换后求并集，比世界 AABB 可靠）
function computeLocalBox(node) {
  node.updateWorldMatrix(true, true);
  const toLocal = new THREE.Matrix4().copy(node.matrixWorld).invert();
  const m = new THREE.Matrix4();
  const box = new THREE.Box3();
  node.traverse((child) => {
    if (!child.isMesh || !child.geometry) return;
    child.geometry.computeBoundingBox();
    m.multiplyMatrices(toLocal, child.matrixWorld);
    box.union(child.geometry.boundingBox.clone().applyMatrix4(m));
  });
  return box.isEmpty() ? null : box;
}

// ---------- 一次性动作各阶段的动画量（阶段边界处数值连续，无跳变） ----------
// holding 阶段的悬浮高度：目标高度 + 轻微正弦浮动
function holdHeight(time) {
  return FLOAT_AMPLITUDE + Math.sin(time * ((Math.PI * 2) / HOLD_BOB_PERIOD)) * HOLD_BOB_AMPLITUDE;
}

// holding 阶段 pillow 的脉动量：初相 -π/2 使其从 0 开始，与上升末端 scale=1 连续
function holdPulse(time) {
  const mid = (PULSE_MAX + PULSE_MIN) / 2;
  const range = (PULSE_MAX - PULSE_MIN) / 2;
  return mid + range * Math.sin(time * ((Math.PI * 2) / PULSE_PERIOD) - Math.PI / 2);
}

// holding 阶段 ring 的震动量：sin 从 0 起，与上升末端静止连续
function holdShake(time) {
  return Math.sin(time * Math.PI * 2 * RING_FREQUENCY) * RING_AMPLITUDE;
}

export function setupRoomInteractions({ camera, canvas, room }) {
  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  const textureLoader = new THREE.TextureLoader();
  const tmpVec = new THREE.Vector3();
  const tmpVec2 = new THREE.Vector3();
  const tmpVec3 = new THREE.Vector3();
  const tmpVec4 = new THREE.Vector3();
  const tmpVec5 = new THREE.Vector3();
  const tmpVec6 = new THREE.Vector3();
  const tmpQuat = new THREE.Quaternion();
  const tmpQuat2 = new THREE.Quaternion();
  const tmpQuat3 = new THREE.Quaternion();
  const tmpBox3 = new THREE.Box3();
  const yawQuat = new THREE.Quaternion();
  const UP_AXIS = new THREE.Vector3(0, 1, 0);

  // ---------- 查找交互物体 ----------
  function findObject(names) {
    for (const name of names) {
      const found = room.getObjectByName(name);
      if (found) return found;
    }
    return null;
  }

  // 在指定子树内按名单查找节点（优先级从前往后）。
  // 风扇的 head / blades 用它查找，避免场景里其他模型有同名节点时误绑
  function findDescendant(root, names) {
    if (!root) return null;
    for (const name of names) {
      let found = null;
      root.traverse((child) => {
        if (!found && child.name === name) found = child;
      });
      if (found) return found;
    }
    return null;
  }

  const pillowNode = findObject(OBJECT_NAMES.pillow);
  const chairNode = findObject(OBJECT_NAMES.chair);
  const screenNode = findObject(OBJECT_NAMES.screen);
  const clockNode = findObject(OBJECT_NAMES.clock);
  const ringNode = findObject(OBJECT_NAMES.ring);
  const boxNode = findObject(OBJECT_NAMES.box);
  const cabinetNode = findObject(OBJECT_NAMES.cabinet);
  const catNode = findObject(OBJECT_NAMES.cat);   // 猫：在 chair 子树内
  const noteNode = findObject(OBJECT_NAMES.note); // 便签
  const tvNode = findObject(OBJECT_NAMES.tv);     // 电视屏幕（screen.001，与 screen 靠精确名区分）

  // ---------- 风扇节点查找 ----------
  // 当前 GLB 没有 fan 分组：head（含 blades 子级）与 base 平级挂场景根，
  // 命中区取 head 子树 + base；以后导出规范结构 fan → base → head 后自动改为整棵 fan 子树
  const fanRootNode = findObject(OBJECT_NAMES.fan);
  const fanHeadNode = fanRootNode
    ? findDescendant(fanRootNode, OBJECT_NAMES.fanHead)
    : findObject(OBJECT_NAMES.fanHead);
  const fanBladesNode = fanHeadNode
    ? findDescendant(fanHeadNode, OBJECT_NAMES.fanBlades) // blades 是 head 子级，在 head 子树内找
    : fanRootNode
      ? findDescendant(fanRootNode, OBJECT_NAMES.fanBlades)
      : findObject(OBJECT_NAMES.fanBlades);
  const fanBaseNode = fanRootNode
    ? findDescendant(fanRootNode, OBJECT_NAMES.fanBase)
    : findObject(OBJECT_NAMES.fanBase);
  // 命中区：点风扇任意部位（头部 / 风叶 / 底座）都触发开关
  const fanHitRoots = fanRootNode ? [fanRootNode] : [fanHeadNode, fanBaseNode].filter(Boolean);

  [
    ['pillow', pillowNode], ['chair', chairNode], ['screen', screenNode],
    ['clock', clockNode], ['ring', ringNode], ['box', boxNode], ['cabinet', cabinetNode],
    ['cat', catNode], ['note', noteNode], ['tv（screen.001）', tvNode],
  ].forEach(([label, node]) => {
    if (!node) console.warn(`[交互] 未找到节点：${label}（当前 GLB 中不存在该名称，相关交互不生效）`);
  });

  // 风扇节点缺失提示（无 fan 分组属正常后备情况，不单独提示）
  const fanWarns = [
    ['fan head（摇头动画节点）', fanHeadNode],
    ['fan blades（风叶动画节点）', fanBladesNode],
  ];
  if (!fanRootNode) fanWarns.push(['fan base（底座命中区）', fanBaseNode]);
  fanWarns.forEach(([label, node]) => {
    if (!node) console.warn(`[交互] 未找到节点：${label}（当前 GLB 中不存在该名称，相关交互不生效）`);
  });

  // ---------- 交互状态（初始 transform 作为复位基准） ----------
  // 开关式交互（chair / screen / box）：再点一次回原位
  function createToggleState(key, node) {
    return {
      type: 'toggle',
      key,
      node,
      active: false,
      initialPosition: node.position.clone(),
      initialRotation: node.rotation.clone(),
      initialScale: node.scale.clone(),
    };
  }

  // 一次性动作状态（pillow / clock）：idle → rising → holding → falling → idle
  function createOneshotState(key, node) {
    return {
      type: 'oneshot',
      key,
      node,
      phase: 'idle',
      phaseTime: 0,
      initialPosition: node.position.clone(),
      initialRotation: node.rotation.clone(),
      initialScale: node.scale.clone(),
      // 进入下落阶段瞬间的实际动画量，回落从它平滑衰减到 0，保证无跳变
      fallStartHeight: 0,
      fallStartPulse: 0,
      fallStartShake: 0,
    };
  }

  const pillowState = pillowNode && createOneshotState('pillow', pillowNode);
  const chairState = chairNode && createToggleState('chair', chairNode);
  if (chairState) {
    chairState.initialQuaternion = chairNode.quaternion.clone();
    chairState.currentYaw = 0; // 相对初始朝向的额外世界 Y 轴偏航角
  }
  const clockState = clockNode && createOneshotState('clock', clockNode);
  const boxState = (boxNode || cabinetNode) && {
    type: 'toggle',
    key: 'box',
    node: boxNode || cabinetNode,
    active: false,
  };

  // screen：材质换图（贴图异步加载）
  const screenState = screenNode && {
    type: 'toggle',
    key: 'screen',
    node: screenNode,
    active: false,
    loading: false,
    texture: null,
    meshEntries: new Map(), // mesh -> 原始贴图（材质克隆前保存）
  };

  // 风扇（交互 6）：一个开关同时驱动「风叶自转」与「头部摇头」两组动画，
  // 动画量分别作用在 blades 的局部 Z 轴与 head.rotation.y 上，互不覆盖
  const fanState = fanHitRoots.length > 0 && {
    type: 'toggle',
    key: 'fan',
    node: fanRootNode || fanHeadNode,
    active: FAN_INITIAL_ACTIVE,
    head: fanHeadNode && {
      node: fanHeadNode,
      initialRotationY: fanHeadNode.rotation.y, // 摇头只叠加在局部 Y 轴上，其余轴保持初始值
    },
    blades: fanBladesNode && {
      node: fanBladesNode,
      // 加载时记录的初始 rotation.y，作为复位基准（x / z 轴另存初始值仅用于日志比对）
      initialRotationY: fanBladesNode.rotation.y,
      initialRotationX: fanBladesNode.rotation.x,
      initialRotationZ: fanBladesNode.rotation.z,
      angle: 0,          // 相对初始 rotation.y 的累计角度（弧度）
      spinDownFrom: 0,   // 关闭瞬间的累计角度（减速复位起点）
      spinDownTo: 0,     // 减速复位终点（最近的 2π 整数倍，与初始朝向完全重合）
      settled: true,     // 是否已停稳（用于减速结束后打一条收尾验证日志）
    },
    speed: 0,          // 风叶当前角速度（弧度/秒）
    swingAmp: 0,       // 摇头幅度倍率 0~1，渐入渐出保证开关瞬间无跳变
    swingPhase: 0,     // 摇头正弦相位（秒）
    transitionTime: 0, // 距最近一次开关切换经过的时间（秒）
    speedFrom: 0,      // 切换瞬间的角速度（缓动起点，中途再切换也连续）
    swingAmpFrom: 0,   // 切换瞬间的摇头幅度倍率
  };

  // clock 的 ring：当前模型里与钟体平级，需跟随钟体一起浮动；
  // 若以后 ring 挂在 clock 子级下，则由父节点带动，无需单独浮动
  if (clockState && ringNode) {
    clockState.ring = {
      node: ringNode,
      separate: !isDescendantOf(ringNode, clockState.node),
      initialPosition: ringNode.position.clone(),
      initialRotation: ringNode.rotation.clone(),
    };
  }

  // 抽屉：用 Box3 计算拉出距离（沿拉出方向尺寸的一半）
  if (boxState && cabinetNode) {
    boxState.cabinet = cabinetNode;
    boxState.cabinetInitialPosition = cabinetNode.position.clone();
    boxState.progress = 0;
    const bounds = new THREE.Box3().setFromObject(cabinetNode);
    const size = bounds.getSize(new THREE.Vector3());
    cabinetNode.getWorldQuaternion(tmpQuat);
    // 拉出方向从 cabinet 局部坐标转到世界（position 在父级空间中修改）
    boxState.pullDirectionWorld = DRAWER_PULL_DIRECTION.clone().applyQuaternion(tmpQuat).normalize();
    boxState.pullDistance = Math.abs(size.dot(boxState.pullDirectionWorld)) / 2;
  }

  // ================= 交互 7：cat 气泡 =================
  const uiLayer = document.getElementById('ui-layer');
  const catBubble = uiLayer ? document.createElement('div') : null;
  if (catBubble) {
    catBubble.className = 'cat-bubble';
    catBubble.textContent = CAT_BUBBLE_TEXT;
    uiLayer.appendChild(catBubble);
  }

  const catState = catNode && {
    type: 'bubble',
    key: 'cat',
    node: catNode,
    visible: false,
    timeLeft: 0,
    localAnchor: new THREE.Vector3(), // 猫头顶在 cat 局部坐标中的位置（跟随 chair 转动）
    offsetY: 0,                       // 世界空间额外上移量
  };
  if (catState) {
    // 猫头顶 = 猫世界包围盒顶面中心；转成 cat 局部坐标，之后每帧 localToWorld 跟随椅子转动
    const catBox = new THREE.Box3().setFromObject(catNode);
    if (!catBox.isEmpty()) {
      const catSize = catBox.getSize(new THREE.Vector3());
      const topWorld = new THREE.Vector3(
        (catBox.min.x + catBox.max.x) / 2,
        catBox.max.y,
        (catBox.min.z + catBox.max.z) / 2
      );
      catState.offsetY = catSize.y * CAT_BUBBLE_OFFSET_RATIO;
      catState.localAnchor.copy(catNode.worldToLocal(topWorld.clone()));
    }
  }

  // ================= 交互 8：note 手写 =================
  // note 网格（Sweep_Mat_0）含 board（硬纸板）+ page（空白纸面），写字只换 page 材质贴图
  function findMaterialMesh(root, materialName) {
    let found = null;
    root.traverse((child) => {
      if (found || !child.isMesh) return;
      const materials = Array.isArray(child.material) ? child.material : [child.material];
      if (materials.some((m) => m && m.name === materialName)) found = child;
    });
    return found;
  }

  const notePageMesh = noteNode ? findMaterialMesh(noteNode, NOTE_PAGE_MATERIAL) : null;
  let noteCanvas = null;
  let noteCtx = null;
  let noteTexture = null;
  let noteTextRect = null; // 文字绘制区域（画布像素）
  let noteNormalLocal = new THREE.Vector3(0, 1, 0);

  if (noteNode && notePageMesh) {
    noteCanvas = document.createElement('canvas');
    noteCanvas.width = NOTE_CANVAS_SIZE;
    noteCanvas.height = NOTE_CANVAS_SIZE;
    noteCtx = noteCanvas.getContext('2d');
    noteTexture = new THREE.CanvasTexture(noteCanvas);
    noteTexture.colorSpace = THREE.SRGBColorSpace;
    noteTexture.flipY = NOTE_TEXTURE_FLIP_Y;

    // 纸面几何最薄的轴 = 纸面法线（该模型为局部 +Y，纸面朝上平放）
    notePageMesh.geometry.computeBoundingBox();
    const pageSize = notePageMesh.geometry.boundingBox.getSize(new THREE.Vector3());
    if (pageSize.x <= pageSize.y && pageSize.x <= pageSize.z) noteNormalLocal = new THREE.Vector3(1, 0, 0);
    else if (pageSize.y <= pageSize.z) noteNormalLocal = new THREE.Vector3(0, 1, 0);
    else noteNormalLocal = new THREE.Vector3(0, 0, 1);

    // 文字区域 = 纸面 UV 范围（内缩 NOTE_TEXT_MARGIN），避免文字画到贴图外被裁掉
    const uv = computeUvBounds(notePageMesh.geometry);
    const S = NOTE_CANVAS_SIZE;
    const u0 = (uv ? uv.uMin : 0) * S;
    const u1 = (uv ? uv.uMax : 1) * S;
    const v0 = (uv ? uv.vMin : 0) * S;
    const v1 = (uv ? uv.vMax : 1) * S;
    // flipY = true 时，UV 的 v 轴与画布的 y 轴相反
    const y0 = NOTE_TEXTURE_FLIP_Y ? S - v1 : v0;
    const y1 = NOTE_TEXTURE_FLIP_Y ? S - v0 : v1;
    noteTextRect = {
      x: u0 + (u1 - u0) * NOTE_TEXT_MARGIN,
      y: y0 + (y1 - y0) * NOTE_TEXT_MARGIN,
      w: (u1 - u0) * (1 - NOTE_TEXT_MARGIN * 2),
      h: (y1 - y0) * (1 - NOTE_TEXT_MARGIN * 2),
    };

    const pageMaterials = Array.isArray(notePageMesh.material)
      ? notePageMesh.material
      : [notePageMesh.material];
    pageMaterials.forEach((m) => {
      m.map = noteTexture; // 原贴图（空白纸）被画布取代
      m.needsUpdate = true;
    });
    // 初始化为空白纸面
    drawNote(0, 1);
  } else if (noteNode) {
    console.warn(`[交互] note 未找到材质名为 "${NOTE_PAGE_MATERIAL}" 的纸面网格，写字动画不生效（移到镜头前仍可用）`);
  }

  const noteState = noteNode && {
    type: 'note',
    key: 'note',
    node: noteNode,
    phase: 'idle',   // idle → moving → writing → holding → returning → idle
    phaseTime: 0,
    letterProgress: 0,                  // 已写到第几个字母（可含小数）
    // 原始 transform（回到原位时整套精确复位用）
    initialPosition: noteNode.position.clone(),
    initialQuaternion: noteNode.quaternion.clone(),
    initialScale: noteNode.scale.clone(),
    // 观赏位（点击时算好）
    viewPoint: new THREE.Vector3(),     // 观赏位世界坐标
    viewPosition: new THREE.Vector3(),  // 观赏位对应的「父级局部」节点位置
    viewScale: new THREE.Vector3(),
    viewQuaternion: new THREE.Quaternion(), // 正对镜头时的目标朝向
    // 各阶段起点
    moveStartPosition: new THREE.Vector3(),
    moveStartScale: new THREE.Vector3(),
    moveStartQuaternion: new THREE.Quaternion(),
    returnStartQuaternion: new THREE.Quaternion(),
    normalLocal: noteNormalLocal,       // 纸面法线（note 局部坐标系）
  };

  // 画布重绘：letterProgress 为「已写到第几个字母」（可含小数），alpha 为墨迹整体透明度
  function drawNote(letterProgress, alpha) {
    if (!noteCtx || !noteTexture) return;
    const S = NOTE_CANVAS_SIZE;
    noteCtx.setTransform(1, 0, 0, 1, 0, 0);
    noteCtx.globalAlpha = 1;
    noteCtx.fillStyle = NOTE_PAPER_COLOR;
    noteCtx.fillRect(0, 0, S, S);
    if (alpha > 0 && noteTextRect) {
      const rect = noteTextRect;
      const cellW = rect.w / NOTE_TEXT.length;
      const done = Math.floor(letterProgress);
      noteCtx.globalAlpha = alpha;
      noteCtx.lineCap = 'round';
      noteCtx.lineJoin = 'round';
      for (let i = 0; i < NOTE_TEXT.length; i++) {
        const p = i < done ? 1 : i === done ? letterProgress - done : 0;
        if (p <= 0) continue;
        const strokes = NOTE_LETTER_STROKES[NOTE_TEXT[i]];
        if (strokes) drawLetterInCell(noteCtx, strokes, rect.x + i * cellW, rect.y, cellW, rect.h, p);
      }
      noteCtx.globalAlpha = 1;
    }
    noteTexture.needsUpdate = true;
  }

  // ================= 交互 9：tv 视频贴图 =================
  const tvState = tvNode && {
    type: 'toggle',
    key: 'tv',
    node: tvNode,
    active: false,
    errored: false,
    video: null,
    texture: null,
    meshEntries: new Map(), // mesh -> 原始 map / emissiveMap（材质克隆前保存）
  };
  if (tvState) {
    const video = document.createElement('video');
    video.src = TV_VIDEO_URL;
    video.loop = true;
    video.muted = true;          // 静音才能自动播放（浏览器策略）
    video.playsInline = true;
    video.preload = 'auto';
    video.style.display = 'none';
    document.body.appendChild(video);

    const videoTexture = new THREE.VideoTexture(video);
    videoTexture.colorSpace = THREE.SRGBColorSpace;
    videoTexture.flipY = TV_TEXTURE_FLIP_Y;

    // 画面旋转：旋转中心 = 贴图中心；顺时针 90° 用负值（见顶部 TV_TEXTURE_ROTATION）
    videoTexture.center.set(0.5, 0.5);
    videoTexture.rotation = TV_TEXTURE_ROTATION;

    // 屏幕 quad 只用了贴图的一小块 UV 区域：把视频映射到该区域，画面才铺满、不只剩一角。
    // 旋转与铺满必须一起算，否则画面会绕中心转出可见区域（整屏变黑）。
    if (TV_FIT_UV_RECT) {
      let tvGeometry = null;
      tvNode.traverse((child) => {
        if (!tvGeometry && child.isMesh) tvGeometry = child.geometry;
      });
      const uv = tvGeometry && computeUvBounds(tvGeometry);
      if (uv) {
        const fit = computeUvRectFit(uv, TV_TEXTURE_ROTATION);
        videoTexture.repeat.set(fit.repeat[0], fit.repeat[1]);
        videoTexture.offset.set(fit.offset[0], fit.offset[1]);
      }
    }
    videoTexture.needsUpdate = true;

    video.addEventListener('canplay', () => {
      tvState.errored = false;
    });
    video.addEventListener('error', () => {
      // 参照 screen 的容错写法：视频缺失只提示、不崩溃，并恢复原贴图
      tvState.errored = true;
      tvState.active = false;
      restoreTvTexture();
      console.warn(`请先放置视频：${TV_VIDEO_URL} 加载失败，电视保持原样`);
    });

    tvState.video = video;
    tvState.texture = videoTexture;
  }

  function applyTvTexture() {
    if (!tvState?.texture) return;
    tvNode.traverse((child) => {
      if (!child.isMesh) return;
      const materials = Array.isArray(child.material) ? child.material : [child.material];
      if (!tvState.meshEntries.has(child)) {
        // 克隆材质，避免 GLB 内共享材质时把视频贴到别的物体上
        tvState.meshEntries.set(
          child,
          materials.map((m) => ({ map: m.map, emissiveMap: m.emissiveMap }))
        );
        child.material = Array.isArray(child.material)
          ? child.material.map((m) => m.clone())
          : child.material.clone();
      }
      const current = Array.isArray(child.material) ? child.material : [child.material];
      current.forEach((m) => {
        m.map = tvState.texture;
        m.emissiveMap = tvState.texture; // 电视屏幕带自发光，map 与 emissiveMap 一起换
        m.needsUpdate = true;
      });
    });
  }

  function restoreTvTexture() {
    if (!tvState) return;
    tvState.meshEntries.forEach((originals, mesh) => {
      const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      materials.forEach((m, i) => {
        m.map = originals[i].map;
        m.emissiveMap = originals[i].emissiveMap;
        m.needsUpdate = true;
      });
    });
  }

  function handleTvToggle() {
    if (!tvState) return;
    if (tvState.active) {
      if (tvState.errored) {
        tvState.active = false; // 视频不可用：本次点击不生效
        return;
      }
      const played = tvState.video.play();
      if (played && played.catch) played.catch(() => {}); // 自动播放被拒也不影响交互
      applyTvTexture();
    } else {
      tvState.video.pause();
      restoreTvTexture();
    }
  }

  // ================= 交互 7：cat 气泡每帧跟随 =================
  // 把猫头顶的世界坐标投影到屏幕，气泡底边中点贴住头顶（猫会随椅子转身而移动）
  function updateCatBubble(delta) {
    if (!catState || !catBubble) return;
    if (catState.visible) {
      catState.timeLeft -= delta;
      if (catState.timeLeft <= 0) {
        catState.visible = false;
        catBubble.classList.remove('visible'); // 由 CSS transition 完成淡出
      }
    }
    // 椅子可能刚被转动，这里刷新世界矩阵，保证投影用的是最新位置
    catState.node.updateWorldMatrix(true, false);
    const anchorWorld = catState.node.localToWorld(catState.localAnchor.clone());
    anchorWorld.y += catState.offsetY;
    anchorWorld.project(camera);
    const x = (anchorWorld.x * 0.5 + 0.5) * window.innerWidth;
    const y = (-anchorWorld.y * 0.5 + 0.5) * window.innerHeight;
    // 先平移到屏幕坐标，再左移半个气泡宽、上移整个气泡高，使尾巴正对猫头顶
    catBubble.style.transform = `translate(${x}px, ${y}px) translate(-50%, -100%)`;
  }

  // ================= 交互 8：note 移到镜头前观赏 + 手写每帧推进 =================

  // 计算「纸面正对镜头且文字朝上」时 note 相对父级的局部四元数（每帧重算，镜头动了便签跟着转）：
  //   1) 把纸面法线转到「从便签指向镜头」的方向
  //   2) 再绕法线滚转，让文字朝上方向对齐屏幕上方（保证字是正的，不是躺倒/倒着的）
  function computeNoteViewQuaternion(out) {
    const node = noteState.node;
    node.updateWorldMatrix(true, false);

    node.getWorldPosition(tmpVec);
    const fNormal = tmpVec2.copy(camera.position).sub(tmpVec).normalize(); // 纸面法线要指向相机
    const nLocal = tmpVec3.copy(noteState.normalLocal);
    if (NOTE_FLIP_FACE) nLocal.negate();

    // 1) 法线对准相机
    const qNormal = tmpQuat.setFromUnitVectors(nLocal, fNormal);

    // 2) 绕法线滚转，把文字朝上方向转到屏幕上方（相机无滚转时屏幕上方就是 camera.up）
    const textUp = tmpVec4.copy(NOTE_TEXT_UP_LOCAL).applyQuaternion(qNormal);
    const screenUp = tmpVec5.copy(camera.up).normalize();
    screenUp.addScaledVector(fNormal, -screenUp.dot(fNormal)); // 去掉沿法线的分量，保证正交
    if (screenUp.lengthSq() < 1e-6) {
      // 相机几乎正对纸面法线（极端俯视）时上面会退化成零向量，换一个参考轴
      screenUp.set(0, 0, 1).addScaledVector(fNormal, -fNormal.z);
      if (screenUp.lengthSq() < 1e-6) screenUp.set(1, 0, 0).addScaledVector(fNormal, -fNormal.x);
    }
    screenUp.normalize();
    // 绕法线从 textUp 转到 screenUp 的带符号夹角
    const roll = Math.atan2(tmpVec6.crossVectors(textUp, screenUp).dot(fNormal), textUp.dot(screenUp));
    const qWorld = tmpQuat2.setFromAxisAngle(fNormal, roll).multiply(qNormal);

    // 3) 世界姿态 → 父级局部空间，才能赋给 node.quaternion
    if (node.parent) {
      node.parent.getWorldQuaternion(tmpQuat3).invert();
      out.copy(tmpQuat3).multiply(qWorld);
    } else {
      out.copy(qWorld);
    }
    return out;
  }

  // 点击 note：算好观赏位并记录起始 transform，之后的推进交给 updateNote
  function beginNoteView() {
    const s = noteState;
    s.phase = 'moving';
    s.phaseTime = 0;
    s.letterProgress = 0;
    drawNote(0, 1); // 从空白纸面开始

    s.moveStartPosition.copy(s.node.position);
    s.moveStartScale.copy(s.node.scale);
    s.moveStartQuaternion.copy(s.node.quaternion);
    s.viewScale.copy(s.initialScale).multiplyScalar(NOTE_VIEW_SCALE);

    // 观赏位（世界坐标）= 相机位置 + 视线方向 × NOTE_VIEW_DISTANCE
    camera.getWorldDirection(tmpVec);
    s.viewPoint.copy(camera.position).addScaledVector(tmpVec, NOTE_VIEW_DISTANCE);

    // 纸面中心与 note 原点不重合（原点在纸的一角），而「正对镜头」的朝向又取决于节点最终落在哪，
    // 两者互相依赖：直接算一次会让纸面中心偏离观赏位（实测差 0.3m 量级）。
    // 所以按目标位置迭代两次 —— 试算朝向 → 量纸面中心 → 修正位置 → 再算一遍收敛。
    s.viewPosition.copy(s.viewPoint);
    if (s.node.parent) s.node.parent.worldToLocal(s.viewPosition);
    if (notePageMesh) {
      for (let iter = 0; iter < 2; iter++) {
        s.node.position.copy(s.viewPosition);
        s.node.scale.copy(s.viewScale);
        computeNoteViewQuaternion(s.viewQuaternion);
        s.node.quaternion.copy(s.viewQuaternion);
        s.node.updateWorldMatrix(false, true);
        const centerWorld = tmpBox3.setFromObject(notePageMesh).getCenter(tmpVec4);
        const targetLocal = tmpVec5.copy(s.viewPoint);
        const centerLocal = tmpVec3.copy(centerWorld);
        if (s.node.parent) {
          s.node.parent.worldToLocal(targetLocal);
          s.node.parent.worldToLocal(centerLocal);
        }
        s.viewPosition.add(targetLocal).sub(centerLocal);
      }
    }

    // 量完把 transform 还原成起始值，动画从真正的原位出发
    s.node.position.copy(s.moveStartPosition);
    s.node.scale.copy(s.moveStartScale);
    s.node.quaternion.copy(s.moveStartQuaternion);
    s.node.updateWorldMatrix(false, true);
  }

  function updateNote(delta) {
    const s = noteState;
    if (s.phase === 'idle') return;
    s.phaseTime += delta;

    if (s.phase === 'moving') {
      // 移到镜头前：位置 / 缩放 / 朝向同时缓动（朝向每帧重算，始终正对镜头）
      const t = easeInOutCubic(Math.min(1, s.phaseTime / NOTE_MOVE_DURATION));
      s.node.position.lerpVectors(s.moveStartPosition, s.viewPosition, t);
      s.node.scale.lerpVectors(s.moveStartScale, s.viewScale, t);
      computeNoteViewQuaternion(s.viewQuaternion);
      s.node.quaternion.slerpQuaternions(s.moveStartQuaternion, s.viewQuaternion, t);
      if (s.phaseTime >= NOTE_MOVE_DURATION) {
        s.phase = 'writing';
        s.phaseTime = 0;
      }
    } else if (s.phase === 'writing') {
      // 观赏期间保持正对镜头（镜头被拖动时便签跟着转）
      computeNoteViewQuaternion(s.viewQuaternion);
      s.node.quaternion.copy(s.viewQuaternion);
      // 逐字母描边：letterProgress 每 NOTE_LETTER_DURATION 秒增加 1
      s.letterProgress = Math.min(NOTE_TEXT.length, s.phaseTime / NOTE_LETTER_DURATION);
      drawNote(s.letterProgress, 1);
      if (s.phaseTime >= NOTE_TEXT.length * NOTE_LETTER_DURATION) {
        s.letterProgress = NOTE_TEXT.length;
        drawNote(NOTE_TEXT.length, 1);
        s.phase = 'holding';
        s.phaseTime = 0;
      }
    } else if (s.phase === 'holding') {
      computeNoteViewQuaternion(s.viewQuaternion);
      s.node.quaternion.copy(s.viewQuaternion);
      if (s.phaseTime >= NOTE_HOLD_DURATION) {
        s.phase = 'returning';
        s.phaseTime = 0;
        s.returnStartQuaternion.copy(s.node.quaternion);
      }
    } else if (s.phase === 'returning') {
      // 位置 / 缩放 / 朝向一起缓动回原位，墨迹随回程淡出，落位时正好是空白纸
      const t = easeInOutCubic(Math.min(1, s.phaseTime / NOTE_RETURN_DURATION));
      s.node.position.lerpVectors(s.viewPosition, s.initialPosition, t);
      s.node.scale.lerpVectors(s.viewScale, s.initialScale, t);
      s.node.quaternion.slerpQuaternions(s.returnStartQuaternion, s.initialQuaternion, t);
      drawNote(NOTE_TEXT.length, 1 - t);
      if (s.phaseTime >= NOTE_RETURN_DURATION) {
        s.node.position.copy(s.initialPosition);     // transform 整套精确复位
        s.node.scale.copy(s.initialScale);
        s.node.quaternion.copy(s.initialQuaternion);
        drawNote(0, 1);
        s.phase = 'idle';
        s.phaseTime = 0;
        console.log('[交互] note 已恢复空白并回到原位');
      }
    }
  }

  // ---------- 射线拾取：mesh → 交互目标 ----------
  const interactiveMeshes = [];
  const meshToTarget = new Map();

  function bindMeshes(target, root) {
    if (!target || !root) return;
    root.traverse((child) => {
      if (child.isMesh && !meshToTarget.has(child)) {
        interactiveMeshes.push(child);
        meshToTarget.set(child, target);
      }
    });
  }

  bindMeshes(pillowState, pillowNode);
  // cat 在 chair 子树内：必须「先绑 cat、再绑 chair」（meshToTarget 先到先得），
  // 这样射线命中猫的 Mesh 时只触发气泡，不会连带触发椅子转身
  bindMeshes(catState, catNode);
  bindMeshes(noteState, noteNode);
  bindMeshes(tvState, tvNode);
  bindMeshes(chairState, chairNode);
  bindMeshes(screenState, screenNode);
  bindMeshes(clockState, clockNode);
  bindMeshes(clockState, ringNode);   // 点 ring 同样触发闹钟
  bindMeshes(boxState, boxNode);
  bindMeshes(boxState, cabinetNode);  // 点抽屉本体同样开关
  fanHitRoots.forEach((root) => bindMeshes(fanState, root)); // 点风扇任意部位同样开关

  // ---------- 点击 vs 拖拽判定 + 悬停光标 ----------
  let downPosition = null;

  function pickTargetAt(clientX, clientY) {
    pointer.x = (clientX / window.innerWidth) * 2 - 1;
    pointer.y = -(clientY / window.innerHeight) * 2 + 1;
    raycaster.setFromCamera(pointer, camera);
    const hits = raycaster.intersectObjects(interactiveMeshes, false);
    for (const hit of hits) {
      const target = meshToTarget.get(hit.object);
      if (target) return target;
    }
    return null;
  }

  function onPointerDown(event) {
    if (event.button !== 0) return;
    downPosition = { x: event.clientX, y: event.clientY };
  }

  function onPointerUp(event) {
    if (event.button !== 0 || !downPosition) return;
    const dx = event.clientX - downPosition.x;
    const dy = event.clientY - downPosition.y;
    downPosition = null;
    // 位移超过阈值视为拖拽视角，不触发交互
    if (dx * dx + dy * dy > CLICK_DRAG_THRESHOLD * CLICK_DRAG_THRESHOLD) return;
    const target = pickTargetAt(event.clientX, event.clientY);
    if (target) toggle(target);
  }

  function onPointerMove(event) {
    if (event.buttons !== 0) return; // 拖拽视角时不更新悬停光标
    canvas.style.cursor = pickTargetAt(event.clientX, event.clientY) ? 'pointer' : '';
  }

  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointerup', onPointerUp);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerleave', () => {
    canvas.style.cursor = '';
  });

  // ---------- 开关切换 / 动作触发 ----------
  function toggle(target) {
    // pillow / clock：一次性动作（上浮→悬停→自动落回）。
    // rising/holding/falling 期间点击一律忽略，防止连点导致重入、位置错乱
    if (target.type === 'oneshot') {
      if (target.phase !== 'idle') return;
      target.phase = 'rising';
      target.phaseTime = 0;
      console.log(`[交互] ${LOG_TEXTS[target.key]}`);
      return;
    }
    // cat：命中猫只弹气泡（一次性，不翻转任何开关状态）
    if (target.type === 'bubble') {
      target.visible = true;
      target.timeLeft = CAT_BUBBLE_DURATION;
      catBubble?.classList.add('visible');
      console.log(`[交互] ${LOG_TEXTS.cat}`);
      return;
    }
    // note：一次性动作（移到镜头前→手写→停留→整套复位回原位），进行中忽略点击
    if (target.type === 'note') {
      if (target.phase !== 'idle') return;
      beginNoteView();
      console.log(`[交互] ${LOG_TEXTS.note}`);
      return;
    }
    target.active = !target.active;
    if (target === screenState) {
      handleScreenToggle();
    } else if (target === tvState) {
      handleTvToggle();
      // 视频不可用时 handleTvToggle 会把 active 复位，这里按最终状态打日志
      console.log(`[交互] ${LOG_TEXTS.tv[target.active ? 0 : 1]}`);
    } else {
      if (target === fanState) captureFanTransition();
      const texts = LOG_TEXTS[target.key];
      console.log(`[交互] ${texts[target.active ? 0 : 1]}`);
    }
  }

  // ---------- 交互 3：screen 换图 ----------
  function applyScreenTexture(texture) {
    screenState.node.traverse((child) => {
      if (!child.isMesh) return;
      const materials = Array.isArray(child.material) ? child.material : [child.material];
      if (!screenState.meshEntries.has(child)) {
        // 克隆材质，避免 GLB 内共享材质时把贴图换到其他物体上
        screenState.meshEntries.set(
          child,
          materials.map((m) => ({ map: m.map, emissiveMap: m.emissiveMap }))
        );
        child.material = Array.isArray(child.material)
          ? child.material.map((m) => m.clone())
          : child.material.clone();
      }
      const current = Array.isArray(child.material) ? child.material : [child.material];
      current.forEach((m) => {
        m.map = texture;
        // 该屏幕材质带自发光贴图，map 与 emissiveMap 一起换才能看到新画面
        m.emissiveMap = texture;
        m.needsUpdate = true;
      });
    });
  }

  function restoreScreenTexture() {
    screenState.meshEntries.forEach((originals, mesh) => {
      const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      materials.forEach((m, i) => {
        m.map = originals[i].map;
        m.emissiveMap = originals[i].emissiveMap;
        m.needsUpdate = true;
      });
    });
  }

  function handleScreenToggle() {
    if (screenState.active) {
      if (screenState.texture) {
        applyScreenTexture(screenState.texture);
        console.log('[交互] screen 已切换为新图片');
      } else if (!screenState.loading) {
        screenState.loading = true;
        textureLoader.load(
          SCREEN_TEXTURE_URL,
          (texture) => {
            // 该屏幕网格的 UV 是标准方向（V 轴向上），flipY 需为 true（TextureLoader 默认值）；
            // 此前设为 false 导致画面上下颠倒。若换成左右镜像问题，再调 wrapS/UV 方向
            texture.flipY = true;
            texture.colorSpace = THREE.SRGBColorSpace;
            screenState.texture = texture;
            screenState.loading = false;
            if (screenState.active) {
              applyScreenTexture(texture);
              console.log('[交互] screen 图片加载完成，已切换');
            }
          },
          undefined,
          () => {
            screenState.loading = false;
            screenState.active = false;
            console.warn(`请先放置图片：${SCREEN_TEXTURE_URL} 加载失败，屏幕保持原样`);
          }
        );
      }
    } else if (screenState.meshEntries.size > 0) {
      restoreScreenTexture();
      console.log('[交互] screen 已恢复原图');
    }
  }

  // ---------- 每帧动画 ----------
  // 一次性动作状态机推进：rising → holding → falling → idle
  // holdEnd：holding 结束瞬间调用（time 为截断到 3 秒的时刻），记录回落起点
  // end：falling 结束时调用，做精确复位
  function stepFloatPhase(state, delta, holdEnd, end) {
    if (state.phase === 'idle') return;
    state.phaseTime += delta;
    if (state.phase === 'rising' && state.phaseTime >= RISE_DURATION) {
      state.phase = 'holding';
      state.phaseTime = 0;
    } else if (state.phase === 'holding' && state.phaseTime >= HOLD_DURATION) {
      const time = Math.min(state.phaseTime, HOLD_DURATION);
      state.fallStartHeight = holdHeight(time);
      holdEnd?.(state, time);
      state.phase = 'falling';
      state.phaseTime = 0;
    } else if (state.phase === 'falling' && state.phaseTime >= FALL_DURATION) {
      state.phase = 'idle';
      state.phaseTime = 0;
      end?.(state);
    }
  }

  // 交互 1：pillow 一次性动作 —— 上浮 0.5s（easeOutCubic）→ 悬停 3s
  // （轻微浮动 + 膨胀脉动）→ 落回 0.5s（easeInOutCubic）→ idle
  function updatePillow(delta) {
    const s = pillowState;
    stepFloatPhase(
      s,
      delta,
      (state, time) => {
        state.fallStartPulse = holdPulse(time);
      },
      (state) => {
        // 动作结束：精确复位到初始 transform
        state.node.position.copy(state.initialPosition);
        state.node.rotation.copy(state.initialRotation);
        state.node.scale.copy(state.initialScale);
        console.log('[交互] pillow 已落回原位');
      }
    );

    let height = 0;
    let pulse = 0;
    if (s.phase === 'rising') {
      height = FLOAT_AMPLITUDE * easeOutCubic(Math.min(1, s.phaseTime / RISE_DURATION));
    } else if (s.phase === 'holding') {
      height = holdHeight(s.phaseTime);
      pulse = holdPulse(s.phaseTime);
    } else if (s.phase === 'falling') {
      const eased = 1 - easeInOutCubic(Math.min(1, s.phaseTime / FALL_DURATION));
      height = s.fallStartHeight * eased;
      pulse = s.fallStartPulse * eased;
    }
    s.node.position.set(s.initialPosition.x, s.initialPosition.y + height, s.initialPosition.z);
    const factor = 1 + pulse;
    s.node.scale.set(
      s.initialScale.x * factor,
      s.initialScale.y * factor,
      s.initialScale.z * factor
    );
  }

  // 交互 4：clock 一次性动作 —— 整体上浮悬停，ring 只在悬停阶段高频震动
  // （震动叠加在 ring 自身局部旋转上，不碰钟体 rotation，互不覆盖）
  function updateClock(delta) {
    const s = clockState;
    stepFloatPhase(
      s,
      delta,
      (state, time) => {
        state.fallStartShake = holdShake(time);
      },
      (state) => {
        // 动作结束：钟体与 ring 都精确复位
        state.node.position.copy(state.initialPosition);
        state.node.rotation.copy(state.initialRotation);
        state.node.scale.copy(state.initialScale);
        if (state.ring) {
          state.ring.node.position.copy(state.ring.initialPosition);
          state.ring.node.rotation.copy(state.ring.initialRotation);
        }
        console.log('[交互] clock 已落回原位');
      }
    );

    let height = 0;
    let shake = 0;
    if (s.phase === 'rising') {
      height = FLOAT_AMPLITUDE * easeOutCubic(Math.min(1, s.phaseTime / RISE_DURATION));
    } else if (s.phase === 'holding') {
      height = holdHeight(s.phaseTime);
      shake = holdShake(s.phaseTime);
    } else if (s.phase === 'falling') {
      const eased = 1 - easeInOutCubic(Math.min(1, s.phaseTime / FALL_DURATION));
      height = s.fallStartHeight * eased;
      shake = s.fallStartShake * eased;
    }
    s.node.position.set(s.initialPosition.x, s.initialPosition.y + height, s.initialPosition.z);
    if (s.ring) {
      if (s.ring.separate) {
        // ring 与钟体平级时需跟随钟体一起浮动，才是「整体悬浮」
        s.ring.node.position.set(
          s.ring.initialPosition.x,
          s.ring.initialPosition.y + height,
          s.ring.initialPosition.z
        );
      }
      s.ring.node.rotation[RING_AXIS] = s.ring.initialRotation[RING_AXIS] + shake;
    }
  }

  // 交互 2：chair 转身面向镜头（最短路径，每帧靠近 10%）
  function updateChair() {
    let targetYaw = 0;
    if (chairState.active) {
      chairState.node.getWorldPosition(tmpVec);
      const toCamera = Math.atan2(camera.position.x - tmpVec.x, camera.position.z - tmpVec.z);
      // 椅子初始正面（局部朝向经初始旋转）在世界水平面上的角度，
      // 加 CHAIR_FACING_OFFSET 修正模型正面与局部 +Z 相差半圈的问题
      tmpVec2.copy(CHAIR_FORWARD_LOCAL).applyQuaternion(chairState.initialQuaternion);
      const forwardAngle = Math.atan2(tmpVec2.x, tmpVec2.z);
      targetYaw = toCamera - forwardAngle + CHAIR_FACING_OFFSET;
    }
    const diff = shortestAngleDiff(targetYaw, chairState.currentYaw);
    chairState.currentYaw += Math.abs(diff) < 0.001 ? 0 : diff * CHAIR_TURN_FACTOR;
    // 该模型烘焙了含 -90° X 轴的初始旋转，直接改欧拉 rotation.y 会让椅子侧翻；
    // 改为把世界 Y 轴偏航预乘到初始四元数上，等效「转盘式」水平转身，且复位精确
    yawQuat.setFromAxisAngle(UP_AXIS, chairState.currentYaw);
    chairState.node.quaternion.copy(yawQuat).multiply(chairState.initialQuaternion);
  }

  // 交互 5：抽屉沿自身局部 Z 轴拉出深度一半（1 秒 easeOutCubic）
  function updateDrawer(delta) {
    const goal = boxState.active ? 1 : 0;
    if (boxState.progress !== goal) {
      const step = delta / DRAWER_DURATION;
      boxState.progress =
        boxState.progress < goal
          ? Math.min(goal, boxState.progress + step)
          : Math.max(goal, boxState.progress - step);
    }
    const eased = easeOutCubic(boxState.progress);
    tmpVec.copy(boxState.pullDirectionWorld).multiplyScalar(boxState.pullDistance * eased);
    boxState.cabinet.position.set(
      boxState.cabinetInitialPosition.x + tmpVec.x,
      boxState.cabinetInitialPosition.y + tmpVec.y,
      boxState.cabinetInitialPosition.z + tmpVec.z
    );
  }

  // 交互 6：落地扇 —— 一键开关「风叶旋转 + 头部摇头」。
  // 开/关瞬间记录当前转速与摇头幅度作为缓动起点，中途反复切换也连续无跳变
  function captureFanTransition() {
    fanState.transitionTime = 0;
    fanState.speedFrom = fanState.speed;
    fanState.swingAmpFrom = fanState.swingAmp;
    if (fanState.active && fanState.speed === 0 && fanState.swingAmp === 0) {
      // 从完全停止状态开启时相位归零：每次都从初始朝向向同一侧起摆
      fanState.swingPhase = 0;
    }
    if (!fanState.active && fanState.blades) {
      // 关闭：记录减速复位起点，终点取「沿当前转向的下一个 2π 整数倍」。
      // 用 ceil / floor 而非 round，保证减速过程始终顺着原转向走、绝不倒转；
      // 2π 整数倍与初始朝向完全重合（视觉无差别），减完再把 angle 归零即精确复位
      const b = fanState.blades;
      const TWO_PI = Math.PI * 2;
      const turns = b.angle / TWO_PI;
      b.spinDownFrom = b.angle;
      b.spinDownTo = (FAN_BLADES_SPIN_SIGN >= 0 ? Math.ceil(turns) : Math.floor(turns)) * TWO_PI;
    }
  }

  // 风叶 rotation 验证日志（按 FAN_LOG_INTERVAL 节流）：
  // 开启时 z 持续增长、x / y 始终等于初始值；关闭减速结束后 z 精确回到初始值
  let fanLogAccum = 0;
  function logFanRotation(b, delta, force) {
    fanLogAccum += delta;
    if (!force && fanLogAccum < FAN_LOG_INTERVAL) return;
    fanLogAccum = 0;
    const r = b.node.rotation;
    // 转动轴为 Y：校验 x / z 两轴全程未动
    const xzUnchanged = r.x === b.initialRotationX && r.z === b.initialRotationZ;
    console.log(
      `[fan] rotation.x=${r.x.toFixed(4)} rotation.y=${r.y.toFixed(4)} rotation.z=${r.z.toFixed(4)}` +
      ` | 初始 y=${b.initialRotationY.toFixed(4)} 累计角度=${b.angle.toFixed(3)} x/z 未变=${xzUnchanged}`
    );
  }

  function updateFan(delta) {
    const s = fanState;
    s.transitionTime += delta;
    if (s.active) {
      // 开启：转速与摇头幅度同时按 easeInOutCubic 渐升，约 1.5 秒到位
      const eased = easeInOutCubic(Math.min(1, s.transitionTime / FAN_SPIN_UP_DURATION));
      s.speed = s.speedFrom + (FAN_BLADES_MAX_SPEED - s.speedFrom) * eased;
      s.swingAmp = s.swingAmpFrom + (1 - s.swingAmpFrom) * eased;
    } else {
      // 关闭：转速与摇头幅度同时按 easeInOutCubic 渐降到 0。
      // 风叶自然减完、摇头平滑回位，两者互不阻塞；减完后旋转精确回到初始值
      const eased = easeInOutCubic(Math.min(1, s.transitionTime / FAN_SPIN_DOWN_DURATION));
      s.speed = s.speedFrom * (1 - eased);
      s.swingAmp = s.swingAmpFrom * (1 - eased);
    }
    if (s.blades) {
      const b = s.blades;
      let forceLog = false;
      if (s.active) {
        // 开启：累计角度按当前转速持续增长（只增不减，连续单向旋转不往复）
        b.settled = false;
        b.angle += FAN_BLADES_SPIN_SIGN * s.speed * delta;
      } else if (s.transitionTime < FAN_SPIN_DOWN_DURATION) {
        // 关闭减速：累计角度从起点缓动到最近的 2π 整数倍（终点与初始朝向重合，无跳变）
        b.settled = false;
        const eased = easeInOutCubic(Math.min(1, s.transitionTime / FAN_SPIN_DOWN_DURATION));
        b.angle = b.spinDownFrom + (b.spinDownTo - b.spinDownFrom) * eased;
      } else if (!b.settled) {
        // 减速结束：累计角度归零 → rotation.z 精确回到初始值（归零处恰好是 2π 整数倍）
        b.angle = 0;
        b.settled = true;
        forceLog = true;
      }
      // 唯一允许的旋转写法：局部 Y 轴 = 初始 rotation.y + 累计角度；x / z 轴全程不碰
      // （Y 为实测正确轴：glTF 轴向上转换后，Blender 的局部 Z 对应浏览器里的 Y）
      b.node.rotation.y = b.initialRotationY + b.angle;
      logFanRotation(b, delta, forceLog);
    }
    if (s.head) {
      // 摇头：只改局部 Y 轴旋转，正弦往复，幅度随 swingAmp 渐入渐出 → 关闭后平滑回到初始朝向
      if (s.active || s.swingAmp > 0) s.swingPhase += delta;
      s.head.node.rotation.y =
        s.head.initialRotationY +
        s.swingAmp * FAN_HEAD_SWING_AMPLITUDE *
          Math.sin((s.swingPhase * Math.PI * 2) / FAN_HEAD_SWING_PERIOD);
    }
  }

  function update(delta) {
    if (pillowState) updatePillow(delta);
    if (chairState) updateChair();
    if (clockState) updateClock(delta);
    if (boxState && boxState.cabinet) updateDrawer(delta);
    if (fanState) updateFan(delta);
    // 放在 chair 之后：椅子先转完，气泡才能按猫的最新位置投影
    if (catState) updateCatBubble(delta);
    if (noteState) updateNote(delta);
  }

  return { update };
}
