# PROJECT_NOTES.md —— 项目交接文档

> 本文档供新接手的 AI（或开发者）快速了解项目全貌。读完即可独立维护。
> 最后更新：2026-09-27

---

## 1. 项目概述

Blender 建模的 3D 房间，导出 GLB 后在网页中展示，带点击交互。

| 项 | 内容 |
|---|---|
| 技术栈 | Vite 8 + Three.js 0.186 + lil-gui 0.21（仅这两个依赖，**禁止引入其他 UI/动画库**） |
| 启动 | `npm run dev`（Vite 开发服务器，默认 localhost:5173） |
| 模型 | `public/room.glb`（Blender 4.5 导出的 glTF 2.0，含多个独立命名的物体） |
| 屏幕贴图 | `public/screen.jpg`（screen 交互用） |
| 视频 | `public/tv.mp4`（tv 交互用；缺失时控制台 warn，不崩溃） |
| 代码结构 | `index.html`（含 #overlay 加载提示）/ `src/main.js`（场景+灯光+加载）/ `src/interactions.js`（全部交互，独立模块） |

**工作流**：改模型 → Blender 全选导出 GLB 覆盖 `public/room.glb` → 浏览器 `Ctrl+Shift+R` 强刷（防缓存）→ 回归测试所有交互。

**交互绑定规则**：交互按 **GLB 节点名** 查找（`room.getObjectByName`）。换模型但保持名字不变，交互自动延续；改了名字或漏导出，交互静默失效（控制台会 warn「未找到节点」）。

---

## 2. 光照系统（NOON_BASELINE 正午基准）

用户在调参面板上确认的满意正午光线，全部数值集中在 `main.js` 顶部的 `NOON_BASELINE`：

```js
environmentIntensity: 1.75   // HemisphereLight(0xffffff, 0x4a4a55) 强度
toneMappingExposure: 1.33   // ACESFilmicToneMapping 下的曝光
backgroundColor: 0xf0ebe4    // 浅暖灰背景
sunIntensity: 2             // DirectionalLight，颜色 0xffffff（中性白）
sunPosition: (2.1, 7.4, 4)
shadowRadius: 3             // 注意 renderer.shadowMap.type 是 PCF（PCFSoft 会忽略 radius）
fillIntensity: 0.3          // 补光 DirectionalLight(-5, 4, -4)，不投影
```

- **调参面板**：lil-gui，标题「灯光调试」，右上角，**默认折叠**（`gui.close()`），功能全保留。用户风格偏好：白色明亮洁净，**不要**偏黄偏暗。
- **将来做昼夜系统时**：以 NOON_BASELINE 为 `timeOfDay = 12` 的正午锚点做相对变化（早晚变暖变弱、夜晚归零 + 室内灯渐亮），用统一 `updateLighting()` 避免面板手动值与时间系统互相覆盖。
- 模型加载后会按房间包围盒自动放大太阳光的阴影相机范围（`shadow.camera.left/right/top/bottom`），避免阴影被裁切。移动太阳位置时 `updateSunShadowCamera()` 会同步修正 near/far。

---

## 3. 交互清单（interactions.js）

### 当前 GLB 实际节点名（重要！与 Blender 命名不完全一致）

代码用 `OBJECT_NAMES` 里的**后备名单**查找，当前 room.glb 的真实情况：

