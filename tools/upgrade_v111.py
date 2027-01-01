import json, pathlib
from PIL import Image, ImageEnhance

ROOT = pathlib.Path(__file__).resolve().parent.parent
ASSETS = ROOT / 'app' / 'src' / 'main' / 'assets'
CAT_PATH = ASSETS / 'catalog.json'
ATLAS_PATH = ASSETS / 'atlas_items.png'
MOD_GT = ROOT / 'build' / 'modernity' / 'assets' / 'gregtech'

def read_png(rel_path, size=16):
    im = Image.open(MOD_GT / rel_path).convert('RGBA')
    if im.width != im.height:
        im = im.crop((0, 0, im.width, im.width))
    if im.width != size:
        im = im.resize((size, size), Image.NEAREST)
    return im

def exists(rel_path):
    return (MOD_GT / rel_path).exists()

def hex_to_rgb(h):
    h = (h or '#94a3b8').lstrip('#')
    if len(h) == 3:
        h = ''.join(c + c for c in h)
    return (int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16))

def tint_img(im, hex_col, brighten=1.06):
    r0, g0, b0 = hex_to_rgb(hex_col)
    px = im.load()
    out = Image.new('RGBA', im.size)
    opx = out.load()
    for y in range(im.height):
        for x in range(im.width):
            r, g, b, a = px[x, y]
            if a == 0:
                continue
            opx[x, y] = (
                min(255, int(r * r0 / 255.0 * brighten)),
                min(255, int(g * g0 / 255.0 * brighten)),
                min(255, int(b * b0 / 255.0 * brighten)),
                a,
            )
    return out

def render_block(rel_path, tint=None, brighten=1.0):
    im = read_png(rel_path)
    if tint:
        im = tint_img(im, tint, brighten)
    elif brighten != 1.0:
        im = ImageEnhance.Brightness(im).enhance(brighten)
    canvas = Image.new('RGBA', (32, 32), (0, 0, 0, 0))
    frame = Image.new('RGBA', (30, 30), (20, 22, 26, 255))
    canvas.alpha_composite(frame, (1, 1))
    canvas.alpha_composite(im.resize((28, 28), Image.NEAREST), (2, 2))
    return canvas

def render_hull(tier_code):
    side_p = f'textures/blocks/iconsets/MACHINE_{tier_code}_SIDE.png'
    top_p = f'textures/blocks/iconsets/MACHINE_{tier_code}_TOP.png'
    side = read_png(side_p)
    top = read_png(top_p) if exists(top_p) else side
    canvas = Image.new('RGBA', (32, 32), (0, 0, 0, 0))
    frame = Image.new('RGBA', (30, 30), (20, 22, 26, 255))
    canvas.alpha_composite(frame, (1, 1))
    canvas.alpha_composite(side.resize((28, 28), Image.NEAREST), (2, 2))
    canvas.alpha_composite(ImageEnhance.Brightness(top.resize((28, 4), Image.NEAREST)).enhance(1.08), (2, 2))
    return canvas

def render_hatch(base_rel, ov_rel):
    base = read_png(base_rel)
    if exists(ov_rel):
        base.alpha_composite(read_png(ov_rel))
    canvas = Image.new('RGBA', (32, 32), (0, 0, 0, 0))
    frame = Image.new('RGBA', (30, 30), (20, 22, 26, 255))
    canvas.alpha_composite(frame, (1, 1))
    canvas.alpha_composite(base.resize((28, 28), Image.NEAREST), (2, 2))
    return canvas

def render_metaitem(num):
    return read_png(f'textures/items/gt.metaitem.01/{num}.png').resize((32, 32), Image.NEAREST)

# --- Load catalog ---
cat = json.loads(CAT_PATH.read_text(encoding='utf-8'))
items = cat['items']
if len(items) > 385:
    items = items[:385]
    cat['items'] = items
item_by_id = {x['id']: x for x in items}

