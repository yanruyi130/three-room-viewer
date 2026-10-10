# PROJECT_NOTES.md —— 项目交接文档

> 本文档供新接手的 AI（或开发者）快速了解项目全貌。读完即可独立维护。
> 最后更新：2026-09-28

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
| 代码结构 | `index.html`（含 #overlay 加载提示）/ `src/main.js`（场景+灯光+加载+面板）/ `src/interactions.js`（全部交互，独立模块）/ `src/daynight.js`（昼夜时间系统，独立模块） |

**工作流**：改模型 → Blender 全选导出 GLB 覆盖 `public/room.glb` → 浏览器 `Ctrl+Shift+R` 强刷（防缓存）→ 回归测试所有交互。

**交互绑定规则**：交互按 **GLB 节点名** 查找（`room.getObjectByName`）。换模型但保持名字不变，交互自动延续；改了名字或漏导出，交互静默失效（控制台会 warn「未找到节点」）。

---

## 2. 光照系统（NOON_BASELINE 正午基准 + 昼夜时间系统）

### 2.1 正午基准 NOON_BASELINE（main.js 顶部）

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

- **调参面板**：lil-gui，标题「灯光调试」，右上角，**默认折叠**（`gui.close()`），功能全保留。用户风格偏好：白色明亮洁净，**不要**偏黄偏暗。滑块全部绑定 `lightingState`（`.listen()` + `.onChange(updateLighting)`），见 2.2 防覆盖机制。

### 2.2 昼夜时间系统（src/daynight.js，已实现）

**接入方式**（main.js）：`setupDayNight({ scene, renderer, baseline: NOON_BASELINE, lights, onSunMoved })` 返回 `{ update, updateSunByTime, updateLighting, lightingState, attachTimeGui, setTime, setLamp, getLamp }`，渲染循环里 `dayNight.update(delta)` 每帧驱动；返回值挂 `window.__dayNight`，控制台 `__dayNight.setTime(18.5)` 可直接跳时刻看效果。

**单一状态源（核心约束）**：`updateSunByTime(t)` 每帧调用，t = timeOfDay（0–24），**一切灯光参数由 t 推导，任何地方不得绕过它直接改灯光**。面板回调与时间系统都只改 `lightingState`，由 `updateLighting()` 统一写入场景，互相不覆盖。t=12 时所有参数**精确回归 NOON_BASELINE**（初始化时 console 校验锚点并打印结果）。t 未变化时跳过重算——保留面板手动调节值，时间一旦变化即重新接管。

**一天阶段划分**（顶部常量）：黎明（5–7）→ 白天（7–17）→ 黄昏（17–19.5）→ 夜晚（19.5–次日 5）。黄昏/黎明是独立阶段，不是过场。

**时间面板**（attachTimeGui 挂「时间」分组）：`timeOfDay` 滑块（0–24、步进 0.05、`.listen()` 自动播放时跟随显示，拖动立即生效）、「自动播放」开关、「播放速度」滑块（AUTO_PLAY_SPEED=0.5 即 1 秒 ≈ 0.5 小时，上限 AUTO_PLAY_MAX_SPEED=3）。

**太阳弧线**：圆心 = 阴影目标（房间中心），方位恒为正午方向延伸，半径全天恒定（阴影相机 near/far 全天有效）。仰角由关键帧给出，位置 = 圆心 + 半径 × (cos仰角·方位, sin仰角)；t=12 时直接取基准位置覆盖，消除三角函数浮点误差。