| 交互 | 代码期望名 | 当前 GLB 实际节点 | 说明 |
|---|---|---|---|
| pillow | `pillow` | pillow | 正常 |
| chair | `chair` → 后备 | **Sketchfab_model** | 椅子是 Sketchfab 模型子树，无 chair 节点 |
| screen | `screen` | screen | 正常 |
| clock | `clock` → 后备 | **Back_Clock_0** | 无 clock 父级；**ring 与钟体是平级**（代码已处理：ring 跟随钟体一起浮动） |
| box → cabinet | `box` → 后备 | **cabinet 直接挂场景根** | 无 box 父级，点 cabinet 本体触发 |
| fan | `fan` → 后备 | **head（含 blades 子级）与 base 平级挂场景根** | 无 fan 父级分组；命中区 = head 子树 + base，两者都算 |
| fan head | `fan_head` → 后备 | **head** | 摇头动画节点，在风扇子树内查找，只改局部 Y 轴 |
| fan blades | `fblades` → 后备 | **blades**（head 的子级） | 风叶动画节点，在 head 子树内查找，只改局部 Z 轴 |
| fan base | `fan_base` → 后备 | **base** | 仅作命中区（fan 分组存在时被子树覆盖，无需单独绑定） |
| cat | `cat` | cat | 猫，**在 chair（Sketchfab_model）子树内**；命中优先级高于 chair（点猫只出气泡） |
| note | `note` | note | 便签；网格 `Sweep_Mat_0`（含 board / page 两个材质），写字只换材质名 `page` 的贴图 |
| screen.001 (tv) | `screen001` → 后备 `screen.001` | **screen001** | ⚠️ GLTFLoader 的 `sanitizeNodeName` 会删掉节点名里的 `.`，GLB 里的 `screen.001` 进场景后叫 **screen001**；只写 `screen.001` 永远找不到（两个名字都已列入后备） |

> 若以后重新导出带规范 chair/clock/box 节点的模型，无需改代码即可生效（名单按顺序匹配）。

### 交互行为与关键常量（均在 interactions.js 顶部，带中文注释）

| # | 物体 | 行为 | 类型 | 关键参数 |
|---|---|---|---|---|
| 1 | pillow | 上浮 0.5s → 高位悬停 3s（轻微浮动 + scale 膨胀脉动 0~1.1）→ 落回 0.5s，自动复位 | 一次性（状态机 idle→rising→holding→falling，期间点击忽略） | FLOAT_AMPLITUDE=0.25，HOLD_DURATION=3 |
| 2 | chair | 转身面向镜头，最短路径每帧靠近 10%，开关式 | 开关式 | CHAIR_FACING_OFFSET=π（模型正面与局部+Z 差半圈）；用**四元数预乘偏航**实现（该模型烘焙了 -90° X 旋转，直接改 rotation.y 会侧翻） |
| 3 | screen | 贴图换成 /screen.jpg，再点恢复；map 与 emissiveMap 一起换；材质已克隆避免共享污染 | 开关式 | flipY=true（此前 false 导致画面颠倒，勿改回） |
| 4 | clock + ring | 整体上浮悬停 3s，ring 仅悬停阶段高频震动（±0.15rad、8Hz） | 一次性 | RING_AXIS='z' |
| 5 | cabinet（box） | 沿自身局部 +Z 轴拉出深度一半（Box3 计算），1s easeOutCubic，开关式 | 开关式 | DRAWER_PULL_DIRECTION=(0,0,1)，方向不对改这里 |
| 6 | fan（落地扇） | 一个开关同时控制两组动画：blades **只绕自身局部 Z 轴**旋转（`rotation.z = 初始 rotation.z + 累计角度`），head 绕自身局部 Y 正弦摇头；关闭后 blades 缓速减到下一个整圈并精确复位、head 平滑回初始朝向，两者互不阻塞 | 开关式 | FAN_INITIAL_ACTIVE=false，FAN_BLADES_MAX_SPEED=18（观感偏慢，按实测倍率补偿过），**转轴锁定局部 Z（Blender 确认，禁止改 rotation.x/y、禁止四元数）**，FAN_BLADES_SPIN_SIGN=+1（仅控转向），FAN_SPIN_UP/DOWN_DURATION=1.5/3，FAN_HEAD_SWING_AMPLITUDE=±35°，FAN_HEAD_SWING_PERIOD=5.6 |
| 7 | cat | 点击猫（chair 子树内）：猫头顶弹出 HTML 对话气泡（挂 `#ui-layer` 覆盖层，每帧把猫头顶世界坐标 `project(camera)` 成屏幕坐标跟随，2.5s 后 CSS 淡出）；**命中 cat 的 Mesh 时只出气泡、不触发 chair 转身** | 一次性（不翻转状态，可重复点） | CAT_BUBBLE_TEXT="喵o(=•ェ•=)m"，CAT_BUBBLE_DURATION=2.5，CAT_BUBBLE_OFFSET_RATIO=0.08 |
| 8 | note | 点击便签：先算「观赏位」（相机位置 + 视线方向 × NOTE_VIEW_DISTANCE），位置/缩放/朝向一起 easeInOutCubic 平滑移过去（朝向用「纸面法线对准镜头」的四元数 slerp，且移动/停留期间每帧重算，镜头被拖动时便签始终正对）→ 到位后 CanvasTexture 逐字手写 hello（每字母 0.4s 描边）→ 停留 2.5s → 位置/朝向/缩放整体缓动回原位、墨迹同步淡出（transform 全套精确复位） | 一次性（状态机 idle→moving→writing→holding→returning，期间点击忽略） | NOTE_VIEW_DISTANCE=1.2（米，太近会被近平面裁），NOTE_VIEW_SCALE=1.55（纸面 0.311m×0.433m，实测占屏高≈75%），NOTE_MOVE/RETURN_DURATION=0.8，NOTE_HOLD_DURATION=2.5，NOTE_LETTER_DURATION=0.4，NOTE_PAGE_MATERIAL='page'，NOTE_TEXT_UP_LOCAL=(0,0,-1)（文字朝上=局部 -Z，由 UV 反推），NOTE_FLIP_FACE=false（看到纸背就改 true） |
| 9 | screen001 (tv) | 点击电视屏幕：播放 /tv.mp4（VideoTexture，`muted` + `loop`），再点暂停并恢复原贴图；map 与 emissiveMap 一起换（屏幕有自发光）；材质已克隆避免共享污染 | 开关式 | TV_VIDEO_URL='/tv.mp4'，TV_FIT_UV_RECT=true（按屏幕 UV 子区域铺满视频），TV_TEXTURE_ROTATION=-π/2（画面顺时针转 90°，方向不对只改这个常量），加载失败只 `warn` 提示、恢复原图、本次点击不生效 |