# --- New items (append-only, starting idx 385) ---
NEW_ITEMS = [
    # 9 new GTNH heating coils (with existing 5 => 14 full GTNH coil tiers!)
    ('coil_tpv', 'TPV 线圈方块', 4, '#d97706', 'part', lambda: render_block('textures/blocks/iconsets/MACHINE_COIL_TUNGSTENSTEEL.png', '#f59e0b', 1.05)),
    ('coil_hssg', 'HSS-G 线圈方块', 5, '#84cc16', 'part', lambda: render_block('textures/blocks/iconsets/MACHINE_COIL_HSSG.png')),
    ('coil_hsss', 'HSS-S 线圈方块', 6, '#dc2626', 'part', lambda: render_block('textures/blocks/iconsets/MACHINE_COIL_HSSS.png')),
    ('coil_naquadah', '硅岩线圈方块', 7, '#22c55e', 'part', lambda: render_block('textures/blocks/iconsets/MACHINE_COIL_NAQUADAH.png')),
    ('coil_naqalloy', '硅岩合金线圈方块', 8, '#10b981', 'part', lambda: render_block('textures/blocks/iconsets/MACHINE_COIL_NAQUADAHALLOY.png')),
    ('coil_trinium', '凯金线圈方块', 9, '#a78bfa', 'part', lambda: render_block('textures/blocks/iconsets/MACHINE_COIL_TRINIUM.png')),
    ('coil_electrumflux', '通量琥珀金线圈方块', 10, '#fde047', 'part', lambda: render_block('textures/blocks/iconsets/MACHINE_COIL_ELECTRUMFLUX.png')),
    ('coil_awakened', '觉醒龙线圈方块', 11, '#fb923c', 'part', lambda: render_block('textures/blocks/iconsets/MACHINE_COIL_AWAKENEDDRACONIUM.png')),
    ('coil_infinity', '无尽线圈方块', 12, '#f472b6', 'part', lambda: render_block('textures/blocks/iconsets/MACHINE_COIL_INFINITY.png')),
    ('coil_hypogen', '海波金线圈方块', 12, '#ea580c', 'part', lambda: render_block('textures/blocks/iconsets/MACHINE_COIL_HYPOGEN.png')),

    # ZPM-UEV Machine Hulls + LuV Hull (5)
    ('hull_luv', 'LuV 机器外壳', 6, '#e879f9', 'part', lambda: render_hull('LuV')),
    ('hull_zpm', 'ZPM 机器外壳', 7, '#22d3ee', 'part', lambda: render_hull('ZPM')),
    ('hull_uv', 'UV 机器外壳', 8, '#10b981', 'part', lambda: render_hull('UV')),
    ('hull_uhv', 'UHV 机器外壳', 9, '#ef4444', 'part', lambda: render_hull('UHV')),
    ('hull_uev', 'UEV 机器外壳', 10, '#a855f7', 'part', lambda: render_hull('UEV')),

    # Motors ZPM..UHV (3)
    ('motor_zpm', 'ZPM 电动马达', 7, '#22d3ee', 'part', lambda: render_metaitem(607)),
    ('motor_uv', 'UV 电动马达', 8, '#10b981', 'part', lambda: render_metaitem(608)),
    ('motor_uhv', 'UHV 电动马达', 9, '#ef4444', 'part', lambda: render_metaitem(609)),

    # Pumps LuV..UEV (5)
    ('pump_luv', 'LuV 电动泵', 6, '#e879f9', 'part', lambda: render_metaitem(615)),
    ('pump_zpm', 'ZPM 电动泵', 7, '#22d3ee', 'part', lambda: render_metaitem(616)),
    ('pump_uv', 'UV 电动泵', 8, '#10b981', 'part', lambda: render_metaitem(617)),
    ('pump_uhv', 'UHV 电动泵', 9, '#ef4444', 'part', lambda: render_metaitem(618)),
    ('pump_uev', 'UEV 电动泵', 10, '#a855f7', 'part', lambda: render_metaitem(619)),

    # Pistons LuV..UEV (5)
    ('piston_luv', 'LuV 电动活塞', 6, '#e879f9', 'part', lambda: render_metaitem(645)),
    ('piston_zpm', 'ZPM 电动活塞', 7, '#22d3ee', 'part', lambda: render_metaitem(646)),
    ('piston_uv', 'UV 电动活塞', 8, '#10b981', 'part', lambda: render_metaitem(647)),
    ('piston_uhv', 'UHV 电动活塞', 9, '#ef4444', 'part', lambda: render_metaitem(648)),
    ('piston_uev', 'UEV 电动活塞', 10, '#a855f7', 'part', lambda: render_metaitem(649)),

    # Conveyors LuV..UEV (5)
    ('conveyor_luv', 'LuV 传送带', 6, '#e879f9', 'part', lambda: render_metaitem(635)),
    ('conveyor_zpm', 'ZPM 传送带', 7, '#22d3ee', 'part', lambda: render_metaitem(636)),
    ('conveyor_uv', 'UV 传送带', 8, '#10b981', 'part', lambda: render_metaitem(637)),
    ('conveyor_uhv', 'UHV 传送带', 9, '#ef4444', 'part', lambda: render_metaitem(638)),
    ('conveyor_uev', 'UEV 传送带', 10, '#a855f7', 'part', lambda: render_metaitem(639)),

    # Robot Arms LuV..UEV (5)
    ('robot_arm_luv', 'LuV 机械臂', 6, '#e879f9', 'part', lambda: render_metaitem(655)),
    ('robot_arm_zpm', 'ZPM 机械臂', 7, '#22d3ee', 'part', lambda: render_metaitem(656)),
    ('robot_arm_uv', 'UV 机械臂', 8, '#10b981', 'part', lambda: render_metaitem(657)),
    ('robot_arm_uhv', 'UHV 机械臂', 9, '#ef4444', 'part', lambda: render_metaitem(658)),
    ('robot_arm_uev', 'UEV 机械臂', 10, '#a855f7', 'part', lambda: render_metaitem(659)),

    # Field Generators IV..UEV (6)
    ('field_gen_iv', 'IV 力场发生器', 5, '#e2e8f0', 'part', lambda: render_metaitem(674)),
    ('field_gen_luv', 'LuV 力场发生器', 6, '#e879f9', 'part', lambda: render_metaitem(675)),
    ('field_gen_zpm', 'ZPM 力场发生器', 7, '#22d3ee', 'part', lambda: render_metaitem(676)),
    ('field_gen_uv', 'UV 力场发生器', 8, '#10b981', 'part', lambda: render_metaitem(677)),
    ('field_gen_uhv', 'UHV 力场发生器', 9, '#ef4444', 'part', lambda: render_metaitem(678)),
    ('field_gen_uev', 'UEV 力场发生器', 10, '#a855f7', 'part', lambda: render_metaitem(679)),

    # Emitters IV..UEV (6)
    ('emitter_iv', 'IV 发射器', 5, '#e2e8f0', 'part', lambda: render_metaitem(684)),
    ('emitter_luv', 'LuV 发射器', 6, '#e879f9', 'part', lambda: render_metaitem(685)),
    ('emitter_zpm', 'ZPM 发射器', 7, '#22d3ee', 'part', lambda: render_metaitem(686)),
    ('emitter_uv', 'UV 发射器', 8, '#10b981', 'part', lambda: render_metaitem(687)),
    ('emitter_uhv', 'UHV 发射器', 9, '#ef4444', 'part', lambda: render_metaitem(688)),
    ('emitter_uev', 'UEV 发射器', 10, '#a855f7', 'part', lambda: render_metaitem(689)),

    # Sensors IV..UEV (6)
    ('sensor_iv', 'IV 传感器', 5, '#e2e8f0', 'part', lambda: render_metaitem(694)),
    ('sensor_luv', 'LuV 传感器', 6, '#e879f9', 'part', lambda: render_metaitem(695)),
    ('sensor_zpm', 'ZPM 传感器', 7, '#22d3ee', 'part', lambda: render_metaitem(696)),
    ('sensor_uv', 'UV 传感器', 8, '#10b981', 'part', lambda: render_metaitem(697)),
    ('sensor_uhv', 'UHV 传感器', 9, '#ef4444', 'part', lambda: render_metaitem(698)),
    ('sensor_uev', 'UEV 传感器', 10, '#a855f7', 'part', lambda: render_metaitem(699)),

    # Authentic GTNH Multiblock Casings & Hatches (24)
    ('casing_heatproof', '耐热机械方块', 2, '#94a3b8', 'part', lambda: render_block('textures/blocks/iconsets/MACHINE_HEATPROOFCASING.png')),
    ('casing_solid_steel', '实心钢机械方块', 2, '#7f8c9b', 'part', lambda: render_block('textures/blocks/iconsets/MACHINE_CASING_SOLID_STEEL.png')),
    ('casing_frostproof', '防冻机械方块', 3, '#7dd3fc', 'part', lambda: render_block('textures/blocks/iconsets/MACHINE_CASING_FROST_PROOF.png')),
    ('casing_clean_stainless', '洁净不锈钢机械方块', 4, '#cbd5e1', 'part', lambda: render_block('textures/blocks/iconsets/MACHINE_CASING_CLEAN_STAINLESSSTEEL.png')),
    ('casing_stable_titanium', '稳定钛机械方块', 5, '#c4a7e7', 'part', lambda: render_block('textures/blocks/iconsets/MACHINE_CASING_STABLE_TITANIUM.png')),
    ('casing_chem_inert', '化学惰性机械方块', 4, '#e2e8f0', 'part', lambda: render_block('textures/blocks/iconsets/MACHINE_CASING_CHEMICALLY_INERT.png')),
    ('casing_robust_tungstensteel', '坚固钨钢机械方块', 6, '#4c5c78', 'part', lambda: render_block('textures/blocks/iconsets/MACHINE_CASING_ROBUST_TUNGSTENSTEEL.png')),
    ('casing_radiationproof', '防辐射机械方块', 7, '#64748b', 'part', lambda: render_block('textures/blocks/iconsets/MACHINE_CASING_RADIATIONPROOF.png')),
    ('casing_fusion', '聚变反应堆机械方块', 7, '#e879f9', 'part', lambda: render_block('textures/blocks/iconsets/MACHINE_CASING_FUSION.png')),
    ('casing_fusion_coil', '聚变线圈方块', 7, '#a855f7', 'part', lambda: render_block('textures/blocks/iconsets/MACHINE_CASING_FUSION_COIL.png')),
    ('casing_fusion_glass', '聚变玻璃方块', 6, '#67e8f9', 'part', lambda: render_block('textures/blocks/iconsets/MACHINE_CASING_FUSION_GLASS.png')),
    ('casing_turbine_ss', '不锈钢涡轮机械方块', 5, '#cbd5e1', 'part', lambda: render_block('textures/blocks/iconsets/MACHINE_CASING_TURBINE_STAINLESSSTEEL.png')),
    ('casing_turbine_ts', '钨钢涡轮机械方块', 7, '#4c5c78', 'part', lambda: render_block('textures/blocks/iconsets/MACHINE_CASING_TURBINE_TUNGSTENSTEEL.png')),
    ('casing_grate', '格栅机械方块', 4, '#94a3b8', 'part', lambda: render_block('textures/blocks/iconsets/MACHINE_CASING_GRATE.png')),
    ('casing_pipe_steel', '钢管道机械方块', 3, '#7f8c9b', 'part', lambda: render_block('textures/blocks/iconsets/MACHINE_CASING_PIPE_STEEL.png')),
    ('casing_pipe_titanium', '钛管道机械方块', 5, '#c4a7e7', 'part', lambda: render_block('textures/blocks/iconsets/MACHINE_CASING_PIPE_TITANIUM.png')),
    ('casing_pipe_ts', '钨钢管道机械方块', 6, '#4c5c78', 'part', lambda: render_block('textures/blocks/iconsets/MACHINE_CASING_PIPE_TUNGSTENSTEEL.png')),
    ('casing_gearbox_steel', '钢齿轮箱机械方块', 3, '#7f8c9b', 'part', lambda: render_block('textures/blocks/iconsets/MACHINE_CASING_GEARBOX_STEEL.png')),
    ('casing_gearbox_ts', '钨钢齿轮箱机械方块', 6, '#4c5c78', 'part', lambda: render_block('textures/blocks/iconsets/MACHINE_CASING_GEARBOX_TUNGSTENSTEEL.png')),
    ('casing_neutronium', '中子素稳定机械方块', 10, '#f8fafc', 'part', lambda: render_block('textures/blocks/iconsets/NEUTRONIUM_STABLE_CASING.png')),
    ('hatch_maintenance', '维护仓', 2, '#eab308', 'part', lambda: render_hatch('textures/blocks/iconsets/MACHINE_LV_SIDE.png', 'textures/blocks/iconsets/OVERLAY_AUTOMAINTENANCE.png')),
    ('hatch_energy', '能源仓', 2, '#facc15', 'part', lambda: render_hatch('textures/blocks/iconsets/MACHINE_LV_SIDE.png', 'textures/blocks/iconsets/OVERLAY_ENERGY_IN.png')),
    ('hatch_muffler', '消声仓', 2, '#94a3b8', 'part', lambda: render_hatch('textures/blocks/iconsets/MACHINE_LV_SIDE.png', 'textures/blocks/iconsets/OVERLAY_MUFFLER.png')),
    ('hatch_bus', '输入/输出总线仓', 2, '#60a5fa', 'part', lambda: render_hatch('textures/blocks/iconsets/MACHINE_LV_SIDE.png', 'textures/blocks/iconsets/OVERLAY_ME_CRAFTING_INPUT_BUS.png')),
]