**太阳关键帧**（`DUSK_SUN_KEYS` / `DAWN_SUN_KEYS` 顶部常量数组；intensity = 相对基准的比例，elev = 仰角度数）：
- 黄昏（**太阳/天空分离**：太阳光可见周期只走暖色系，每帧 G>B，粉紫只放背景里）：17:00 浅暖金 0xffd9a0 / 40% → 18:00 蜜桃橙 0xffb37a / 25% → 18:45 浓郁橙红 0xff8a5c / 13.75% → 19:00 落地前加深 0xe07050 / 5% → 19:30 熄灭（0x502d20 暖深棕 / 0 / -3°）。**18:45 后强度加速衰减**（斜率 -0.15 → -0.35/时）——用明度变化代替色相变化制造退场感，长影子随之加速变淡；17:00–18:45 强度衰减与仰角曲线（18:00=10°、18:45=6.25° 共线值）与初版完全一致，影子节奏不变
- 黎明（黄昏的镜像：颜色倒序、由暗入亮，强度略低、色调偏冷粉）：5:00 熄灭 → 5:30 冷粉 0xd9a0b0 / 8% → 6:00 日出橙红 0xffb36b / 32% → 7:00 冷粉金 0xffd2bd / 36%
- 白天 7–17：上午 sin、下午 1-cos 曲线插值到正午（正午处斜率为 0，峰值平滑）
- 夜晚：强度 0，太阳停在地平线下（NIGHT_SUN_ELEV=-3°，不可见）

**环境/背景/补光随昼夜同步**（ENV_KEYS / BG_KEYS 顶部常量数组）：
- 环境强度：夜晚 0.15（NIGHT_ENV_INTENSITY）→ 黎明从 0.5 起步 → 白天 1.75（引用 baseline，不复制数字）→ 黄昏 17→19.5 降到 0.5（DUSK_END_ENV_INTENSITY）→ 21 点后回 0.15
- 背景色（**天空变色归背景管**，粉紫系只出现在背景里——面积大、颜色淡，暖粉→玫瑰紫是氛围加分项）：深蓝 0x1a2333 → 黎明经冷粉灰 0xdccbd8 → 白天 0xf0ebe4 → 18:30 暖粉灰 0xe8cfc2（DUSK_TINT_BG）→ **19:45 玫瑰紫余晖 0xc9a4b8（DUSK_ROSE_BG，太阳 19:30 熄灭后的天光残留）** → 20:30 入深蓝，不直接跳夜色
- 补光随太阳强度等比例缩放（夜晚归零，室内灯接管）；曝光不随昼夜变化，恒为基准值

**室内灯联动**（syncLamp，调用 light 交互导出的 `lamp: { isOn(), setOn(on) }`；`setOn` 只翻转开关状态，渐亮渐灭由交互自身动画完成）：
- LAMP_ON_TIME=18:30（黄昏中段）自动渐亮——天没全黑、冷暖光共存的出片时刻；LAMP_OFF_TIME=6:00 天亮渐灭（窗口跨午夜）
- 用户手动点灯 → `lampManual=true`，自动系统不再干预；跨过下一个切换点（`crossedLampBoundary` 按正向绕 24h 解释，兼容自动播放跨午夜、滑块跳变与回拨）时再接管

**防覆盖机制**：面板「环境/太阳/补光」各滑块显示当前时刻实际值（`.listen()` 跟随）；时间系统驱动时滑块跟随更新不报错；自动播放关闭且不拖时间滑块时，手动调节直接生效。

