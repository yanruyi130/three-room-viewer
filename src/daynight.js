import * as THREE from 'three';

// ============================================================
// 昼夜时间系统
// 单一状态源：updateSunByTime(t)，t = timeOfDay（0–24 小时）。
// 一切灯光参数由当前时刻推导，任何地方不得绕过它直接改灯光；
// 面板回调与时间系统都只改 lightingState，由 updateLighting() 统一写入场景。
// t = 12（正午）时所有灯光参数精确回归 NOON_BASELINE（正午锚点，昼夜围绕它做相对变化）。
// ============================================================

// ---------- 一天阶段划分（小时，0–24 循环） ----------
const NOON_TIME = 12;    // 正午锚点时刻：t=12 精确等于 NOON_BASELINE
const DAWN_START = 5;     // 黎明开始（5–7）
const DAWN_END = 7;       // 黎明结束 → 白天（7–17）
const DAY_END = 17;       // 白天结束 → 黄昏（17–19.5）
const DUSK_END = 19.5;    // 黄昏结束 → 夜晚（19.5–次日 5）

// ---------- 自动播放 ----------
const AUTO_PLAY_SPEED = 0.5;   // 自动播放速度：1 秒 ≈ 0.5 小时（面板「播放速度」可实时调）
const AUTO_PLAY_MAX_SPEED = 3; // 面板播放速度上限（小时/秒）

// ---------- 太阳关键帧（黄昏 / 黎明为独立阶段，非过场） ----------
// intensity = 相对 NOON_BASELINE.sunIntensity 的比例；elev = 太阳仰角（度，0 以下 = 落地）
// 黄昏太阳色序设计（太阳/天空分离）：太阳光可见周期只走暖色系，每帧 G>B（橙色系特征），
//   禁止出现粉色/紫色系颜色——端点 G 差距全程为正且同向单调，插值不可能插出不橙不粉的脏色；
//   粉紫氛围交给背景色（见 BG_KEYS），天空变色归背景管
//   17:00 浅暖金 → 18:00 蜜桃橙 → 18:45 浓郁橙红 → 19:00 落地前加深 → 19:30 随强度归零熄灭
// 强度退场设计：17:00–18:45 保持原线性衰减（斜率 -0.15/时），18:45 后加速衰减
//   （18:45→19:00 斜率 -0.35/时，19:00 仅剩 5%）——用明度变化代替色相变化制造黄昏退场感，
//   长影子随之加速变淡
// 仰角曲线未动：18:00/18:45 两帧取原线性曲线共线值（10°/6.25°），影子延伸节奏不变
const DUSK_SUN_KEYS = [
  { time: 17.0, color: 0xffd9a0, intensity: 0.4, elev: 15 },
  { time: 18.0, color: 0xffb37a, intensity: 0.25, elev: 10 },
  { time: 18.75, color: 0xff8a5c, intensity: 0.1375, elev: 6.25 },
  { time: 19.0, color: 0xe07050, intensity: 0.05, elev: 5 },
  { time: 19.5, color: 0x502d20, intensity: 0.0, elev: -3 },
];
// 黎明 = 黄昏的镜像（颜色倒序、由暗入亮），强度略低、色调偏冷粉，与黄昏区分开
const DAWN_SUN_KEYS = [
  { time: 5.0, color: 0x3a2530, intensity: 0.0, elev: -3 },
  { time: 5.5, color: 0xd9a0b0, intensity: 0.08, elev: 4 },  // 冷粉微光
  { time: 6.0, color: 0xffb36b, intensity: 0.32, elev: 9 },  // 日出
  { time: 7.0, color: 0xffd2bd, intensity: 0.36, elev: 15 }, // 冷粉金 → 白天
];
const NIGHT_SUN_ELEV = -3; // 夜间太阳停在地平线下（强度为 0，不可见）

