import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import GUI from 'lil-gui';
import { setupRoomInteractions } from './interactions.js';
import { setupDayNight } from './daynight.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { mountLoadingProgress } from './loading-progress.js';

// ============================================================
// 正午基准 NOON_BASELINE —— 用户在调参面板确认的满意正午光线
// 所有灯光初始化统一从这里取值；昼夜系统将来以此作为正午锚点
// ============================================================
const NOON_BASELINE = {
  environmentIntensity: 1.75,              // 环境光强度（HemisphereLight）
  toneMappingExposure: 1.33,               // 曝光（依赖 toneMapping 生效）
  backgroundColor: 0xf0ebe4,               // 背景色：浅暖灰
  sunIntensity: 2,                         // 太阳光强度
  sunColor: 0xffffff,                      // 太阳光颜色：中性白（明亮洁净风）
  sunPosition: { x: 2.1, y: 7.4, z: 4 },   // 太阳光位置
  shadowRadius: 3,                         // 阴影柔和度
  fillIntensity: 0.3,                      // 补光强度
};

const overlay = document.getElementById('overlay');

// 加载进度：手绘风进度条（模块内部用 requestAnimationFrame 自绘，外部只管喂进度）
const loadingProgress = mountLoadingProgress(overlay);
loadingProgress.setIndeterminate();
// 控制台可 __loading.setProgress(0.4) 手动预览进度效果（仅在加载完成前有效）
window.__loading = loadingProgress;

const clock = new THREE.Clock();
let roomInteractions = null;

const scene = new THREE.Scene();
scene.background = new THREE.Color(NOON_BASELINE.backgroundColor);

const camera = new THREE.PerspectiveCamera(50, window.innerWidth / window.innerHeight, 0.1, 200);
camera.position.set(5, 4, 6);

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
// NoToneMapping 下 toneMappingExposure 不生效，曝光滑杆依赖 toneMapping
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = NOON_BASELINE.toneMappingExposure;
renderer.shadowMap.enabled = true;
// PCFSoftShadowMap 会忽略 shadow.radius，改用 PCF 让「阴影柔和度」可调
renderer.shadowMap.type = THREE.PCFShadowMap;
document.body.appendChild(renderer.domElement);

const hemisphereLight = new THREE.HemisphereLight(0xffffff, 0x4a4a55, NOON_BASELINE.environmentIntensity);
scene.add(hemisphereLight);

const sunLight = new THREE.DirectionalLight(NOON_BASELINE.sunColor, NOON_BASELINE.sunIntensity);
sunLight.position.set(NOON_BASELINE.sunPosition.x, NOON_BASELINE.sunPosition.y, NOON_BASELINE.sunPosition.z);
sunLight.castShadow = true;
sunLight.shadow.mapSize.set(4096, 4096);
sunLight.shadow.radius = NOON_BASELINE.shadowRadius;
sunLight.shadow.normalBias = 0.02;
scene.add(sunLight);
scene.add(sunLight.target);

const fillLight = new THREE.DirectionalLight(0xffffff, NOON_BASELINE.fillIntensity);
fillLight.position.set(-5, 4, -4);
scene.add(fillLight);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;

// 阴影正交盒基准半径（模型加载后按房间尺寸更新）
let shadowBaseExtent = 5;
// 阴影盒低仰角扩容上限（黄昏长影子不被阴影盒边缘截断；正午仰角下扩容系数恒为 1，观感不变）
const SHADOW_EXPAND_MAX = 2;

// 移动太阳光后修正阴影相机：near/far 按新距离同步；仰角越低影子越长，
// 正交范围按 1/(2·sin仰角) 等比放大（上限 SHADOW_EXPAND_MAX），保证黄昏长影子完整延伸
function updateSunShadowCamera() {
  const shadowCamera = sunLight.shadow.camera;
  const dir = sunLight.position.clone().sub(controls.target);
  const elevation = Math.asin(THREE.MathUtils.clamp(dir.y / (dir.length() || 1), -1, 1));
  const expand = THREE.MathUtils.clamp(1 / (2 * Math.max(Math.sin(elevation), 0.01)), 1, SHADOW_EXPAND_MAX);
  const extent = shadowBaseExtent * expand;
  shadowCamera.left = -extent;
  shadowCamera.right = extent;
  shadowCamera.top = extent;
  shadowCamera.bottom = -extent;
  const distance = sunLight.position.distanceTo(controls.target);
  shadowCamera.near = Math.max(0.1, distance - extent * 2);
  shadowCamera.far = distance + extent * 2;
  shadowCamera.updateProjectionMatrix();
}

const gui = new GUI({ title: '灯光调试' });

// 昼夜系统：先建立统一灯光状态（lightingState）——面板回调与时间系统都只改状态，
// 由 updateLighting() 统一写入场景，互相不覆盖；t=12 精确回归 NOON_BASELINE
const dayNight = setupDayNight({
  scene,
  renderer,
  baseline: NOON_BASELINE,
  lights: { sun: sunLight, fill: fillLight, hemi: hemisphereLight },
  onSunMoved: updateSunShadowCamera,
});
const { lightingState, updateLighting } = dayNight;