**夜间优化**：太阳强度 ≤ 0.001 时 `sun.visible=false` 跳过阴影渲染；手动调回强度自动恢复。阴影相机（main.js `updateSunShadowCamera`，太阳移动时经 onSunMoved 调用）正交范围按 1/(2·sin仰角) 等比放大（上限 SHADOW_EXPAND_MAX=2），保证黄昏低仰角长影子不被阴影盒边缘截断；正午仰角下扩容系数恒为 1，观感不变。模型加载后仍按房间包围盒 × 1.2 放大基准范围（shadowBaseExtent）。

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
| watering（浇花壶） | `watering top` → 后备 | **polySurface18_water_0**（壶身，water/rubber/grass/iron）+ **top**（壶顶/壶嘴，iron） | 无 watering 父级；壶身与壶顶是**场景根平级节点**，代码新建临时 `wateringPivot`（Group）把两者 `attach` 到一起，整体平移/倾倒才不脱节；**命中区 = 整个 `wateringPivot` 子树（壶身 + 壶顶，点任意部位都触发）** |
| plant | `plant.001` → 后备 | **PLANT**（lambert2） | GLB 里没有 `plant.001`，只有平级的 `plant`（potter/flower）与 `PLANT`；`OBJECT_NAMES.plant = ['plant.001','PLANT','plant']` 按顺序匹配到 **PLANT** |
| record | `record` → 后备 | 无 record 父级；**player / run / cover** 都是场景根平级节点 | Blender 集合 record 不导出为节点（record book / record table001 是同名前缀的展示物，不参与交互） |
| light（台灯） | `light` → 后备 | **lit**（灯罩，Ceramic）+ **Object_7.001**（灯座，进场景后叫 **Object_7001**） | 两个平级节点都算命中区；发光部件取第一个命中的 `lit` |
| photo（frameset） | 名字含 `photo` 的 Mesh | **photo / photo.001 … photo.007**（共 8 张） | Blender 集合 frameset 不导出为节点；遍历全树把名字含 `photo` 的 Mesh 全部注册（`.001` 进场景后变 `photo001`，仍含关键词） |
| sofa | `sofa_body` → 后备 `sofa body`、`sofa` | **sofa body**（GLB 原名带空格，进场景后 sanitize 成 **sofa_body**） | 点沙发任意部位触发相机运镜（OBJECT_NAMES 三个名字都已列入） |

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
| 9 | screen001 (tv) | 点击电视屏幕：播放 /tv.mp4（VideoTexture，`muted` + `loop`），再点暂停并恢复原贴图；map 与 emissiveMap 一起换（屏幕有自发光）；材质已克隆避免共享污染。**开关入口已重构为幂等函数 `tvPowerOn()` / `tvPowerOff()`**（已播/已停则直接 return，多次调用无副作用），手动点击与 sofa 运镜联动共用同一条路径 | 开关式 | TV_VIDEO_URL='/tv.mp4'，TV_FIT_UV_RECT=true（按屏幕 UV 子区域铺满视频），TV_TEXTURE_ROTATION=-π/2（画面顺时针转 90°，方向不对只改这个常量），加载失败只 `warn` 提示、恢复原图、本次点击不生效 |
| 10 | watering（浇花壶） | 点击壶的**任意部位**（命中区 = 整个 `wateringPivot` 子树：壶身 `polySurface18_water_0` + 壶顶 `top`）：壶沿缓动曲线飘到 **plant 的右上方**（悬浮点 = plant.001 世界包围盒中心 + `WATERING_HOVER_OFFSET`，同时偏航让壶嘴对准植物）→ 绕自身局部轴下压约 40° 倾倒 → THREE.Points 水滴从壶嘴射出（受重力下落，落到植物包围盒顶面高度即消失）→ 壶身回正 + 飘回原位精确复位。**喷水结束后通过事件总线 `emit('wateringDone')` 自动触发一次植物抖动**（两交互解耦，互不直接引用） | 一次性（状态机 idle→floating→pouring→spraying→restoring，期间点击忽略） | WATER_MOVE_DURATION=1.2，**WATERING_HOVER_OFFSET=(0.45,0.55,0)（plant 包围盒中心的世界坐标偏移：右改 X、上改 Y）**，WATER_APPROACH_YAW=true，WATER_POUR_ANGLE=40°，**WATER_POUR_AXIS='z' / WATER_POUR_SIGN=+1（倾倒轴与方向，压反了就改）**，WATER_POUR_DURATION=0.5，WATER_SPRAY_DURATION=3，WATER_RETURN_DURATION=0.8；**WATER_EMIT_OFFSET_LOCAL=(-0.18,0.08,0) / WATER_EMIT_DIRECTION_LOCAL=(-0.3,-1,0)（发射点与初速度方向，按实际模型微调）**，WATER_PARTICLE_COUNT=300，WATER_EMIT_RATE=90，WATER_PARTICLE_SPEED=1.1，WATER_GRAVITY=-6.5，WATER_PARTICLE_SIZE=0.022，WATER_PARTICLE_COLOR=0x9fd8ff（淡蓝半透明） |
| 11 | plant（植物） | 点击植物：绕自身局部 **X、Z** 两轴小幅高频抖动，幅度按指数衰减包络从 0.06rad 衰到 0（阻尼效果），X/Z 相位错开更自然，结束精确复位。也被浇花完成事件自动触发 | 一次性（状态机 idle→shaking，期间点击忽略） | PLANT_SHAKE_AMPLITUDE=0.06，**PLANT_SHAKE_FREQUENCY=3.96（原 7.2 太机械，降到 55%）**，PLANT_SHAKE_DURATION=1.5，**PLANT_SHAKE_DECAY=4（指数衰减系数 k，包络 = e^(-k·t) 纯指数，开头明显、尾部柔和渐弱）**，PLANT_SHAKE_PHASE=π/2（= 90°，X/Z 两方向不同步），PLANT_SHAKE_AXIS_X='x' / PLANT_SHAKE_AXIS_Z='z' |
| 12 | record（唱片机） | **点击分发按命中物体名区分**：命中 `player` 或 `run` → 播放开关（**player 绕自身原点旋转固定 10°（PLAYER_ROTATE_ANGLE）**，0.8s easeInOutCubic；run 渐启渐停自转≈1 转/秒；播放期间在 record 上方生成 5 个彩色音符 Sprite（CanvasTexture 画 ♪ ♫），正弦跳动 + 缓慢上升 + 淡出循环补充；停止时 player 转回、run 减速到整圈归零、音符清空）；命中 `cover` → **独立开关**，绕自身局部铰链轴开约 61.875°、再点平滑合回（与播放状态互不干扰） | 开关式（player/run 播放态、cover 开合态各自独立） | RECORD_SPIN_SPEED=2π，**RECORD_SPIN_AXIS='z'（实测局部 Z → 世界竖直，唱盘法线）**，RECORD_SPIN_SIGN=+1，RECORD_SPIN_UP/DOWN_DURATION=1.2/2；唱臂：**RECORD_PLAYER_ROTATE_AXIS='z'（局部 Z → 世界竖直，水平面内摆动）**，RECORD_PLAYER_ROTATE_DURATION=0.8，**PLAYER_ROTATE_ANGLE=-Math.PI/18（固定 10°，方向与幅度都在这一个常量里调，取负 = 反向；已不再按几何算落点）**；**RECORD_COVER_AXIS='y'（实测局部 Y → 世界 Z，水平铰链边）/ RECORD_COVER_SIGN=-1（方向正确，本次未动）**，**RECORD_COVER_ANGLE=61.875°（110° × 0.75 × 0.75，约最初 0.56 倍）**，RECORD_COVER_DURATION=0.7；音符：RECORD_NOTE_COUNT=5，RECORD_NOTE_SYMBOLS=['♪','♫']，RECORD_NOTE_COLORS 5 色，RECORD_NOTE_LIFETIME=2.4 |
| 13 | light（台灯） | 点击灯罩或灯座：**开**→灯罩材质 emissive 设暖黄 0xffc26b、emissiveIntensity 从 0 渐变到 1.5（0.5s），同时在灯罩世界中心加一盏暖黄 PointLight 强度渐变到 2；**关**→两者渐变归零并精确还原原材质状态。**setupRoomInteractions 额外导出 `lamp: { isOn(), setOn(on) }` 供昼夜系统联动**（setOn 只翻转开关状态，渐亮渐灭仍由交互自身动画完成） | 开关式 | LIGHT_EMISSIVE_COLOR=0xffc26b，LIGHT_EMISSIVE_MAX=1.5，LIGHT_POINT_INTENSITY=2，LIGHT_POINT_DISTANCE=4，LIGHT_TRANSITION_DURATION=0.5；材质已克隆并保存原 `emissive/emissiveIntensity` 引用，关闭时还原 |
| 14 | photo（相框） | 点击 frameset 里任意一张照片：**与 note 同思路「运到镜头前」**——沿视线方向移到相机前方（相机位置 + 视线方向 × `PHOTO_VIEW_DISTANCE`），朝向用「照片法线对准镜头」的四元数 slerp（每帧重算，镜头被拖动时始终正对）+ 后仰角，放大到基本铺满屏幕；**没有写字动画，到观赏位停留直到再次点击**，再点一次平滑回原位（transform 精确复位）。**同时只允许一张处于观赏状态**，点第二张时第一张自动回位 | 一次性状态机（idle→moving→holding→returning，moving/holding 时再点=回位，returning 途中忽略点击） | PHOTO_NAME_KEYWORD='photo'（按关键词批量注册），**PHOTO_VIEW_DISTANCE=1.3**，**PHOTO_VIEW_SCALE=3**（放大倍数，实测占屏比例后微调），**PHOTO_VIEW_TILT=0.21**（后仰角，方向反了改负值），PHOTO_MOVE_DURATION=0.8，PHOTO_RETURN_DURATION=0.8；PHOTO_FORWARD_LOCAL=(0,0,1)（正面）/ PHOTO_UP_LOCAL=(0,1,0)（朝上）；贴图用 GLB 自带的，不换图 |
| 15 | sofa（沙发） | 点击沙发：**相机运镜**——相机与 `controls.target` 同时 easeInOutCubic 飞行（落点 = sofa 世界坐标 + `SOFA_VIEW_OFFSET`，target = screen.001 世界坐标，落点后拖拽以电视为中心），飞行期间 `controls.enabled=false`、到位恢复；**到达即调用 `tvPowerOn()`（幂等）自动开电视**（sofa 代码不含任何播放/纹理/材质逻辑）；Esc 或再点沙发 → 从**当前位置**平滑飞回出发前保存的原视角（精确复原）；运镜期间其他交互点击被忽略（sofa 与 tv 除外） | 观赏状态机（idle→movingToView→holding→returning；holding 时再点=回位，moving/returning 途中忽略） | **SOFA_VIEW_OFFSET=(0, 0.45, 0.9)**（相机落点相对 sofa 原点的世界偏移，米：X 右 / Y 上 / Z 前后，实测微调），SOFA_FLIGHT_DURATION=1.2（去程回程共用） |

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