// ---------- 环境光强度关键帧（绝对值；白天平台在初始化时引用 NOON_BASELINE.environmentIntensity，不复制数字） ----------
const NIGHT_ENV_INTENSITY = 0.15;   // 夜晚环境强度
const DUSK_END_ENV_INTENSITY = 0.5;  // 黄昏结束（19:30）时的环境强度；黎明由该镜像值起步
const ENV_KEYS = [
  { time: 0.0, value: NIGHT_ENV_INTENSITY },
  { time: 3.0, value: NIGHT_ENV_INTENSITY },
  { time: 5.0, value: DUSK_END_ENV_INTENSITY },
  { time: 7.0, baseline: true },                  // 白天平台 = NOON_BASELINE.environmentIntensity
  { time: 17.0, baseline: true },
  { time: 19.5, value: DUSK_END_ENV_INTENSITY },  // 黄昏 17→19.5：1.75 → 0.5 平滑下降
  { time: 21.0, value: NIGHT_ENV_INTENSITY },
  { time: 24.0, value: NIGHT_ENV_INTENSITY },
];

// ---------- 背景色关键帧（天空变色归背景管：白天 → 暖粉灰 → 玫瑰紫余晖 → 深蓝） ----------
// 粉紫系颜色只出现在背景里：背景面积大、颜色淡，暖粉 → 玫瑰紫的过渡是黄昏氛围的加分项；
// 不直接跳夜色，中间必经暖色层与玫瑰紫余晖层
const NIGHT_BG_COLOR = 0x1a2333; // 夜晚深蓝
const DUSK_TINT_BG = 0xe8cfc2;  // 黄昏暖粉灰（18:30 太阳橙红最浓时背景最暖）
const DUSK_ROSE_BG = 0xc9a4b8;  // 玫瑰紫余晖（19:45，太阳 19:30 熄灭后的天光残留）
const DAWN_TINT_BG = 0xdccbd8;  // 黎明冷粉灰（黄昏暖粉灰的冷调镜像）
const BG_KEYS = [
  { time: 0.0, color: NIGHT_BG_COLOR },
  { time: 4.3, color: NIGHT_BG_COLOR },
  { time: 5.7, color: DAWN_TINT_BG },
  { time: 7.0, baseline: true }, // 白天 = NOON_BASELINE.backgroundColor
  { time: 17.0, baseline: true },
  { time: 18.5, color: DUSK_TINT_BG },  // 18:30 暖粉灰
  { time: 19.75, color: DUSK_ROSE_BG }, // 19:45 玫瑰紫余晖
  { time: 20.5, color: NIGHT_BG_COLOR }, // 20:30 入深蓝
  { time: 24.0, color: NIGHT_BG_COLOR },
];

// ---------- 室内灯联动（调用现有 light 交互的开关函数，渐亮渐灭由交互自身动画完成） ----------
const LAMP_ON_TIME = 18.5;  // 黄昏中段 18:30 自动渐亮（冷暖光共存的出片时刻）
const LAMP_OFF_TIME = 6.0;  // 天亮（日出后）自动渐灭

// ============================================================
// 以下为系统实现
// ============================================================

function sampleSunKeys(keys, t, out) {
  if (t <= keys[0].time) {
    const k = keys[0];
    out.ratio = k.intensity;
    out.elev = k.elev;
    out.color.copy(k.color);
    return;
  }
  const last = keys[keys.length - 1];
  if (t >= last.time) {
    out.ratio = last.intensity;
    out.elev = last.elev;
    out.color.copy(last.color);
    return;
  }
  for (let i = 0; i < keys.length - 1; i++) {
    const a = keys[i];
    const b = keys[i + 1];
    if (t >= a.time && t <= b.time) {
      const k = (t - a.time) / (b.time - a.time);
      out.ratio = a.intensity + (b.intensity - a.intensity) * k;
      out.elev = a.elev + (b.elev - a.elev) * k;
      out.color.copy(a.color).lerp(b.color, k);
      return;
    }
  }
}