> **cat 气泡**：`catBubble` 是 `#ui-layer` 里的 `div.cat-bubble`（白底圆角 + `::after` 小尾巴 + opacity 过渡淡入淡出）。锚点取猫世界包围盒顶面中心并转成 cat 局部坐标（`localAnchor`），每帧 `localToWorld → project(camera)` 得到屏幕坐标，所以猫随椅子转身时气泡跟着移动；位置写成 `transform: translate(x,y) translate(-50%,-100%)`，让气泡底边中点（尾巴）贴住猫头顶。**点击优先级靠绑定顺序保证**：`bindMeshes` 先绑 cat、再绑 chair，`meshToTarget` 先到先得，射线命中猫的 Mesh 就只返回 cat。
>
> **note 写字 + 观赏位**：只把纸面材质（名为 `page`）的 `map` 换成 512×512 CanvasTexture，初始画成纸色空白。字母笔画由 `NOTE_LETTER_STROKES` 定义（单位方格折线点列，h/e/l/o 各若干笔），按弧长 `tracePartialPath` 逐帧描出；每笔先描一层淡而粗的「墨迹晕染」再描实笔，得到笔迹粗细感。文字区域按纸面 UV 范围（`computeUvBounds`）内缩，避免被裁掉。
> **朝向**没有沿用 chair 的绕世界 Y 轴偏航，而是「把纸面法线转到指向镜头的方向」再绕法线滚转对齐文字朝上（`setFromUnitVectors` + 绕法线 `setFromAxisAngle`，slerp 过渡）——便签纸面法线接近竖直，绕 Y 轴永远转不到镜头。文字朝上的局部轴由 UV 反推（实测 `u↔局部+X`、`v↔局部-Z`，故 `NOTE_TEXT_UP_LOCAL=(0,0,-1)`）；看到纸背就把 `NOTE_FLIP_FACE` 改 true。
> **观赏位定位要迭代两次**（踩坑）：纸面中心与 note 节点原点不重合（原点在纸的一角，偏移约 0.22m），而「正对镜头」的朝向又取决于节点最终落在哪，两者互相依赖。只算一次会让纸面中心偏离观赏位（实测偏到 1.53m 而非 1.2m）。`beginNoteView` 因此按目标位置迭代两次：试算朝向 → 量纸面中心（`Box3.setFromObject(pageMesh)`）→ 在父级局部空间里修正节点位置 → 再算一遍收敛。修正后实测纸面中心正好落在 1.2m、屏幕正中（NDC≈0,0）。
> **屏幕占比**：纸面本身 0.311m × 0.433m（竖长方形，`note` 节点 scale≈0.0131）。在 fov 50°、距离 1.2m 下，`NOTE_VIEW_SCALE=1.55` 实测占屏高 74.6%、屏宽 48.6%，完整不裁切；放大到 3 倍会占屏高 119%，上下被裁掉（用户要求 70%~80%，改这个常量即可）。
>
> **tv 视频**：`<video>` 元素设 `muted + loop + playsInline` 后包成 `VideoTexture`；若屏幕 quad 只用了贴图的一小块 UV，则按该 UV 范围设 `repeat/offset` 把视频铺满（`TV_FIT_UV_RECT`）。视频加载失败走 `error` 事件：`warn` 提示 + 恢复原贴图 + 本次点击不生效，不崩溃（与 screen 交互同款容错）。
>
> **tv 画面旋转（重要，别照搬直觉写法）**：屏幕 quad 的 UV 只占贴图子区域（实测 u≈0.369~0.537、v≈0.604~0.998），所以**不能**只写 `texture.center.set(0.5,0.5) + texture.rotation` 了事——three.js 的 UV 变换是 `uv' = S · R(-rotation) · (uv - center) + center + offset`（先绕 center 旋转，再缩放/平移），照搬会把画面绕 center 转出可见区域，整屏变黑。正确做法是旋转与铺满一起算：`computeUvRectFit(uv, rotation)` 按旋转角度反推 `repeat/offset`（±90° 时 u/v 轴互换），再由调用方设 `center=(0.5,0.5)`、`rotation=TV_TEXTURE_ROTATION`、`needsUpdate=true`。已用脚本按 three.js `Matrix3.setUvTransform` 同款公式校验：0 / ±90° / 180° 下屏幕四角都精确落在 [0,1]，画面完整铺满。`map` 与 `emissiveMap` 指向**同一个 VideoTexture 对象**，three.js 0.186 按每个贴图各自算 `mapTransform` / `emissiveMapTransform`，所以两个通道的旋转天然一致。方向不对只改顶部常量 `TV_TEXTURE_ROTATION`（-π/2=顺时针，+π/2=逆时针）。