> **新增交互（#10–#14）要点**：
> - **Blender 集合不导出为节点**：`record` / `frameset` 这两个集合在 GLB 里**不存在同名节点**，里面的部件（player / run / cover、photo*）都是**场景根平级节点**。所以按「部件名」查找，而非找 record / frameset 父级。加载时 `logSubtreeNames()` 会 `console.log` 打印这些子树的实测节点名（record 的 player/run/cover、frameset 的 photo 列表、watering/plant/light 子树），换模型后**先看控制台实测名**再决定是否改 `OBJECT_NAMES`。
> - **浇花壶两部件要合成一个整体**：壶身 `polySurface18_water_0` 与壶顶 `top` 是平级节点，代码新建临时 Group `wateringPivot`（加到 `room` 下）把两者 `attach`（保持世界变换），之后整体平移/倾倒才不脱节。复位基准 = pivot 的初始 position/quaternion。水滴粒子用 `THREE.Points`（挂在场景根 `fxRoot`，世界坐标），发射点/方向由 `WATER_EMIT_OFFSET_LOCAL` / `WATER_EMIT_DIRECTION_LOCAL`（pivot 局部空间）每帧按 `matrixWorld` 变换得到；落到「植物包围盒顶面世界高度」或超时即隐藏（挪到 y=-9999）。
> - **两交互解耦**：喷水结束后 `interactionEvents.emit('wateringDone')`，植物抖动通过 `interactionEvents.on('wateringDone', startPlantShake)` 订阅——两段代码互不引用。
> - **唱片机播放态与开盖态独立**：`recordState`（player/run）与 `coverState` 是两个独立开关，互不干扰。`run` 自转**只绕局部 Z 轴**（实测局部 Z → 世界竖直 = 唱盘法线），关闭时减速到「沿原转向的下一个 2π 整数倍」再归零 → 精确复位；音符 Sprite 播放时循环补充、停止时清空并 dispose。
> - **台灯先存引用再改材质**：克隆灯罩材质（避免污染 GLB 共享材质），保存原 `emissive` / `emissiveIntensity`，关闭时精确还原；暖黄 PointLight 初始强度 0，随开关渐变（不瞬间点亮）。
> - **相框「运到镜头前」+ 互斥**：8 张 photo 各自独立开关，点第二张时把第一张 `active=false` 实现「同时只允许一张观赏」。与 note 同思路：观赏位 = 相机位置 + 视线方向 × `PHOTO_VIEW_DISTANCE`，朝向每帧用 `computePhotoViewQuaternion` 重算（照片法线对准镜头 + 绕法线滚转让照片朝上 + 叠加后仰角 `PHOTO_VIEW_TILT`，再转到父级局部空间），位置/缩放/朝向同步缓动。与 note 的区别：**没有写字动画**，到观赏位后停在 `holding`，直到再次点击才 `returning` 回原位（transform 精确复位）。

