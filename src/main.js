import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import GUI from 'lil-gui';
import { setupRoomInteractions } from './interactions.js';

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

// 移动太阳光后按新距离修正阴影相机 near/far，避免阴影被裁切
function updateSunShadowCamera() {
  const shadowCamera = sunLight.shadow.camera;
  const extent = shadowCamera.right;
  const distance = sunLight.position.distanceTo(controls.target);
  shadowCamera.near = Math.max(0.1, distance - extent * 2);
  shadowCamera.far = distance + extent * 2;
  shadowCamera.updateProjectionMatrix();
}

const gui = new GUI({ title: '灯光调试' });

const envFolder = gui.addFolder('环境');
envFolder.add(hemisphereLight, 'intensity', 0, 4, 0.05).name('环境强度');
envFolder.add(renderer, 'toneMappingExposure', 0, 3, 0.01).name('曝光');
envFolder
  .addColor({ background: '#' + scene.background.getHexString() }, 'background')
  .name('背景色')
  .onChange((value) => scene.background.set(value));

const sunFolder = gui.addFolder('太阳光');
sunFolder.add(sunLight, 'intensity', 0, 6, 0.05).name('强度');
sunFolder
  .addColor({ color: '#' + sunLight.color.getHexString() }, 'color')
  .name('颜色')
  .onChange((value) => sunLight.color.set(value));
sunFolder.add(sunLight.position, 'x', -20, 20, 0.1).name('位置 X').onChange(updateSunShadowCamera);
sunFolder.add(sunLight.position, 'y', 0, 20, 0.1).name('位置 Y').onChange(updateSunShadowCamera);
sunFolder.add(sunLight.position, 'z', -20, 20, 0.1).name('位置 Z').onChange(updateSunShadowCamera);
sunFolder.add(sunLight.shadow, 'radius', 0, 20, 0.5).name('阴影柔和度');

gui.add(fillLight, 'intensity', 0, 3, 0.05).name('补光强度');

// 默认折叠面板；点击标题栏即可重新展开，全部调节功能保留
gui.close();

const loader = new GLTFLoader();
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

    // 平行光的阴影相机默认只有 ±5 的范围，按房间尺寸放大，避免阴影被裁切
    // 系数收紧到 1.2：新模型撑大包围盒后，贴图分辨率被摊薄导致阴影变硬，收紧范围可提升有效精度
    const radius = size.length() / 2;
    const lightDistance = sunLight.position.distanceTo(center);
    sunLight.target.position.copy(center);
    sunLight.shadow.camera.left = -radius * 1.2;
    sunLight.shadow.camera.right = radius * 1.2;
    sunLight.shadow.camera.top = radius * 1.2;
    sunLight.shadow.camera.bottom = -radius * 1.2;
    sunLight.shadow.camera.near = Math.max(0.1, lightDistance - radius * 2);
    sunLight.shadow.camera.far = lightDistance + radius * 2;
    sunLight.shadow.camera.updateProjectionMatrix();

    // 初始化点击交互（独立模块），需在模型加入场景后进行
    roomInteractions = setupRoomInteractions({ camera, canvas: renderer.domElement, room });

    overlay.style.display = 'none';
    console.log('正午基准已生效，灯光调试面板在页面右上角（默认折叠，点击标题展开），可手动调节环境强度、曝光、背景色、太阳光与补光。');
  },
  undefined,
  (error) => {
    console.error('加载 /room.glb 失败：', error);
    overlay.textContent = `模型加载失败：${error?.message ?? '未知错误，请按 F12 打开控制台查看详情'}`;
    overlay.classList.add('error');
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
  controls.update();
  renderer.render(scene, camera);
});