> 风扇实现要点：**风叶旋转全代码只有一行** `blades.rotation.z = initialRotationZ + angle`；`initialRotationZ` 在加载时记录，`angle` 为相对初始值的累计角度（开启时按转速增长，关闭时缓动到「沿原转向的下一个 2π 整数倍」再归零，归零处与初始朝向完全重合、无视觉跳变，从而精确复位）。**禁止**四元数 / `quaternion.multiply` / 任何带动 x、y 轴的写法，也**禁止** `rotation.z +=` 无基准累加。验证日志：`[fan] rotation.x/y/z ... x/y 未变=true`，开启时 z 持续增长、x/y 恒为初始值，关闭减速后 z 回到初始值。开关切换瞬间记录当前转速/摇头幅度作为缓动起点（easeInOutCubic），中途反复切换也连续无跳变。当前 GLB 无 fan 分组，head/blades/base 三者都算命中区；以后导出规范结构 `fan → base → head` 后自动改为整棵 fan 子树（head/blades 会在 fan 子树内查找，避免与其他模型同名节点误绑）。

### 通用机制

- **点击 vs 拖拽**：mousedown→mouseup 位移 < 5px（CLICK_DRAG_THRESHOLD）才算点击，避免转视角误触。
- **悬停光标**：命中可交互 Mesh 时 cursor=pointer。
- **射线分发**：`interactiveMeshes` 数组 + `meshToTarget` Map，Mesh → 交互目标，traverse 绑定整棵子树。**绑定顺序即优先级**（先到先得）：cat 先于 chair 绑定，所以点猫只出气泡；点椅子其余部位仍是 chair 转身。命中判定只看 `interactiveMeshes`，其他房间模型不会挡住点击。
- **动画驱动**：全部由渲染循环 `clock.getDelta()` 推进，正弦/缓动函数实现，**未用 gsap 等动画库**。一次性动作阶段边界数值连续，无跳变。
- **复位基准**：初始 transform 在加载时记录（`initialPosition/Rotation/Scale`），物体在 Blender 里改了世界坐标也无需改代码。