> **新增交互 #15（sofa 相机运镜）要点**：
> - **电视开关重构为幂等函数（防状态打架）**：原 tv toggle 拆成 `tvPowerOn()` / `tvPowerOff()`——已在播/已停/视频不可用时直接 return（返回值 = 本次是否真的改变了状态），多次调用无副作用；原点击交互改为调它们，行为不变。sofa 运镜代码**不含任何播放/纹理/材质逻辑**，只在到位时调 `tvPowerOn()`；离开沙发视角**不调** `tvPowerOff`——电视状态独立，用户可自己点 screen.001 关。
> - **相机与 target 同时插值**：`updateSofa` 每帧 `camera.position.lerpVectors(出发, 落点, k)` + `controls.target.lerpVectors(旧target, screen.001, k)`，渲染循环里 `controls.update()` 按新 target lookAt，相机一路平滑看向电视；落点后拖拽自然以电视为中心。飞行期间 `controls.enabled=false` 防拖拽打架，到位即恢复。
> - **原视角精确复原**：`beginSofaView` 出发前保存 `camera.position` 与 `controls.target`；回程从**当前位置**出发（holding 期间用户可能拖拽过视角），终点为保存值；落定时按保存值原样写回（消除 lerp 末端的浮点误差）。
> - **运镜期间点击屏蔽**：`toggle()` 开头判断 sofa 处于 `movingToView`/`returning` 时，除 sofa 与 tv（screen.001）外的点击全部忽略（防止飞一半枕头飘起来这类混乱）；holding 阶段不屏蔽，用户可照常点其他物体（但点 sofa = 回原视角）。
> - **Esc 全局监听**：`window` 上监听 keydown（`event.key === 'Escape'`），holding 或去程途中按 Esc 都触发回程；回程途中按了忽略。
> - **main.js 需传入 controls**：`setupRoomInteractions({ camera, controls, canvas, room })`；未传时控制台 warn「未传入 controls：sofa 相机运镜不可用」、`sofaState=null` 自动禁用，其余 14 个交互不受影响。