// 面板滑块全部绑定 lightingState：.listen() 让时间系统驱动时滑块跟随显示实际值，
// 手动拖动（自动播放关闭且未拖时间滑块时）直接生效
const envFolder = gui.addFolder('环境');
envFolder.add(lightingState, 'envIntensity', 0, 4, 0.05).name('环境强度').onChange(updateLighting).listen();
envFolder.add(lightingState, 'exposure', 0, 3, 0.01).name('曝光').onChange(updateLighting).listen();
envFolder.addColor(lightingState, 'backgroundHex').name('背景色').onChange(updateLighting).listen();

const sunFolder = gui.addFolder('太阳光');
sunFolder.add(lightingState, 'sunIntensity', 0, 6, 0.05).name('强度').onChange(updateLighting).listen();
sunFolder.addColor(lightingState, 'sunColorHex').name('颜色').onChange(updateLighting).listen();
sunFolder.add(lightingState.sunPosition, 'x', -20, 20, 0.1).name('位置 X').onChange(updateLighting).listen();
sunFolder.add(lightingState.sunPosition, 'y', 0, 20, 0.1).name('位置 Y').onChange(updateLighting).listen();
sunFolder.add(lightingState.sunPosition, 'z', -20, 20, 0.1).name('位置 Z').onChange(updateLighting).listen();
sunFolder.add(lightingState, 'shadowRadius', 0, 20, 0.5).name('阴影柔和度').onChange(updateLighting).listen();

gui.add(lightingState, 'fillIntensity', 0, 3, 0.05).name('补光强度').onChange(updateLighting).listen();

// 「时间」分组挂在最后：timeOfDay 滑块 + 自动播放开关 + 播放速度
dayNight.attachTimeGui(gui);

// 调试入口：控制台 __dayNight.setTime(18.5) 可直接跳到某时刻查看昼夜效果
window.__dayNight = dayNight;

// 默认折叠面板；点击标题栏即可重新展开，全部调节功能保留
gui.close();

// Draco 解码器：room.glb 经过 gltf-transform 压缩，加载前必须配置解码器
const dracoLoader = new DRACOLoader();
dracoLoader.setDecoderPath('https://www.gstatic.com/draco/versioned/decoders/1.5.7/');