---

## 4. 开发约定（新 AI 必须遵守）

1. 不引入 three / lil-gui 之外的库（用户是极简技术栈原则）
2. 可调参数一律提取为代码顶部常量 + 中文注释，方便用户自己改数字
3. 动画必须平滑（缓动/插值），禁止瞬间跳变；开关式交互必须可精确复位
4. 改交互时不动灯光系统和模型加载逻辑；新交互写在 interactions.js，保持主文件干净
5. 物体在 Blender 中命名规范：英文小写、有意义；动画物体的**原点**要放在动画基准点（如门轴、抽屉抽拉起点、扇叶轴心）
6. 覆盖 room.glb 后必须**全量回归测试**所有交互

## 5. 待办 / 计划中

- **昼夜系统**：光照随 timeOfDay（0–24）变化，围绕 NOON_BASELINE 做相对变化，夜晚渐亮室内灯，面板加时间滑块 + 自动播放开关。尚未开始。
- **新增模型**：room.glb 已加入 cat / note / screen.001 三个可交互物体（见交互清单 #7–#9），另有若干纯展示模型；cabinet 也被更换/移动过。换模型后首件事：刷新页面回归测试**全部 9 个**交互。

## 6. 已知问题 / 踩坑记录

- **节点名被 GLTFLoader 改写**：`PropertyBinding.sanitizeNodeName` 会删掉节点名里的 `.` `:` `/` `[` `]`，并把空白换成 `_`。所以 GLB 里的 `screen.001` 进场景后叫 **screen001**，用原名 `getObjectByName` 永远找不到（`OBJECT_NAMES.tv` 已同时列两个名字）。以后遇到带点的节点名都要留意。
- **便签正对镜头不能用 chair 的偏航写法**：chair 那套是绕世界 Y 轴偏航，而便签纸面法线可能接近竖直，绕 Y 轴永远转不到镜头。note 改为「把纸面法线对齐到镜头方向」的四元数 slerp（详见交互 #8 说明）。
- **观赏位不能只算一次**：纸面中心 ≠ note 节点原点，且朝向取决于节点最终位置，互相依赖；只算一次会让纸面中心停在 1.53m 而不是 1.2m。已改为迭代两次收敛（详见交互 #8 说明）。
- **note 字形被纵向拉伸（已知，未修）**：纸面 UV 是 0~1 的 0.311m×0.433m 竖长方形，画布是正方形，所以画布被纵向拉伸 1.39 倍；而字格又按「纸面全高」来画（`rect.h` ≈ 全画布高、`cellW` ≈ 全宽/5），导致每个字母在纸上约 1:7 的细高比例，`hello` 的 e/o 看起来像细长竖椭圆。`NOTE_GLYPH_WIDTH_FIX` 只压缩了字形宽度，方向反了、治不了「太高」。若要修：让字格高度 = 字格宽度 × (纸宽/纸高)（即画布内 0.311/0.433≈0.72 倍），并把文字块垂直居中。**用户明确要求「写字逻辑不变」，故本次未改。**
- 扇叶转轴：早期误用 `rotation.x` 并按 `rotation[axis] +=` 无基准累加，既转轴错又无法复位。已改为**只绕局部 Z 轴**、`rotation.z = initialRotationZ + angle`（Blender 确认 blades 只能绕自身局部 Z 转，x/y 绝不能动）
- 屏幕图片颠倒：glTF 约定 flipY=false 与 TextureLoader 默认 true 冲突，已修（flipY=true）
- 椅子转反：模型正面朝向与局部 +Z 差 180°，用 CHAIR_FACING_OFFSET=π 修正
- ring 与钟体平级而非父子：代码已兼容（separate 标记），若以后导出规范层级则自动切换逻辑
- lil-gui 参数只存在内存：用户调好后已写死进 NOON_BASELINE，改灯光默认值须改这里而非面板
- 浏览器缓存旧 GLB：覆盖后必须 Ctrl+Shift+R 强刷