### 通用机制

- **点击 vs 拖拽**：mousedown→mouseup 位移 < 5px（CLICK_DRAG_THRESHOLD）才算点击，避免转视角误触。
- **悬停光标**：命中可交互 Mesh 时 cursor=pointer。
- **射线分发**：`interactiveMeshes` 数组 + `meshToTarget` Map，Mesh → 交互目标，traverse 绑定整棵子树。**绑定顺序即优先级**（先到先得）：cat 先于 chair 绑定，所以点猫只出气泡；点椅子其余部位仍是 chair 转身。命中判定只看 `interactiveMeshes`，其他房间模型不会挡住点击。
- **动画驱动**：全部由渲染循环 `clock.getDelta()` 推进，正弦/缓动函数实现，**未用 gsap 等动画库**。一次性动作阶段边界数值连续，无跳变。`update(delta)` 里逐个调用各交互的 update 函数（新增交互：`updateWatering/updatePlant/updateRecord/updateCover/updateLight/updatePhoto/updateSofa`）。
- **交互注册三处联动（新增交互时别漏）**：① `OBJECT_NAMES` 加后备名 + `findObject` 查找；② `bindMeshes(状态, 节点)` 把 Mesh 映射到交互目标（顺序即优先级）；③ `toggle()` 里按 `target.type` 分发 + `update()` 里调用对应 update 函数。三处缺一，交互就会「静默不生效」。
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