function sampleNumberKeys(keys, t) {
  if (t <= keys[0].time) return keys[0].value;
  const last = keys[keys.length - 1];
  if (t >= last.time) return last.value;
  for (let i = 0; i < keys.length - 1; i++) {
    const a = keys[i];
    const b = keys[i + 1];
    if (t >= a.time && t <= b.time) {
      return a.value + (b.value - a.value) * ((t - a.time) / (b.time - a.time));
    }
  }
  return last.value;
}

function sampleColorKeys(keys, t, out) {
  if (t <= keys[0].time) return out.copy(keys[0].color);
  const last = keys[keys.length - 1];
  if (t >= last.time) return out.copy(last.color);
  for (let i = 0; i < keys.length - 1; i++) {
    const a = keys[i];
    const b = keys[i + 1];
    if (t >= a.time && t <= b.time) {
      return out.copy(a.color).lerp(b.color, (t - a.time) / (b.time - a.time));
    }
  }
  return out.copy(last.color);
}

export function setupDayNight({ scene, renderer, baseline, lights, onSunMoved }) {
  const { sun, fill, hemi } = lights;

  // 关键帧预处理：baseline 占位在此时填入 NOON_BASELINE 实际数值（引用，不复制）
  const duskKeys = DUSK_SUN_KEYS.map((k) => ({ ...k, color: new THREE.Color(k.color) }));
  const dawnKeys = DAWN_SUN_KEYS.map((k) => ({ ...k, color: new THREE.Color(k.color) }));
  const envKeys = ENV_KEYS.map((k) => ({
    time: k.time,
    value: k.baseline ? baseline.environmentIntensity : k.value,
  }));
  const bgKeys = BG_KEYS.map((k) => ({
    time: k.time,
    color: new THREE.Color(k.baseline ? baseline.backgroundColor : k.color),
  }));
  const noonColor = new THREE.Color(baseline.sunColor);

  // ---------- 统一灯光状态：面板回调与时间系统都只改这里，updateLighting() 统一应用 ----------
  const lightingState = {
    envIntensity: baseline.environmentIntensity,
    exposure: baseline.toneMappingExposure,
    backgroundHex: '#' + new THREE.Color(baseline.backgroundColor).getHexString(),
    sunIntensity: baseline.sunIntensity,
    sunColorHex: '#' + new THREE.Color(baseline.sunColor).getHexString(),
    sunPosition: new THREE.Vector3(baseline.sunPosition.x, baseline.sunPosition.y, baseline.sunPosition.z),
    fillIntensity: baseline.fillIntensity,
    shadowRadius: baseline.shadowRadius,
  };

  function updateLighting() {
    hemi.intensity = lightingState.envIntensity;
    renderer.toneMappingExposure = lightingState.exposure;
    scene.background.set(lightingState.backgroundHex);
    sun.intensity = lightingState.sunIntensity;
    sun.color.set(lightingState.sunColorHex);
    if (!sun.position.equals(lightingState.sunPosition)) {
      sun.position.copy(lightingState.sunPosition);
      onSunMoved?.(); // 同步修正阴影相机
    }
    // 夜间太阳熄灭时跳过阴影渲染；手动把强度调回 > 0 会自动恢复
    sun.visible = lightingState.sunIntensity > 0.001;
    fill.intensity = lightingState.fillIntensity;
    sun.shadow.radius = lightingState.shadowRadius;
  }

  // ---------- 太阳弧线几何（圆心 = 阴影目标即房间中心，半径全天恒定） ----------
  // 方位角模型：太阳不再固定在同一方位，而是随时间沿「东 → 南 → 西」扫过，
  // 这样一天中影子方向和长短都会变（东升西落的真实观感）。
  //   7:00  → 方位角 = 正午方位 - AZIMUTH_SWEEP（偏东）
  //   12:00 → 方位角 = 正午方位（精确回归 NOON_BASELINE，正午观感不变）
  //   17:00 → 方位角 = 正午方位 + AZIMUTH_SWEEP（偏西）
  // 方位角绕 Y 轴旋转：dir = (sin(θ), 0, cos(θ))，θ 增大 = 顺时针俯视（东→南→西）。
  // 半径恒定不变 → 阴影相机 near/far 全天依然有效（不会因低角度被裁切）。
  const AZIMUTH_SWEEP = THREE.MathUtils.degToRad(62); // 正午两侧最大方位偏角（度）
  const arcCenter = new THREE.Vector3();
  const arc = { dirX: 0, dirZ: 0, radius: 0, noonElev: 0, noonAzimuth: 0 };
  function computeArc() {
    arcCenter.copy(sun.target.position);
    const dx = baseline.sunPosition.x - arcCenter.x;
    const dy = baseline.sunPosition.y - arcCenter.y;
    const dz = baseline.sunPosition.z - arcCenter.z;
    const horiz = Math.hypot(dx, dz);
    arc.dirX = dx / horiz;
    arc.dirZ = dz / horiz;
    arc.radius = Math.hypot(horiz, dy);
    // 注意：atan2 返回弧度，而关键帧里的 elev 用「度」，这里必须转成度，
    // 否则上午/下午的仰角插值会把太阳压到地平线附近（影子方向/长度的真凶）
    arc.noonElev = THREE.MathUtils.radToDeg(Math.atan2(dy, horiz));
    // 正午方位角：从基准太阳位置反推（atan2(x, z) 得到绕 Y 轴的角度）
    arc.noonAzimuth = Math.atan2(arc.dirX, arc.dirZ);
  }

  // 时刻 → 方位偏移量（弧度）：正午为 0，两端 ±AZIMUTH_SWEEP。
  // 用 sin 曲线，正午处斜率为 0，保证 t=12 附近方位变化平滑、且精确过 0。
  function azimuthOffsetAt(t) {
    if (t >= DAWN_END && t <= DAY_END) {
      // 白天：7→12 由 -1 平滑升到 0；12→17 由 0 平滑升到 +1
      const w = t < NOON_TIME
        ? -Math.cos(((t - DAWN_END) / (NOON_TIME - DAWN_END)) * (Math.PI / 2))
        : Math.cos(((DAY_END - t) / (DAY_END - NOON_TIME)) * (Math.PI / 2));
      return w * AZIMUTH_SWEEP;
    }
    // 白天之外（黎明 / 黄昏 / 夜晚）：保持在白天两端之外继续外推，避免跳变。
    // 黎明（5–7）延续偏东端，黄昏（17–19.5）延续偏西端。
    if (t < DAWN_END) return -AZIMUTH_SWEEP;
    return AZIMUTH_SWEEP;
  }

  // ---------- 时刻 → 太阳参数（比例 / 仰角 / 颜色） ----------
  const sunParams = { color: new THREE.Color(), ratio: 1, elev: 15 };
  function getSunParams(t) {
    if (t >= DAWN_START && t < DAWN_END) {
      sampleSunKeys(dawnKeys, t, sunParams);
      return;
    }
    if (t >= DAWN_END && t < DAY_END) {
      const dawnEnd = dawnKeys[dawnKeys.length - 1]; // 白天起点 = 黎明终点（7:00）
      const duskStart = duskKeys[0];                 // 白天终点 = 黄昏起点（17:00）
      if (t < NOON_TIME) {
        // 上午：黎明终点 → 正午（sin 曲线在正午处斜率为 0，峰值平滑）
        const w = Math.sin(((t - DAWN_END) / (NOON_TIME - DAWN_END)) * (Math.PI / 2));
        sunParams.ratio = dawnEnd.intensity + (1 - dawnEnd.intensity) * w;
        sunParams.elev = dawnEnd.elev + (arc.noonElev - dawnEnd.elev) * w;
        sunParams.color.copy(dawnEnd.color).lerp(noonColor, w);
      } else {
        // 下午：正午 → 黄昏起点（1-cos 曲线在正午处斜率为 0）
        const w = 1 - Math.cos(((t - NOON_TIME) / (DAY_END - NOON_TIME)) * (Math.PI / 2));
        sunParams.ratio = 1 + (duskStart.intensity - 1) * w;
        sunParams.elev = arc.noonElev + (duskStart.elev - arc.noonElev) * w;
        sunParams.color.copy(noonColor).lerp(duskStart.color, w);
      }
      return;
    }
    if (t >= DAY_END && t < DUSK_END) {
      sampleSunKeys(duskKeys, t, sunParams);
      return;
    }
    // 夜晚：熄灭，停在地平线下
    sunParams.ratio = 0;
    sunParams.elev = NIGHT_SUN_ELEV;
    sunParams.color.copy(duskKeys[duskKeys.length - 1].color);
  }

  // ---------- 单一状态源：一切灯光参数由 t 推导 ----------
  const bgSampleColor = new THREE.Color();
  let lastSunTime = -1;
  function updateSunByTime(t, force = false) {
    // t 未变化时跳过重算：保留面板手动调节值（时间一旦变化即重新接管）
    if (!force && Math.abs(t - lastSunTime) < 1e-9) return;
    lastSunTime = t;
    computeArc();
    getSunParams(t);
    lightingState.sunIntensity = baseline.sunIntensity * sunParams.ratio;
    lightingState.sunColorHex = '#' + sunParams.color.getHexString();
    // 太阳沿弧线移动：仰角决定高低，方位角随时间沿东→南→西扫过（半径恒定 → 阴影相机 near/far 全天有效）
    const e = THREE.MathUtils.degToRad(sunParams.elev);
    const az = arc.noonAzimuth + azimuthOffsetAt(t);
    const horiz = arc.radius * Math.cos(e);
    lightingState.sunPosition.set(
      arcCenter.x + horiz * Math.sin(az),
      arcCenter.y + arc.radius * Math.sin(e),
      arcCenter.z + horiz * Math.cos(az),
    );
    if (t === NOON_TIME) {
      // 正午锚点：精确回归 NOON_BASELINE，消除三角函数往返的浮点误差
      lightingState.sunPosition.set(baseline.sunPosition.x, baseline.sunPosition.y, baseline.sunPosition.z);
    }
    // 补光随太阳强度等比例缩放（夜晚归零，室内灯接管）
    lightingState.fillIntensity = baseline.fillIntensity * sunParams.ratio;
    // 环境强度 / 背景色按关键帧插值；曝光不随昼夜变化，保持正午基准
    lightingState.envIntensity = sampleNumberKeys(envKeys, t);
    lightingState.backgroundHex = '#' + sampleColorKeys(bgKeys, t, bgSampleColor).getHexString();
    updateLighting();
  }

  // ---------- 室内灯联动（自动渐亮渐灭 + 尊重手动状态） ----------
  // 灯的开关 API 来自 light 交互（setLamp 注入）；setOn 只翻转开关，渐亮渐灭由交互自身动画完成。
  // 用户手动点灯后 lampManual = true，自动系统不再干预；跨过下一个点亮/熄灭时刻时再接管。
  let lamp = null;             // { isOn(), setOn(on) }
  let lampAutoOn = null;        // 时间系统当前窗口期望的灯状态
  let lampManual = false;       // 用户手动操作标志
  let lampLastActual = null;    // 上一帧灯的实际状态（识别用户手动点击）
  let lampJustAutoSet = false;  // 本帧是否刚由时间系统改过灯
  let lampPrevTime = null;      // 上次同步时的时刻（跨边界检测基准）

  // 时间从 prevT 走到 t 是否跨过 18:30 / 6:00 两个自动切换点
  // （按正向绕 24 小时解释，兼容自动播放跨午夜、滑块跳变与时间回拨）
  function crossedLampBoundary(prevT, t) {
    if (prevT === null || prevT === t) return false;
    const span = ((t - prevT) % 24 + 24) % 24;
    if (span === 0) return false;
    return [LAMP_ON_TIME, LAMP_OFF_TIME].some((b) => {
      const db = ((b - prevT) % 24 + 24) % 24;
      return db > 0 && db <= span;
    });
  }

  function syncLamp(t) {
    if (!lamp) return;
    const actual = lamp.isOn();
    if (lampLastActual !== null && actual !== lampLastActual && !lampJustAutoSet) {
      lampManual = true; // 非时间系统引起的变化 = 用户手动点灯 → 尊重手动状态
    }
    lampJustAutoSet = false;
    lampLastActual = actual;
    const shouldOn = t >= LAMP_ON_TIME || t < LAMP_OFF_TIME; // 黄昏中段开、天亮关（窗口跨午夜）
    // 跨过自动切换点（含滑块直接从深夜跳到黄昏这类跳变）→ 昼夜切换，重新接管
    if (crossedLampBoundary(lampPrevTime, t) || shouldOn !== lampAutoOn) {
      lampAutoOn = shouldOn;
      lampManual = false;
      if (lamp.isOn() !== shouldOn) {
        lamp.setOn(shouldOn);
        lampJustAutoSet = true;
        lampLastActual = shouldOn;
      }
    }
    lampPrevTime = t;
  }

  // ---------- 时间状态与控制面板 ----------
  const timeState = {
    timeOfDay: NOON_TIME,
    autoPlay: false,
    playSpeed: AUTO_PLAY_SPEED,
  };

  function attachTimeGui(gui) {
    const folder = gui.addFolder('时间');
    folder
      .add(timeState, 'timeOfDay', 0, 24, 0.05)
      .name('当前时刻(小时)')
      .listen() // 自动播放时滑块跟随显示
      .onChange((v) => updateSunByTime(v, true)); // 拖动立即生效
    folder.add(timeState, 'autoPlay').name('自动播放');
    folder.add(timeState, 'playSpeed', 0.05, AUTO_PLAY_MAX_SPEED, 0.05).name('播放速度(小时/秒)');
    return folder;
  }

  // 调试/测试入口：直接跳到某时刻（控制台 __dayNight.setTime(18) 试试黄昏）
  function setTime(t) {
    timeState.timeOfDay = ((t % 24) + 24) % 24;
    updateSunByTime(timeState.timeOfDay, true);
  }

  // ---------- 每帧驱动：自动播放推进 + 单一状态源 + 室内灯联动 ----------
  function update(delta) {
    if (timeState.autoPlay) {
      timeState.timeOfDay = (timeState.timeOfDay + delta * timeState.playSpeed) % 24;
    }
    updateSunByTime(timeState.timeOfDay); // 每帧调用；t 未变化时内部跳过，手动调节得以保留
    syncLamp(timeState.timeOfDay);
  }

  function setLamp(api) {
    lamp = api;
  }

  // 调试/测试入口：读取灯 API 的实际状态（isOn/setOn），用于控制台验证联动逻辑
  function getLamp() {
    return lamp;
  }

  // 初始化：应用 t=12 正午基准，并校验锚点（环境/曝光/太阳强度/颜色/位置必须精确等于 NOON_BASELINE）
  updateSunByTime(NOON_TIME, true);
  const baselinePos = new THREE.Vector3(baseline.sunPosition.x, baseline.sunPosition.y, baseline.sunPosition.z);
  const anchorOk =
    Math.abs(hemi.intensity - baseline.environmentIntensity) < 1e-6 &&
    Math.abs(renderer.toneMappingExposure - baseline.toneMappingExposure) < 1e-6 &&
    Math.abs(sun.intensity - baseline.sunIntensity) < 1e-6 &&
    sun.color.getHex() === noonColor.getHex() &&
    sun.position.distanceTo(baselinePos) < 1e-6;
  console.log(
    `[昼夜] 初始化完成，t=12 正午锚点校验${anchorOk ? '通过' : '未通过（请检查 NOON_BASELINE）'}：` +
      `环境 ${hemi.intensity} / 曝光 ${renderer.toneMappingExposure} / 太阳强度 ${sun.intensity} / ` +
      `位置 [${sun.position.toArray().map((v) => +v.toFixed(3)).join(', ')}] / 补光 ${fill.intensity}`,
  );

  return { update, updateSunByTime, updateLighting, lightingState, attachTimeGui, setTime, setLamp, getLamp };
}
