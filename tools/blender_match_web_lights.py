# ============================================================
# 让 Blender 的观感对齐网页（Aurevon room）
# 用法：Blender 顶部菜单 → Scripting（脚本）工作区 → 打开本文件 → 点「运行脚本」
# 作用：1) 建立与网页一致的 World 环境色 2) 添加太阳光+补光 3) 设置色彩管理
# 只添加灯光与设置，不改动你的模型和材质！
# ============================================================

import bpy
import math
from mathutils import Vector

# ---------- 参数（与网页 src/main.js 的 NOON_BASELINE 对应）----------
BG_COLOR_SRGB = (0.941, 0.922, 0.894, 1.0)   # 0xf0ebe4 → 浅暖灰，网页背景色
SUN_ENERGY = 2.0                              # 网页 sunIntensity = 2
SUN_ANGLE_DEG = 3.0                           # 阴影柔和度（约等于三项 shadowRadius=3）
FILL_ENERGY = 0.3                             # 网页 fillIntensity = 0.3
EXPOSURE_STOPS = 0.41                         # 网页 toneMappingExposure=1.33 → log2(1.33)≈0.41 档

# 网页用的是 three.js Y-up 右手系，Blender 是 Z-up
# 转换公式：(x, y, z)_three  →  (x, -z, y)_blender
SUN_POS_THREE  = (2.1, 7.4, 4.0)              # 网页太阳光位置
FILL_POS_THREE = (-5.0, 4.0, -4.0)            # 网页补光位置

def to_blender(p):
    return Vector((p[0], -p[2], p[1]))

# ---------- 1. World 环境色 ----------
scene = bpy.context.scene
if scene.world is None:
    scene.world = bpy.data.worlds.new("WebMatchWorld")
world = scene.world
world.use_nodes = True

nt = world.node_tree
bg_node = nt.nodes.get("Background")
if bg_node is None:
    bg_node = nt.nodes.new("ShaderNodeBackground")
    out = nt.nodes.get("World Output") or nt.nodes.new("ShaderNodeOutputWorld")
    nt.links.new(bg_node.outputs[0], out.inputs[0])

bg_node.inputs[0].default_value = BG_COLOR_SRGB   # 背景/环境颜色
bg_node.inputs[1].default_value = 1.0             # 环境强度

# ---------- 2. 灯光（先删掉之前脚本加的，避免重复叠加）----------
for name in ("WebSun", "WebFill"):
    old = bpy.data.objects.get(name)
    if old:
        bpy.data.objects.remove(old, do_unlink=True)

def add_light(name, pos_three, energy, angle_deg):
    data = bpy.data.lights.new(name, type='SUN')
    data.energy = energy
    data.angle = math.radians(angle_deg)
    obj = bpy.data.objects.new(name, data)
    bpy.context.collection.objects.link(obj)
    # 灯光位置：以模型包围盒中心为照射目标更稳妥，这里直接用转换后的坐标
    obj.location = to_blender(pos_three)
    # 让灯朝向场景中心（原点附近）
    direction = -obj.location
    if direction.length > 0:
        obj.rotation_euler = direction.to_track_quat('-Z', 'Y').to_euler()
    return obj

add_light("WebSun", SUN_POS_THREE, SUN_ENERGY, SUN_ANGLE_DEG)
add_light("WebFill", FILL_POS_THREE, FILL_ENERGY, 30.0)

# 柔和的环境补光（模拟网页 HemisphereLight 的漫反射底光）
AMBIENT_NAME = "WebAmbient"
old = bpy.data.objects.get(AMBIENT_NAME)
if old:
    bpy.data.objects.remove(old, do_unlink=True)

amb_data = bpy.data.lights.new(AMBIENT_NAME, type='AREA')
amb_data.energy = 60.0          # 面积光，需要较大能量值才有可见效果
amb_data.size = 4.0
amb = bpy.data.objects.new(AMBIENT_NAME, amb_data)
bpy.context.collection.objects.link(amb)
amb.location = (0.0, 0.0, 4.0)   # 房间正上方往下照

# ---------- 3. 色彩管理（关键：决定亮度/对比是否接近网页）----------
vs = scene.view_settings
applied = None
# "Khronos PBR Neutral" 是 Blender 4.2+ 内置的、专为匹配 glTF 查看器设计的视图变换
for candidate in ("Khronos PBR Neutral", "Standard", "Filmic", "AgX"):
    try:
        vs.view_transform = candidate
        applied = candidate
        break
    except (TypeError, ValueError):
        continue

try:
    vs.exposure = EXPOSURE_STOPS
    vs.look = 'None'
except (TypeError, ValueError):
    pass

print("=" * 56)
print("✅ 已补齐网页同款灯光与色彩设置")
print(f"   World 背景色: {BG_COLOR_SRGB[:3]}  强度 1.0")
print(f"   太阳光 WebSun  能量 {SUN_ENERGY}  角度 {SUN_ANGLE_DEG}°")
print(f"   补光   WebFill 能量 {FILL_ENERGY}")
print(f"   环境   WebAmbient 面积光 位置 (0,0,4)")
print(f"   视图变换: {applied}")
print(f"   曝光: {EXPOSURE_STOPS} 档")
print("=" * 56)
print("提示：把视口着色方式切到「Rendered（渲染）」才能看到完整效果。")
print("若仍与网页有差异，微调 WebSun 的「能量」即可（网页是方向光，物理单位不完全等价）。")