- **昼夜系统已实现**（见 2.2）：光照随 timeOfDay（0–24）变化，围绕 NOON_BASELINE 做相对变化，黄昏中段 18:30 自动渐亮室内灯，面板有「时间」分组（时刻滑块 + 自动播放开关 + 播放速度）。想调整整体氛围只改 `src/daynight.js` 顶部常量数组（阶段划分 / 太阳关键帧 / 环境与背景关键帧 / 灯开关时刻）。
- **新增模型**：room.glb 已加入 cat / note / screen.001 / watering / plant / player / run / cover / light / photo* / sofa 等可交互物体（见交互清单 #7–#15，共 **15 个**交互）。换模型后首件事：刷新页面回归测试**全部 15 个**交互，并看控制台 `[交互] ... 子树节点名` 实测日志确认节点名没变。
- **待微调（用户自行按实际模型调常量）**：浇花的 `WATER_POUR_AXIS/SIGN`、`WATER_EMIT_OFFSET_LOCAL`、`WATER_EMIT_DIRECTION_LOCAL`、`WATERING_HOVER_OFFSET`；唱片机 `RECORD_COVER_AXIS/SIGN`、`RECORD_SPIN_SIGN`、`PLAYER_ROTATE_ANGLE`、`RECORD_PLAYER_ROTATE_AXIS`、`RECORD_COVER_ANGLE`；相框 `PHOTO_VIEW_DISTANCE` / `PHOTO_VIEW_SCALE` / `PHOTO_VIEW_TILT`；植物 `PLANT_SHAKE_FREQUENCY`；沙发运镜 `SOFA_VIEW_OFFSET`（落点偏高/偏低、离电视远近都改这个） / `SOFA_FLIGHT_DURATION`。
- **player 旋转支点已核查通过（无需回 Blender 改原点）**：解析 room.glb 实测——player 节点原点位于唱臂**根部**（几何在节点局部 X 上跨 −1.043~+0.087，原点恰在 +X 端；局部 Z 上几何跨 0.038~0.176，即原点略低于臂体，属正常铰链偏移）；局部 Z 轴映射到世界 **+Y（竖直）**，故 `rotation.z` 就是水平面内摆动，轴选择正确；旋转后针尖位于唱盘面上方约 4mm。**曾发现方向约定问题**：按「臂指向局部 +X」算时，实际臂身朝局部 **−X**（针尖在 −X 端），算出的角度差半圈、针尖甩到唱盘反侧（距中心 0.718m）。**现已改为固定小角度**：`PLAYER_ROTATE_ANGLE=-Math.PI/18`（10°），不再做几何落点计算，方向与幅度都在该常量里调（取负 = 反向）。

## 6. 已知问题 / 踩坑记录