# Total: 385 + 80 = 465 <= 512 (fits cleanly inside 512x1024 atlas!)
atlas = Image.open(ATLAS_PATH).convert('RGBA')
assert atlas.width == 512 and atlas.height >= 1024, f'Unexpected atlas size: {atlas.size}'
next_idx = len(items)
assert next_idx + len(NEW_ITEMS) <= (atlas.width // 32) * (atlas.height // 32)

for iid, nm, tier, col, cat_tag, fn in NEW_ITEMS:
    obj = {
        'id': iid,
        'name': nm,
        'formula': '',
        'unit': '个',
        'tier': tier,
        'color': col,
        'shape': 'component',
        'cat': cat_tag,
        'idx': next_idx,
        'procedural': False,
    }
    items.append(obj)
    item_by_id[iid] = obj
    x = (next_idx % 16) * 32
    y = (next_idx // 16) * 32
    atlas.paste(Image.new('RGBA', (32, 32), (0, 0, 0, 0)), (x, y))
    atlas.paste(fn(), (x, y))
    next_idx += 1

atlas.save(ATLAS_PATH, optimize=True)
print(f'Updated atlas_items.png ({atlas.width}x{atlas.height}), slots: {len(items)}/512, procedural: {sum(1 for x in items if x.get("procedural"))}')

# --- Full 14-tier GTNH Heating Coils! ---
cat['coils'] = [
    {'tier': 0,  'name': '铜镍线圈 (1800K)',     'bonusSpeed': 1.00, 'cost': {}},
    {'tier': 1,  'name': '铁铬铝线圈 (2700K)',   'bonusSpeed': 1.15, 'cost': {'coil_kanthal': 16,      'circ_mv': 4}},
    {'tier': 2,  'name': '镍铬线圈 (3600K)',     'bonusSpeed': 1.30, 'cost': {'coil_nichrome': 16,     'circ_hv': 4}},
    {'tier': 3,  'name': 'TPV 线圈 (4500K)',     'bonusSpeed': 1.45, 'cost': {'coil_tpv': 16,          'circ_ev': 4}},
    {'tier': 4,  'name': 'HSS-G 线圈 (5400K)',   'bonusSpeed': 1.65, 'cost': {'coil_hssg': 16,         'circ_iv': 4}},
    {'tier': 5,  'name': 'HSS-S 线圈 (6300K)',   'bonusSpeed': 1.85, 'cost': {'coil_hsss': 16,         'circ_iv': 6}},
    {'tier': 6,  'name': '硅岩线圈 (7200K)',     'bonusSpeed': 2.10, 'cost': {'coil_naquadah': 16,     'circ_luv': 4}},
    {'tier': 7,  'name': '硅岩合金线圈 (9000K)', 'bonusSpeed': 2.35, 'cost': {'coil_naqalloy': 16,     'circ_zpm': 4}},
    {'tier': 8,  'name': '凯金线圈 (9901K)',     'bonusSpeed': 2.60, 'cost': {'coil_trinium': 16,      'circ_zpm': 6}},
    {'tier': 9,  'name': '通量琥珀金线圈 (10800K)', 'bonusSpeed': 2.90, 'cost': {'coil_electrumflux': 16, 'circ_uv': 4}},
    {'tier': 10, 'name': '觉醒龙线圈 (11700K)',  'bonusSpeed': 3.20, 'cost': {'coil_awakened': 16,     'circ_uhv': 4}},
    {'tier': 11, 'name': '无尽线圈 (12600K)',    'bonusSpeed': 3.60, 'cost': {'coil_infinity': 16,     'circ_uev': 4}},
    {'tier': 12, 'name': '海波金线圈 (13500K)',  'bonusSpeed': 4.00, 'cost': {'coil_hypogen': 16,      'circ_uiv': 4}},
    {'tier': 13, 'name': '永恒线圈 (14400K)',    'bonusSpeed': 4.50, 'cost': {'coil_eternal': 16,      'circ_umv': 6}},
]

# --- Recipes (idempotent p21_) ---
recipes = [r for r in cat['recipes'] if not r['id'].startswith('p21_')]
cat['recipes'] = recipes

def add_rec(rid, name, machs, tier, eu, dur, inp, out, circuit=None, smap='gt.recipe.assembler'):
    r = {
        'id': rid,
        'name': name,
        'machines': machs,
        'tier': tier,
        'eu': eu,
        'dur': dur,
        'steam': 0,
        'in': inp,
        'out': out,
        'sourceMap': smap,
    }
    if circuit is not None:
        r['circuit'] = circuit
    recipes.append(r)

ASM = ['assembler', 'gt292_21054', 'gt292_21088']
ASSL = ['assline', 'gtnl_grand_assline', 'assembler', 'gt292_21054']

# 1. Recipes for 10 new coil blocks (8x material wire/ingot + foil/plate/frame -> 1 coil; keep deadlock-free!)
add_rec('p21_coil_tpv', 'TPV 线圈装配', ASM, 4, 240, 8.0, {'chrome': 8, 'titanium_plate': 4, 'stainless_steel_frame': 2, 'copper_foil': 8}, {'coil_tpv': 1})
add_rec('p21_coil_hssg', 'HSS-G 线圈装配', ASM, 5, 640, 10.0, {'tungsten': 8, 'chrome': 4, 'titanium_double_plate': 4, 'titanium_frame': 2}, {'coil_hssg': 1})
add_rec('p21_coil_hsss', 'HSS-S 线圈装配', ASM, 6, 1536, 12.0, {'iridium': 8, 'osmium': 4, 'coil_rtm': 1, 'tungstensteel_frame': 2}, {'coil_hsss': 1})
add_rec('p21_coil_naquadah', '硅岩线圈装配', ASSL, 7, 4096, 14.0, {'naquadah': 8, 'osmiridium': 4, 'tungstensteel_double_plate': 4, 'tungstensteel_frame': 2}, {'coil_naquadah': 1})
add_rec('p21_coil_naqalloy', '硅岩合金线圈装配', ASSL, 8, 12288, 16.0, {'enriched_naquadah': 8, 'ruridit': 4, 'tungstensteel_dense': 2, 'casing_robust_tungstensteel': 1}, {'coil_naqalloy': 1})
add_rec('p21_coil_trinium', '凯金线圈装配', ASSL, 9, 32768, 18.0, {'trinium': 8, 'naquadria': 4, 'duranium': 4, 'tungstensteel_frame': 4}, {'coil_trinium': 1})
add_rec('p21_coil_electrumflux', '通量琥珀金线圈装配', ASSL, 10, 98304, 20.0, {'tritanium': 8, 'americium': 4, 'gold_double_plate': 4, 'duranium': 4}, {'coil_electrumflux': 1})
add_rec('p21_coil_awakened', '觉醒龙线圈装配', ASSL, 11, 262144, 22.0, {'bedrockium': 8, 'black_plutonium': 4, 'neutronium': 4, 'nanite_gold': 2}, {'coil_awakened': 1})
add_rec('p21_coil_infinity', '无尽线圈装配', ASSL, 12, 786432, 24.0, {'infinity': 8, 'neutronium': 8, 'transcendent_metal': 4, 'nanite_gold': 4}, {'coil_infinity': 1})
add_rec('p21_coil_hypogen', '海波金线圈装配', ASSL, 12, 1048576, 26.0, {'hypogen': 8, 'infinity': 4, 'shirabon': 4, 'nanite_univ': 2}, {'coil_hypogen': 1})

# 2. Recipes for LuV..UEV hulls & components (all reachable along the real GTNH ladder!)
add_rec('p21_hull_luv', 'LuV 机器外壳装配', ASM, 6, 1536, 8.0, {'rhodium_plated_palladium': 8, 'tungstensteel_rod': 4, 'ptfe': 2, 'tungstensteel_frame': 1}, {'hull_luv': 1})
add_rec('p21_hull_zpm', 'ZPM 机器外壳装配', ASM, 7, 4096, 9.0, {'osmiridium': 8, 'ruridit': 4, 'pbi': 2, 'tungstensteel_frame': 2}, {'hull_zpm': 1})
add_rec('p21_hull_uv', 'UV 机器外壳装配', ASM, 8, 16384, 10.0, {'tritanium': 8, 'duranium': 4, 'pbi': 4, 'tungstensteel_frame': 2}, {'hull_uv': 1})
add_rec('p21_hull_uhv', 'UHV 机器外壳装配', ASSL, 9, 65536, 12.0, {'neutronium': 8, 'americium': 4, 'pbi': 4, 'casing_robust_tungstensteel': 1}, {'hull_uhv': 1})
add_rec('p21_hull_uev', 'UEV 机器外壳装配', ASSL, 10, 262144, 14.0, {'bedrockium': 8, 'neutronium': 4, 'radox': 4, 'casing_neutronium': 1}, {'hull_uev': 1})

add_rec('p21_motor_zpm', 'ZPM 电动马达装配', ASSL, 7, 4096, 9.0, {'osmiridium': 4, 'ruridit': 2, 'sm_magnet': 2, 'tungstensteel_gear': 2}, {'motor_zpm': 1})
add_rec('p21_motor_uv', 'UV 电动马达装配', ASSL, 8, 16384, 10.0, {'tritanium': 4, 'duranium': 2, 'sm_magnet': 4, 'titanium_gear': 4}, {'motor_uv': 1})
add_rec('p21_motor_uhv', 'UHV 电动马达装配', ASSL, 9, 65536, 12.0, {'neutronium': 4, 'americium': 2, 'sm_magnet': 6, 'tungstensteel_dense': 2}, {'motor_uhv': 1})

add_rec('p21_pump_luv', 'LuV 电动泵装配', ASM, 6, 1536, 8.0, {'motor_luv': 1, 'tungstensteel_rotor': 2, 'tungstensteel_pipe': 2, 'ptfe': 2, 'rubber_ring': 4}, {'pump_luv': 1})
add_rec('p21_pump_zpm', 'ZPM 电动泵装配', ASSL, 7, 4096, 9.0, {'motor_zpm': 1, 'osmiridium': 2, 'tungstensteel_pipe': 4, 'pbi': 2}, {'pump_zpm': 1})
add_rec('p21_pump_uv', 'UV 电动泵装配', ASSL, 8, 16384, 10.0, {'motor_uv': 1, 'tritanium': 2, 'tungstensteel_pipe': 4, 'pbi': 4}, {'pump_uv': 1})
add_rec('p21_pump_uhv', 'UHV 电动泵装配', ASSL, 9, 65536, 12.0, {'motor_uhv': 1, 'neutronium': 2, 'pbi': 4, 'casing_pipe_ts': 1}, {'pump_uhv': 1})
add_rec('p21_pump_uev', 'UEV 电动泵装配', ASSL, 10, 262144, 14.0, {'motor_uhv': 2, 'bedrockium': 4, 'radox': 4, 'casing_pipe_ts': 2}, {'pump_uev': 1})

add_rec('p21_piston_luv', 'LuV 电动活塞装配', ASM, 6, 1536, 8.0, {'motor_luv': 1, 'rhodium_plated_palladium': 4, 'tungstensteel_rod': 4, 'tungstensteel_gear': 2}, {'piston_luv': 1})
add_rec('p21_piston_zpm', 'ZPM 电动活塞装配', ASSL, 7, 4096, 9.0, {'motor_zpm': 1, 'osmiridium': 4, 'ruridit': 2, 'tungstensteel_gear': 2}, {'piston_zpm': 1})
add_rec('p21_piston_uv', 'UV 电动活塞装配', ASSL, 8, 16384, 10.0, {'motor_uv': 1, 'tritanium': 4, 'duranium': 2, 'tungstensteel_dense': 2}, {'piston_uv': 1})
add_rec('p21_piston_uhv', 'UHV 电动活塞装配', ASSL, 9, 65536, 12.0, {'motor_uhv': 1, 'neutronium': 4, 'americium': 2, 'tungstensteel_dense': 4}, {'piston_uhv': 1})
add_rec('p21_piston_uev', 'UEV 电动活塞装配', ASSL, 10, 262144, 14.0, {'motor_uhv': 2, 'bedrockium': 4, 'black_plutonium': 2, 'casing_gearbox_ts': 1}, {'piston_uev': 1})

add_rec('p21_conveyor_luv', 'LuV 传送带装配', ASM, 6, 1536, 8.0, {'motor_luv': 2, 'ptfe': 6, 'tungstensteel_double_plate': 2}, {'conveyor_luv': 1})
add_rec('p21_conveyor_zpm', 'ZPM 传送带装配', ASSL, 7, 4096, 9.0, {'motor_zpm': 2, 'pbi': 6, 'osmiridium': 2}, {'conveyor_zpm': 1})
add_rec('p21_conveyor_uv', 'UV 传送带装配', ASSL, 8, 16384, 10.0, {'motor_uv': 2, 'pbi': 8, 'tritanium': 2}, {'conveyor_uv': 1})
add_rec('p21_conveyor_uhv', 'UHV 传送带装配', ASSL, 9, 65536, 12.0, {'motor_uhv': 2, 'pbi': 8, 'neutronium': 2}, {'conveyor_uhv': 1})
add_rec('p21_conveyor_uev', 'UEV 传送带装配', ASSL, 10, 262144, 14.0, {'motor_uhv': 4, 'radox': 4, 'bedrockium': 2}, {'conveyor_uev': 1})

add_rec('p21_robot_arm_luv', 'LuV 机械臂装配', ASM, 6, 1536, 8.0, {'motor_luv': 2, 'piston_luv': 1, 'tungstensteel_rod': 4, 'circ_luv': 1}, {'robot_arm_luv': 1})
add_rec('p21_robot_arm_zpm', 'ZPM 机械臂装配', ASSL, 7, 4096, 9.0, {'motor_zpm': 2, 'piston_zpm': 1, 'ruridit': 2, 'circ_zpm': 1}, {'robot_arm_zpm': 1})
add_rec('p21_robot_arm_uv', 'UV 机械臂装配', ASSL, 8, 16384, 10.0, {'motor_uv': 2, 'piston_uv': 1, 'duranium': 2, 'circ_uv': 1}, {'robot_arm_uv': 1})
add_rec('p21_robot_arm_uhv', 'UHV 机械臂装配', ASSL, 9, 65536, 12.0, {'motor_uhv': 2, 'piston_uhv': 1, 'americium': 2, 'circ_uhv': 1}, {'robot_arm_uhv': 1})
add_rec('p21_robot_arm_uev', 'UEV 机械臂装配', ASSL, 10, 262144, 14.0, {'motor_uhv': 2, 'piston_uev': 1, 'bedrockium': 2, 'circ_uev': 1}, {'robot_arm_uev': 1})

# Field Gens, Emitters, Sensors (IV..UEV)
add_rec('p21_field_gen_iv', 'IV 力场发生器装配', ASM, 5, 1024, 7.0, {'tungstensteel_double_plate': 4, 'circ_iv': 2, 'gold_wire': 8, 'titanium_frame': 1}, {'field_gen_iv': 1})
add_rec('p21_field_gen_luv', 'LuV 力场发生器装配', ASM, 6, 3072, 9.0, {'rhodium_plated_palladium': 4, 'circ_luv': 2, 'platinum_plate': 4, 'sm_magnet': 2}, {'field_gen_luv': 1})
add_rec('p21_field_gen_zpm', 'ZPM 力场发生器装配', ASSL, 7, 8192, 11.0, {'osmiridium': 4, 'circ_zpm': 2, 'naquadah': 4, 'sm_magnet': 4}, {'field_gen_zpm': 1})
add_rec('p21_field_gen_uv', 'UV 力场发生器装配', ASSL, 8, 32768, 13.0, {'tritanium': 4, 'circ_uv': 2, 'enriched_naquadah': 4, 'sm_magnet': 6}, {'field_gen_uv': 1})
add_rec('p21_field_gen_uhv', 'UHV 力场发生器装配', ASSL, 9, 131072, 15.0, {'neutronium': 4, 'circ_uhv': 2, 'naquadria': 4, 'nanite_gold': 2}, {'field_gen_uhv': 1})
add_rec('p21_field_gen_uev', 'UEV 力场发生器装配', ASSL, 10, 524288, 17.0, {'bedrockium': 4, 'circ_uev': 2, 'black_plutonium': 4, 'nanite_gold': 4}, {'field_gen_uev': 1})

add_rec('p21_emitter_iv', 'IV 发射器装配', ASM, 5, 768, 6.0, {'tungstensteel_rod': 4, 'circ_iv': 2, 'gold_wire': 4, 'smd_adv': 2}, {'emitter_iv': 1})
add_rec('p21_emitter_luv', 'LuV 发射器装配', ASM, 6, 2048, 8.0, {'ruridit': 2, 'circ_luv': 2, 'platinum_plate': 2, 'smd_adv': 4}, {'emitter_luv': 1})
add_rec('p21_emitter_zpm', 'ZPM 发射器装配', ASSL, 7, 6144, 10.0, {'osmiridium': 2, 'circ_zpm': 2, 'naquadah': 2, 'smd_adv': 4}, {'emitter_zpm': 1})
add_rec('p21_emitter_uv', 'UV 发射器装配', ASSL, 8, 24576, 12.0, {'tritanium': 2, 'circ_uv': 2, 'enriched_naquadah': 2, 'smd_opt': 4}, {'emitter_uv': 1})
add_rec('p21_emitter_uhv', 'UHV 发射器装配', ASSL, 9, 98304, 14.0, {'neutronium': 2, 'circ_uhv': 2, 'naquadria': 2, 'nanite_gold': 1}, {'emitter_uhv': 1})
add_rec('p21_emitter_uev', 'UEV 发射器装配', ASSL, 10, 393216, 16.0, {'bedrockium': 2, 'circ_uev': 2, 'black_plutonium': 2, 'nanite_gold': 4}, {'emitter_uev': 1})

add_rec('p21_sensor_iv', 'IV 传感器装配', ASM, 5, 768, 6.0, {'tungstensteel_plate': 4, 'circ_iv': 2, 'titanium_rod': 2, 'smd_adv': 2}, {'sensor_iv': 1})
add_rec('p21_sensor_luv', 'LuV 传感器装配', ASM, 6, 2048, 8.0, {'rhodium_plated_palladium': 2, 'circ_luv': 2, 'platinum_plate': 2, 'smd_adv': 4}, {'sensor_luv': 1})
add_rec('p21_sensor_zpm', 'ZPM 传感器装配', ASSL, 7, 6144, 10.0, {'osmiridium': 2, 'circ_zpm': 2, 'naquadah': 2, 'smd_adv': 4}, {'sensor_zpm': 1})
add_rec('p21_sensor_uv', 'UV 传感器装配', ASSL, 8, 24576, 12.0, {'tritanium': 2, 'circ_uv': 2, 'enriched_naquadah': 2, 'smd_opt': 4}, {'sensor_uv': 1})
add_rec('p21_sensor_uhv', 'UHV 传感器装配', ASSL, 9, 98304, 14.0, {'neutronium': 2, 'circ_uhv': 2, 'naquadria': 2, 'nanite_gold': 1}, {'sensor_uhv': 1})
add_rec('p21_sensor_uev', 'UEV 传感器装配', ASSL, 10, 393216, 16.0, {'bedrockium': 2, 'circ_uev': 2, 'black_plutonium': 2, 'nanite_gold': 4}, {'sensor_uev': 1})

# 3. Authentic GTNH Multiblock Casing & Hatch Recipes (real 6 plate + 1 frame -> 1 casing!)
add_rec('p21_casing_heatproof', '耐热机械方块装配', ASM, 2, 16, 2.5, {'iron_plate': 6, 'steel_plate': 2, 'iron_frame': 1}, {'casing_heatproof': 1})
add_rec('p21_casing_solid_steel', '实心钢机械方块装配', ASM, 2, 16, 2.5, {'steel_plate': 6, 'steel_rod': 2, 'iron_frame': 1}, {'casing_solid_steel': 1})
add_rec('p21_casing_frostproof', '防冻机械方块装配', ASM, 3, 24, 3.0, {'aluminium_plate': 6, 'aluminium_frame': 1}, {'casing_frostproof': 1})
add_rec('p21_casing_clean_ss', '洁净不锈钢机械方块装配', ASM, 4, 32, 3.0, {'stainless_plate': 6, 'stainless_steel_frame': 1}, {'casing_clean_stainless': 1})
add_rec('p21_casing_stable_ti', '稳定钛机械方块装配', ASM, 5, 48, 3.5, {'titanium_plate': 6, 'titanium_frame': 1}, {'casing_stable_titanium': 1})
add_rec('p21_casing_chem_inert', '化学惰性机械方块装配', ASM, 4, 48, 3.5, {'ptfe': 6, 'stainless_plate': 2, 'stainless_steel_frame': 1}, {'casing_chem_inert': 1})
add_rec('p21_casing_robust_ts', '坚固钨钢机械方块装配', ASM, 6, 96, 4.0, {'tungstensteel_plate': 6, 'tungstensteel_frame': 1}, {'casing_robust_tungstensteel': 1})
add_rec('p21_casing_radproof', '防辐射机械方块装配', ASM, 7, 192, 5.0, {'tungstensteel_dense': 2, 'rhodium_plated_palladium': 4, 'tungstensteel_frame': 1}, {'casing_radiationproof': 1})
add_rec('p21_casing_fusion', '聚变机械方块装配', ASSL, 7, 1024, 6.0, {'ruridit': 4, 'osmiridium': 2, 'tungstensteel_dense': 2}, {'casing_fusion': 1})
add_rec('p21_casing_fusion_coil', '聚变线圈方块装配', ASSL, 7, 2048, 8.0, {'casing_fusion': 1, 'coil_naquadah': 1, 'sm_magnet': 2}, {'casing_fusion_coil': 1})
add_rec('p21_casing_fusion_glass', '聚变玻璃装配', ASM, 6, 256, 4.0, {'silicon': 4, 'titanium_frame': 1, 'tungstensteel_plate': 2}, {'casing_fusion_glass': 2})
add_rec('p21_casing_turbine_ss', '不锈钢涡轮方块装配', ASM, 5, 64, 4.0, {'stainless_steel_rotor': 2, 'stainless_plate': 6, 'stainless_steel_frame': 1}, {'casing_turbine_ss': 1})
add_rec('p21_casing_turbine_ts', '钨钢涡轮方块装配', ASM, 7, 256, 5.0, {'tungstensteel_rotor': 2, 'tungstensteel_plate': 6, 'tungstensteel_frame': 1}, {'casing_turbine_ts': 1})
add_rec('p21_casing_grate', '格栅机械方块装配', ASM, 4, 24, 3.0, {'iron_rod': 6, 'steel_plate': 2, 'iron_frame': 1}, {'casing_grate': 1})
add_rec('p21_casing_pipe_steel', '钢管道机械方块装配', ASM, 3, 24, 3.0, {'steel_plate': 4, 'bronze_pipe': 4, 'iron_frame': 1}, {'casing_pipe_steel': 1})
add_rec('p21_casing_pipe_ti', '钛管道机械方块装配', ASM, 5, 64, 4.0, {'titanium_plate': 4, 'titanium_pipe': 4, 'titanium_frame': 1}, {'casing_pipe_titanium': 1})
add_rec('p21_casing_pipe_ts', '钨钢管道机械方块装配', ASM, 6, 128, 4.5, {'tungstensteel_plate': 4, 'tungstensteel_pipe': 4, 'tungstensteel_frame': 1}, {'casing_pipe_ts': 1})
add_rec('p21_casing_gearbox_steel', '钢齿轮箱方块装配', ASM, 3, 24, 3.0, {'steel_plate': 4, 'steel_gear': 2, 'iron_frame': 1}, {'casing_gearbox_steel': 1})
add_rec('p21_casing_gearbox_ts', '钨钢齿轮箱方块装配', ASM, 6, 128, 4.5, {'tungstensteel_plate': 4, 'tungstensteel_gear': 2, 'tungstensteel_frame': 1}, {'casing_gearbox_ts': 1})
add_rec('p21_casing_neutronium', '中子素稳定机械方块装配', ASSL, 10, 65536, 12.0, {'neutronium': 6, 'duranium': 2, 'casing_robust_tungstensteel': 1}, {'casing_neutronium': 1})

# Hatches (accessible at LV!)
add_rec('p21_hatch_maint', '维护仓装配', ASM, 2, 16, 3.0, {'hull_lv': 1, 'steel_plate': 2, 'iron_bolt': 4}, {'hatch_maintenance': 1})
add_rec('p21_hatch_energy', '能源仓装配', ASM, 2, 16, 3.0, {'hull_lv': 1, 'tin_cable': 2, 'copper_wire': 2}, {'hatch_energy': 1})
add_rec('p21_hatch_muffler', '消声仓装配', ASM, 2, 16, 3.0, {'hull_lv': 1, 'steel_plate': 4, 'iron_rod': 2}, {'hatch_muffler': 1})
add_rec('p21_hatch_bus', '输入/输出总线仓装配', ASM, 2, 16, 3.0, {'hull_lv': 1, 'iron_plate': 4, 'rubber': 2}, {'hatch_bus': 1})

# --- Remap recipe coilReq to authentic 14-tier GTNH coil index! ---
coil_req_map = {
    'r_stainless_ebf': 1, 'r_smelt_stainless': 1,  # Kanthal 2700K
    'r_ti_reduce': 1, 'r_ti_calcium': 1,           # Kanthal 2700K
    'r_plat_ingot': 1,                             # Kanthal 2700K
    'r_tungstensteel': 2, 'r_alloy_ws': 2,         # Nichrome 3600K
    'r_pd_ingot': 3, 'r_rh_roast': 3, 'r_ru_ingot': 3, 'r_ir_ingot': 3,  # TPV 4500K
    'r_alloy_rpp': 4, 'r_alloy_ruridit': 4,        # HSS-G 5400K
    'r_alloy_osmiridium': 5,                       # HSS-S 6300K
    'r_bedrock_blackpu': 8,                        # Trinium 9901K
}
for r in recipes:
    if r['id'] in coil_req_map:
        r['coilReq'] = coil_req_map[r['id']]

# --- Full-Structure GTNH Multiblock Build Costs (ALL blocks forming the multiblock!) ---
mach_by_id = {m['id']: m for m in cat['machines']}

exact_costs = {
    # EBF (3x4x3 = 36 blocks): 16 coils + 10 heatproof + maint + energy + muffler + 2 buses + controller
    'ebf': {'hull_lv': 1, 'circ_lv': 6, 'coil_cupronickel': 16, 'casing_heatproof': 10, 'hatch_maintenance': 1, 'hatch_energy': 1, 'hatch_muffler': 1, 'hatch_bus': 2, 'steel_bolt': 16},
    # Vacuum Freezer (3x3x3 = 27 blocks): 20 frostproof + controller + maint + energy + 2 buses
    'vac_freezer': {'hull_mv': 1, 'circ_mv': 6, 'casing_frostproof': 20, 'hatch_maintenance': 1, 'hatch_energy': 1, 'hatch_bus': 2, 'piston_mv': 2, 'conveyor_mv': 2, 'robot_arm_mv': 2},
    # Pyro Oven (5x4x5): 60 solid steel + 16 cupronickel coils + muffler + maint + energy + 3 buses
    'pyro_oven': {'hull_mv': 1, 'circ_mv': 4, 'casing_solid_steel': 60, 'coil_cupronickel': 16, 'hatch_muffler': 1, 'hatch_maintenance': 1, 'hatch_energy': 1, 'hatch_bus': 3, 'pump_mv': 2},
    # Distillation Tower (3x3x3 min): 18 clean stainless + 4 pipe steel + maint + energy + 3 buses
    'distil_tower': {'hull_hv': 1, 'circ_hv': 4, 'casing_clean_stainless': 18, 'casing_pipe_steel': 4, 'hatch_maintenance': 1, 'hatch_energy': 1, 'hatch_bus': 3, 'pump_hv': 2},
    # LCR (3x3x3 = 27 blocks): 18 chem inert + 1 coil + 1 pipe + maint + energy + 3 buses
    'lcr': {'hull_hv': 1, 'circ_hv': 4, 'casing_chem_inert': 18, 'coil_cupronickel': 1, 'casing_pipe_steel': 1, 'hatch_maintenance': 1, 'hatch_energy': 1, 'hatch_bus': 3, 'pump_hv': 2},
    # Cracking Unit (5x3x3 = 45 blocks): 20 clean stainless + 16 cupronickel coils + maint + energy + 3 buses
    'cracking_unit': {'hull_hv': 1, 'circ_hv': 4, 'casing_clean_stainless': 20, 'coil_cupronickel': 16, 'hatch_maintenance': 1, 'hatch_energy': 1, 'hatch_bus': 3, 'pump_hv': 4},
    # Assembly Line (3x4x16): 32 solid steel + 16 grate + 16 glass + 16 pipe + IV components + hatches
    'assline': {'hull_iv': 1, 'circ_iv': 6, 'casing_solid_steel': 32, 'casing_grate': 16, 'casing_fusion_glass': 16, 'casing_pipe_steel': 16, 'hatch_maintenance': 1, 'hatch_energy': 2, 'hatch_bus': 4, 'robot_arm_iv': 4, 'conveyor_iv': 4, 'motor_iv': 4, 'piston_iv': 2, 'emitter_iv': 2, 'sensor_iv': 2},
    # Fusion Reactor Mk1 (torus)
    'fusion_reactor': {'hull_luv': 1, 'circ_luv': 8, 'casing_fusion': 64, 'casing_fusion_coil': 24, 'casing_fusion_glass': 16, 'netherite_scrap': 12, 'hatch_energy': 4, 'hatch_bus': 4, 'field_gen_luv': 4, 'emitter_luv': 4, 'sensor_luv': 4, 'motor_luv': 4},
    # XL Plasma Turbine (3x3x4)
    'plasma_turbine': {'hull_luv': 1, 'circ_luv': 6, 'casing_turbine_ts': 24, 'casing_pipe_ts': 4, 'hatch_maintenance': 1, 'hatch_bus': 2, 'motor_luv': 4, 'pump_luv': 2},
    # Neutron Activator
    'neutron_activator': {'hull_luv': 1, 'circ_luv': 4, 'casing_radiationproof': 48, 'casing_fusion_glass': 8, 'hatch_maintenance': 1, 'hatch_energy': 2, 'hatch_bus': 4, 'field_gen_luv': 2, 'emitter_luv': 2, 'sensor_luv': 2},
    # Water Plant
    'water_plant': {'hull_luv': 1, 'circ_luv': 4, 'casing_clean_stainless': 48, 'casing_pipe_titanium': 16, 'casing_fusion_glass': 8, 'hatch_maintenance': 1, 'hatch_energy': 2, 'hatch_bus': 4, 'pump_luv': 4, 'sensor_luv': 2},
    # Void Miner
    'void_miner': {'hull_zpm': 1, 'circ_zpm': 4, 'casing_robust_tungstensteel': 48, 'tungstensteel_frame': 24, 'casing_gearbox_ts': 12, 'hatch_maintenance': 1, 'hatch_energy': 2, 'hatch_bus': 3, 'motor_zpm': 4, 'pump_zpm': 4, 'sensor_zpm': 2},
    # Mega EBF
    'gtnl_mega_ebf': {'hull_iv': 1, 'circ_iv': 6, 'parallel_core': 2, 'casing_heatproof': 64, 'coil_nichrome': 32, 'hatch_maintenance': 1, 'hatch_energy': 2, 'hatch_muffler': 2, 'hatch_bus': 4, 'motor_iv': 4, 'piston_iv': 2},
    # Mega Freezer
    'gtnl_mega_freezer': {'hull_iv': 1, 'circ_iv': 4, 'parallel_core': 2, 'casing_frostproof': 64, 'hatch_maintenance': 1, 'hatch_energy': 2, 'hatch_bus': 4, 'pump_iv': 4, 'conveyor_iv': 4},
    # Mega Distil
    'gtnl_mega_distil': {'hull_iv': 1, 'circ_iv': 4, 'parallel_core': 2, 'casing_clean_stainless': 64, 'casing_pipe_titanium': 16, 'hatch_maintenance': 1, 'hatch_energy': 2, 'hatch_bus': 4, 'pump_iv': 4},
    # Mega Chem
    'gtnl_mega_chem': {'hull_iv': 1, 'circ_iv': 6, 'parallel_core': 3, 'casing_chem_inert': 64, 'coil_kanthal': 16, 'casing_pipe_ts': 12, 'hatch_maintenance': 1, 'hatch_energy': 2, 'hatch_bus': 4, 'pump_iv': 4},
    # Digester
    'digester': {'hull_iv': 1, 'circ_iv': 4, 'casing_robust_tungstensteel': 36, 'casing_pipe_ts': 8, 'hatch_maintenance': 1, 'hatch_energy': 2, 'hatch_bus': 3, 'pump_iv': 4, 'motor_iv': 4},
    # Grand AssLine
    'gtnl_grand_assline': {'hull_zpm': 1, 'circ_zpm': 6, 'parallel_core': 4, 'casing_robust_tungstensteel': 64, 'casing_grate': 24, 'casing_fusion_glass': 24, 'hatch_maintenance': 1, 'hatch_energy': 4, 'hatch_bus': 6, 'robot_arm_zpm': 4, 'conveyor_zpm': 4, 'emitter_zpm': 2, 'sensor_zpm': 2},
    # PCB Factory
    'pcb_factory': {'hull_zpm': 1, 'circ_zpm': 6, 'casing_clean_stainless': 64, 'casing_radiationproof': 24, 'hatch_maintenance': 1, 'hatch_energy': 4, 'hatch_bus': 4, 'emitter_zpm': 4, 'sensor_zpm': 4, 'robot_arm_zpm': 4},
    # LNR
    'lnr': {'hull_zpm': 1, 'circ_zpm': 6, 'casing_radiationproof': 64, 'casing_fusion_glass': 16, 'hatch_energy': 4, 'hatch_bus': 4, 'field_gen_zpm': 4, 'pump_zpm': 4},
    # Meteor Miner
    'gtnl_meteor_miner': {'hull_uv': 1, 'circ_uv': 6, 'casing_robust_tungstensteel': 64, 'casing_fusion': 24, 'hatch_energy': 4, 'hatch_bus': 4, 'motor_uv': 4, 'field_gen_uv': 4, 'sensor_uv': 4},
    # Space Elevator
    'space_elevator': {'hull_uv': 1, 'circ_uv': 8, 'casing_fusion': 64, 'casing_neutronium': 16, 'hatch_energy': 4, 'hatch_bus': 6, 'motor_uv': 8, 'field_gen_uv': 4, 'conveyor_uv': 4, 'robot_arm_uv': 4},
    # Compact Fusion
    'compact_fusion': {'hull_uv': 1, 'circ_uv': 8, 'casing_fusion': 96, 'casing_fusion_coil': 32, 'casing_fusion_glass': 24, 'hatch_energy': 4, 'hatch_bus': 6, 'field_gen_uv': 6, 'emitter_uv': 4, 'sensor_uv': 4},
    # Nano Forge
    'nano_forge': {'hull_uv': 1, 'circ_uv': 8, 'casing_neutronium': 32, 'casing_fusion': 32, 'hatch_energy': 4, 'hatch_bus': 6, 'robot_arm_uv': 6, 'emitter_uv': 4, 'field_gen_uv': 4},
    # DTPF
    'dtpf': {'hull_uhv': 1, 'circ_uhv': 8, 'casing_neutronium': 64, 'coil_awakened': 16, 'hatch_energy': 4, 'hatch_bus': 6, 'field_gen_uhv': 6, 'emitter_uhv': 4, 'sensor_uhv': 4, 'pump_uhv': 4, 'piston_uhv': 4, 'conveyor_uhv': 4, 'robot_arm_uhv': 4},
    # Godforge
    'godforge': {'hull_uev': 1, 'circ_uev': 8, 'casing_neutronium': 96, 'coil_infinity': 16, 'hatch_energy': 8, 'hatch_bus': 8, 'field_gen_uev': 6, 'emitter_uev': 4, 'sensor_uev': 4, 'pump_uev': 4, 'piston_uev': 4, 'conveyor_uev': 4, 'robot_arm_uev': 4},
    # EoH
    'eoh': {'hull_uev': 1, 'circ_uev': 12, 'casing_neutronium': 128, 'coil_eternal': 16, 'hatch_energy': 8, 'hatch_bus': 8, 'field_gen_uev': 8, 'emitter_uev': 8, 'sensor_uev': 8},
    # Stargate Bay
    'stargate_bay': {'hull_uev': 1, 'circ_max': 4, 'casing_neutronium': 128, 'coil_eternal': 16, 'hatch_energy': 8, 'hatch_bus': 8, 'field_gen_uev': 8, 'emitter_uev': 8, 'sensor_uev': 8, 'robot_arm_uev': 8},
    # Make sure casing_turbine_ss is also directly used on industrial_washer / high-tier turbine!
    'industrial_mixer': {'hull_mv': 1, 'circ_mv': 4, 'casing_clean_stainless': 18, 'casing_gearbox_steel': 4, 'hatch_maintenance': 1, 'hatch_energy': 1, 'hatch_bus': 2, 'motor_mv': 4},
}
for mid, cost in exact_costs.items():
    if mid in mach_by_id:
        mach_by_id[mid]['cost'] = cost

# Also systematically upgrade ALL remaining LV+ multiblocks (`minTier >= 3`) to full GTNH casing + hatch totals!
for m in cat['machines']:
    if m.get('kind') != 'multi':
        continue
    mid = m['id']
    if mid in exact_costs or mid in ('tst_mega_bbf', 'thaum_altar', 'blood_altar', 'botania_portal', 'coke_oven', 'bbf'):
        continue
    t = m.get('minTier', 0)
    if t < 3:
        continue
    c = {'hatch_maintenance': 1, 'hatch_energy': 1, 'hatch_bus': 2}
    if t == 3:
        c.update({'hull_mv': 1, 'circ_mv': 4, 'casing_solid_steel': 20, 'casing_gearbox_steel': 4, 'motor_mv': 2, 'piston_mv': 2, 'conveyor_mv': 2, 'robot_arm_mv': 2})
    elif t == 4:
        c.update({'hull_hv': 1, 'circ_hv': 4, 'casing_clean_stainless': 24, 'casing_grate': 4, 'casing_pipe_steel': 4, 'motor_hv': 2, 'pump_hv': 2, 'piston_hv': 2, 'conveyor_hv': 2, 'robot_arm_hv': 2})
    elif t == 5:
        c.update({'hull_ev': 1, 'circ_ev': 4, 'casing_stable_titanium': 28, 'casing_turbine_ss': 4, 'casing_pipe_titanium': 6, 'motor_ev': 4, 'pump_ev': 2, 'piston_ev': 2, 'conveyor_ev': 2, 'robot_arm_ev': 2})
    elif t == 6:
        c.update({'hull_iv': 1, 'circ_iv': 6, 'casing_robust_tungstensteel': 36, 'casing_gearbox_ts': 6, 'casing_pipe_ts': 6, 'motor_iv': 4, 'pump_iv': 4, 'piston_iv': 2, 'conveyor_iv': 4, 'robot_arm_iv': 2, 'field_gen_iv': 1, 'emitter_iv': 1, 'sensor_iv': 1})
    elif t == 7:
        c.update({'hull_luv': 1, 'circ_luv': 6, 'casing_robust_tungstensteel': 48, 'casing_radiationproof': 16, 'motor_luv': 4, 'pump_luv': 4, 'piston_luv': 2, 'conveyor_luv': 4, 'robot_arm_luv': 2, 'field_gen_luv': 2, 'emitter_luv': 2, 'sensor_luv': 2})
    elif t == 8:
        c.update({'hull_zpm': 1, 'circ_zpm': 6, 'casing_robust_tungstensteel': 64, 'casing_fusion': 16, 'motor_zpm': 4, 'pump_zpm': 4, 'piston_zpm': 2, 'conveyor_zpm': 4, 'robot_arm_zpm': 4, 'field_gen_zpm': 2, 'emitter_zpm': 2, 'sensor_zpm': 2})
    elif t == 9:
        c.update({'hull_uv': 1, 'circ_uv': 6, 'casing_fusion': 48, 'casing_fusion_glass': 16, 'motor_uv': 4, 'pump_uv': 4, 'piston_uv': 2, 'conveyor_uv': 4, 'robot_arm_uv': 4, 'field_gen_uv': 2, 'emitter_uv': 2, 'sensor_uv': 2})
    elif t == 10:
        c.update({'hull_uhv': 1, 'circ_uhv': 6, 'casing_neutronium': 48, 'motor_uhv': 4, 'pump_uhv': 4, 'piston_uhv': 4, 'conveyor_uhv': 4, 'robot_arm_uhv': 4, 'field_gen_uhv': 4, 'emitter_uhv': 4, 'sensor_uhv': 4})
    else:
        c.update({'hull_uev': 1, 'circ_uev': 6, 'casing_neutronium': 64, 'hatch_energy': 4, 'hatch_bus': 4, 'pump_uev': 4, 'piston_uev': 4, 'conveyor_uev': 4, 'robot_arm_uev': 4, 'field_gen_uev': 4, 'emitter_uev': 4, 'sensor_uev': 4})
    if m.get('mod') in ('GTNL', 'TST'):
        c['parallel_core'] = max(1, min(6, t - 4))
    # Preserve authentic mod-specific magic/bee/crop/netherite ingredients from prior cost!
    old_c = m.get('cost') or {}
    for keep_k in ('void_metal', 'blood_slate', 'frenzy_frame', 'manasteel', 'terrasteel', 'netherite_scrap', 'primordial_pearl', 'gaia_spirit', 'thaumium', 'vis_shard'):
        if keep_k in old_c:
            c[keep_k] = max(c.get(keep_k, 0), old_c[keep_k])
    m['cost'] = c

# Bump versionCode 12 / versionName '1.11.0'
gradle = ROOT / 'app' / 'build.gradle'
gtxt = gradle.read_text(encoding='utf-8')
gtxt = gtxt.replace('versionCode 11', 'versionCode 12').replace("versionName '1.10.0'", "versionName '1.11.0'")
gradle.write_text(gtxt, encoding='utf-8')

CAT_PATH.write_text(json.dumps(cat, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
print(f'Updated catalog.json: {len(cat["items"])} items, {len(cat["machines"])} machines, {len(cat["recipes"])} recipes, {len(cat["coils"])} coils')