const loader = new GLTFLoader();
loader.setDRACOLoader(dracoLoader);
loader.load(
  '/room.glb',
  (gltf) => {
    const room = gltf.scene;

    room.traverse((child) => {
      if (child.isMesh) {
        child.castShadow = true;
        child.receiveShadow = true;
      }
    });
    scene.add(room);

    const box = new THREE.Box3().setFromObject(room);
    const center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());

    const maxDim = Math.max(size.x, size.y, size.z);
    const fov = THREE.MathUtils.degToRad(camera.fov);
    const fitDistance = ((maxDim / 2) / Math.tan(fov / 2)) * 1.4 / Math.min(1, camera.aspect);
    camera.near = Math.max(0.01, fitDistance / 100);
    camera.far = fitDistance * 100;
    camera.position
      .copy(center)
      .addScaledVector(new THREE.Vector3(1, 0.6, 1).normalize(), fitDistance);
    camera.updateProjectionMatrix();

    controls.target.copy(center);
    controls.update();

    // 局部环境反射：柜顶材质 metallic=1（经射线拾取确认顶面为 Metal_Textured_white.001，
    // 抽屉内壁为 Metal_Drawer_interior.001），PBR 金属的固有色完全来自环境反射，
    // 无 envMap 时物理上渲染为纯黑。
    // 仅给柜子材质单独挂 envMap（不动 scene.environment，房间其余部分光照与原始完全一致）。
    const CABINET_TOP_MATERIALS = ['Metal_Textured_white.001', 'Metal_Drawer_interior.001'];
    // 柜体压暗乘数：柜体贴图本身是全房最浅的哑光面（约 #c8c8c8），正午基准下接近过曝发白；
    // 只把带贴图的柜体材质乘 0.75 压暗，抽屉内壁（金属反射）与其余场景不动。
    // 实测对比：1.0 过曝 → 0.75 自然 → 0.65 偏暗沉
    const CABINET_BODY_DARKEN = 0.75;
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envRT = pmrem.fromScene(new RoomEnvironment(), 0.04);
    const seen = new Set();
    room.traverse((child) => {
      if (!child.isMesh) return;
      const mats = Array.isArray(child.material) ? child.material : [child.material];
      for (const m of mats) {
        if (m && CABINET_TOP_MATERIALS.includes(m.name) && !seen.has(m)) {
          seen.add(m);
          m.envMap = envRT.texture;
          m.envMapIntensity = 1.0;
          // 压暗柜体：只乘带贴图的柜身（贴图本身过浅），金属内壁不动
          if (m.map) m.color.setScalar(CABINET_BODY_DARKEN);
          m.needsUpdate = true;
        }
      }
    });
    console.log(`柜顶材质已挂 envMap：命中 ${seen.size} 个材质实例`);

    // 平行光的阴影相机默认只有 ±5 的范围，按房间尺寸放大，避免阴影被裁切
    // 系数收紧到 1.2：新模型撑大包围盒后，贴图分辨率被摊薄导致阴影变硬，收紧范围可提升有效精度
    const radius = size.length() / 2;
    const lightDistance = sunLight.position.distanceTo(center);
    sunLight.target.position.copy(center);
    shadowBaseExtent = radius * 1.2; // 供 updateSunShadowCamera 按仰角扩容用
    sunLight.shadow.camera.left = -radius * 1.2;
    sunLight.shadow.camera.right = radius * 1.2;
    sunLight.shadow.camera.top = radius * 1.2;
    sunLight.shadow.camera.bottom = -radius * 1.2;
    sunLight.shadow.camera.near = Math.max(0.1, lightDistance - radius * 2);
    sunLight.shadow.camera.far = lightDistance + radius * 2;
    sunLight.shadow.camera.updateProjectionMatrix();

    // 初始化点击交互（独立模块），需在模型加入场景后进行；
    // controls 供 sofa 相机运镜使用（飞行期间禁用 / target 过渡到电视）
    roomInteractions = setupRoomInteractions({ camera, controls, canvas: renderer.domElement, room });

    // 昼夜系统接管室内灯联动：灯的开关 API 来自 light 交互；
    // 自动渐亮渐灭由交互自身动画完成，用户手动点灯会被尊重（下一轮昼夜切换再接管）
    dayNight.setLamp(roomInteractions?.lamp ?? null);

    // 交互初始化完成、模型已就位，收起加载进度（补满 → 短暂停留 → 整层淡出）
    loadingProgress.finish();

    console.log('正午基准已生效，灯光调试面板在页面右上角（默认折叠，点击标题展开），可手动调节环境强度、曝光、背景色、太阳光与补光。');

    // 调试钩子（仅开发环境）：暴露场景 / 渲染器 / 柜子材质，便于控制台做消融实验
    if (import.meta.env.DEV) {
      const cabinetMats = [];
      room.traverse((child) => {
        if (!child.isMesh) return;
        const mats = Array.isArray(child.material) ? child.material : [child.material];
        for (const m of mats) {
          if (m && CABINET_TOP_MATERIALS.includes(m.name) && !cabinetMats.includes(m)) cabinetMats.push(m);
        }
      });
      window.__dbg = {
        scene, renderer, camera, room, controls,
        sun: sunLight, fill: fillLight, hemi: hemisphereLight,
        cabinetMats,
        listMaterials: () => {
          const out = new Map();
          room.traverse((c) => {
            if (!c.isMesh) return;
            const ms = Array.isArray(c.material) ? c.material : [c.material];
            for (const m of ms) {
              if (!m) continue;
              if (!out.has(m.name)) out.set(m.name, { count: 0, sample: m });
              out.get(m.name).count++;
            }
          });
          return [...out.entries()].map(([name, v]) => ({
            name,
            count: v.count,
            metalness: v.sample.metalness,
            roughness: v.sample.roughness,
            hasEnvMap: !!v.sample.envMap,
            envMapIntensity: v.sample.envMapIntensity,
            emissive: v.sample.emissive ? '#' + v.sample.emissive.getHexString() : null,
            emissiveIntensity: v.sample.emissiveIntensity,
            color: v.sample.color ? '#' + v.sample.color.getHexString() : null,
            map: !!v.sample.map,
          }));
        },
      };
    }
  },
  (evt) => {
    // 传输进度：room.glb 是本项目最大的资源，多数时间都花在这里
    if (evt && evt.total > 0) {
      loadingProgress.setProgress(evt.loaded / evt.total);
    }
  },
  (error) => {
    console.error('加载 /room.glb 失败：', error);
    const message = `模型加载失败：${error?.message ?? '未知错误，请按 F12 打开控制台查看详情'}`;
    // 加载层可能已被移除（正常流程）或仍在（异常时），两种情况都要能报错
    const failed = loadingProgress.fail ? loadingProgress.fail(message) : null;
    if (!failed) {
      const el = document.getElementById('overlay') || document.body;
      el.textContent = message;
      el.classList?.add('error');
      if (el.style) {
        el.style.display = 'flex';
        el.style.background = '#ffffff';
      }
    }
  }
);

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

renderer.setAnimationLoop(() => {
  const delta = clock.getDelta();
  roomInteractions?.update(delta);
  dayNight.update(delta); // 昼夜系统：自动播放推进 + updateSunByTime 单一状态源 + 室内灯联动
  controls.update();
  renderer.render(scene, camera);
});