- **节点名被 GLTFLoader 改写**：`PropertyBinding.sanitizeNodeName` 会删掉节点名里的 `.` `:` `/` `[` `]`，并把空白换成 `_`。所以 GLB 里的 `screen.001` 进场景后叫 **screen001**、`sofa body` 进场景后叫 **sofa_body**，用原名 `getObjectByName` 永远找不到（`OBJECT_NAMES.tv`、`OBJECT_NAMES.sofa` 均已同时列处理前后两个名字）。以后遇到带点/带空格的节点名都要留意。
- **Blender 的「集合」不会导出为 glTF 节点**：`record` / `frameset` 在 GLB 里没有同名节点，其部件都是**场景根平级节点**。所以新增交互**不能**去找集合父级，只能按部件名查找（`watering` / `plant` / `player` / `run` / `cover` / `light` / 含 `photo` 的 Mesh）。做法：先解析 GLB 或看加载时的 `logSubtreeNames()` 控制台实测日志，再写 `OBJECT_NAMES` 后备名单。
- **浇水壶的两个部件必须合成整体**：壶身与壶顶是平级节点，若只平移其中一个会「壶嘴飞走、壶身留下」。用临时 Group `wateringPivot` + `attach()`（保持世界变换）把两者挂到一起，整体动画。
- **一次性交互的状态机必须挡重入**：`watering` 的 `floating/pouring/spraying/restoring` 期间、`plant` 的 `shaking` 期间都 `return` 忽略点击，否则连点会让位置/旋转错乱、无法复位。
- **新增交互必须三处联动**（`OBJECT_NAMES` 查找 + `bindMeshes` 绑定 + `toggle`/`update` 分发），漏一处就静默不生效。本次实现时曾只写了状态机与 update 函数、忘了 `bindMeshes` 与 `toggle` 分发，导致点击无反应——已补齐。
- **便签正对镜头不能用 chair 的偏航写法**：chair 那套是绕世界 Y 轴偏航，而便签纸面法线可能接近竖直，绕 Y 轴永远转不到镜头。note 改为「把纸面法线对齐到镜头方向」的四元数 slerp（详见交互 #8 说明）。
- **观赏位不能只算一次**：纸面中心 ≠ note 节点原点，且朝向取决于节点最终位置，互相依赖；只算一次会让纸面中心停在 1.53m 而不是 1.2m。已改为迭代两次收敛（详见交互 #8 说明）。
- **note 字形被纵向拉伸（已知，未修）**：纸面 UV 是 0~1 的 0.311m×0.433m 竖长方形，画布是正方形，所以画布被纵向拉伸 1.39 倍；而字格又按「纸面全高」来画（`rect.h` ≈ 全画布高、`cellW` ≈ 全宽/5），导致每个字母在纸上约 1:7 的细高比例，`hello` 的 e/o 看起来像细长竖椭圆。`NOTE_GLYPH_WIDTH_FIX` 只压缩了字形宽度，方向反了、治不了「太高」。若要修：让字格高度 = 字格宽度 × (纸宽/纸高)（即画布内 0.311/0.433≈0.72 倍），并把文字块垂直居中。**用户明确要求「写字逻辑不变」，故本次未改。**
- **节点局部轴方向 ≠ 几何延伸方向（唱臂转反半圈的根因）**：用「局部 +X 当作物体朝向」来算旋转角之前，必须先用几何包围盒确认物体实际朝哪一侧伸出。本模型 `player` 的臂身在节点局部 X 上跨 −1.043~+0.087，即臂身朝局部 **−X** 伸出、针尖在 −X 端，而代码按局部 +X 算 → 角度差半圈、针尖甩到唱盘反侧（距中心 0.718m）。修法（现方案）：放弃几何落点计算，改为固定小角度常量 `PLAYER_ROTATE_ANGLE`（±10°），方向不对只需改符号。诊断手法：解析 GLB 读 POSITION 顶点，把顶点变换到节点局部空间求包围盒，看原点落在包围盒的哪一端。
- 扇叶转轴：早期误用 `rotation.x` 并按 `rotation[axis] +=` 无基准累加，既转轴错又无法复位。已改为**只绕局部 Z 轴**、`rotation.z = initialRotationZ + angle`（Blender 确认 blades 只能绕自身局部 Z 转，x/y 绝不能动）
- **暖色关键帧插值会停在「浑浊中段」（黄昏发脏的根因）**：three.js `Color.lerp` 在线性空间插值，17:00→18:00 这类长插值段会长时间停留在 0xffa567 这类低饱和浑浊橙（17:48 观感发脏）。调法：**只改色序常量数组、不改插值逻辑**——缩短相邻颜色 RGB 距离、加密关键帧让色值始终落高亮度/高饱和安全区。最终采用「太阳/天空分离」设计：太阳色序全程暖色且每帧 G>B（端点 G 差距为正，插值数学上不可能出粉紫），粉紫氛围只放背景色序（见 2.2）；18:45 后用强度加速衰减代替色相变化制造退场感。新增关键帧的强度/仰角取原线性曲线的共线值，可保证光质曲线完全不变
- 屏幕图片颠倒：glTF 约定 flipY=false 与 TextureLoader 默认 true 冲突，已修（flipY=true）
- 椅子转反：模型正面朝向与局部 +Z 差 180°，用 CHAIR_FACING_OFFSET=π 修正
- ring 与钟体平级而非父子：代码已兼容（separate 标记），若以后导出规范层级则自动切换逻辑
- lil-gui 参数只存在内存：用户调好后已写死进 NOON_BASELINE，改灯光默认值须改这里而非面板
- 浏览器缓存旧 GLB：覆盖后必须 Ctrl+Shift+R 强刷
