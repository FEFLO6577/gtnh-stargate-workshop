import json, pathlib, shutil
from PIL import Image, ImageEnhance

ROOT = pathlib.Path(__file__).resolve().parent.parent
ASSETS = ROOT / 'app' / 'src' / 'main' / 'assets'
CAT_PATH = ASSETS / 'catalog.json'
ATLAS_PATH = ASSETS / 'atlas_items.png'
ORIG_ATLAS = ROOT / 'build' / 'atlas_items_orig.png'
MOD_GT = ROOT / 'build' / 'modernity' / 'assets' / 'gregtech'

if not ORIG_ATLAS.exists():
    ORIG_ATLAS.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy2(ATLAS_PATH, ORIG_ATLAS)

def read_png(rel_path, size=16):
    p = MOD_GT / rel_path
    im = Image.open(p).convert('RGBA')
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
            nr = min(255, int(r * r0 / 255.0 * brighten))
            ng = min(255, int(g * g0 / 255.0 * brighten))
            nb = min(255, int(b * b0 / 255.0 * brighten))
            opx[x, y] = (nr, ng, nb, a)
    return out

def render_cell(hex_col):
    base = read_png('textures/items/materialicons/METALLIC/cell.png')
    ov = read_png('textures/items/materialicons/METALLIC/cell_OVERLAY.png')
    filled = tint_img(base, hex_col, 1.08)
    out = Image.new('RGBA', (16, 16), (0, 0, 0, 0))
    out.alpha_composite(ov)
    out.alpha_composite(filled)
    return out.resize((32, 32), Image.NEAREST)

def render_shape(shape, hex_col, item_id=''):
    if shape == 'cell':
        return render_cell(hex_col)
    if shape == 'coil':
        coil_map = {
            'coil_cupronickel': 'textures/blocks/iconsets/MACHINE_COIL_CUPRONICKEL.png',
            'coil_kanthal': 'textures/blocks/iconsets/MACHINE_COIL_KANTHAL.png',
            'coil_nichrome': 'textures/blocks/iconsets/MACHINE_COIL_NICHROME.png',
            'coil_rtm': 'textures/blocks/iconsets/MACHINE_COIL_NAQUADAH.png',
            'coil_eternal': 'textures/blocks/iconsets/MACHINE_COIL_ETERNAL.png',
        }
        p = coil_map.get(item_id, 'textures/blocks/iconsets/MACHINE_COIL_CUPRONICKEL.png')
        return read_png(p).resize((32, 32), Image.NEAREST)

    if shape == 'ingot' and 'hot_' in item_id:
        base = read_png('textures/items/materialicons/METALLIC/ingotHot.png')
        out = tint_img(base, hex_col, 1.12)
        ov_p = 'textures/items/materialicons/METALLIC/ingotHot_OVERLAY.png'
        if exists(ov_p):
            out.alpha_composite(tint_img(read_png(ov_p), '#fef08a', 1.1))
        return out.resize((32, 32), Image.NEAREST)

    path_map = {
        'dust': 'textures/items/materialicons/METALLIC/dust.png',
        'small_dust': 'textures/items/materialicons/METALLIC/dustSmall.png',
        'plate': 'textures/items/materialicons/METALLIC/plate.png',
        'double_plate': 'textures/items/materialicons/METALLIC/plateDouble.png',
        'dense': 'textures/items/materialicons/METALLIC/plateDense.png',
        'rod': 'textures/items/materialicons/METALLIC/stick.png',
        'stick': 'textures/items/materialicons/METALLIC/stick.png',
        'gear': 'textures/items/materialicons/METALLIC/gearGt.png',
        'rotor': 'textures/items/materialicons/METALLIC/rotor.png',
        'bolt': 'textures/items/materialicons/METALLIC/bolt.png',
        'screw': 'textures/items/materialicons/METALLIC/screw.png',
        'ring': 'textures/items/materialicons/METALLIC/ring.png',
        'foil': 'textures/items/materialicons/METALLIC/foil.png',
        'spring': 'textures/items/materialicons/METALLIC/spring.png',
        'frame': 'textures/blocks/materialicons/METALLIC/frameGt.png',
        'pipe': 'textures/blocks/materialicons/METALLIC/pipeMedium.png',
        'crushed': 'textures/items/materialicons/METALLIC/crushed.png',
        'washed': 'textures/items/materialicons/METALLIC/crushedPurified.png',
        'centrifuged': 'textures/items/materialicons/METALLIC/crushedCentrifuged.png',
        'ingot': 'textures/items/materialicons/METALLIC/ingot.png',
    }
    p = path_map.get(shape, path_map['dust'])
    base = read_png(p)
    out = tint_img(base, hex_col, 1.06)
    ov_p = p.replace('.png', '_OVERLAY.png')
    if exists(ov_p) and shape in ('crushed', 'washed', 'centrifuged'):
        out.alpha_composite(read_png(ov_p))
    return out.resize((32, 32), Image.NEAREST)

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

def render_metaitem(num):
    return read_png(f'textures/items/gt.metaitem.01/{num}.png').resize((32, 32), Image.NEAREST)

# --- Load catalog ---
cat = json.loads(CAT_PATH.read_text(encoding='utf-8'))
items = cat['items']
if len(items) > 363:
    items = items[:363]
    cat['items'] = items
item_by_id = {x['id']: x for x in items}

# --- New Tier Components (append-only, idx 363..384) ---
NEW_COMPONENTS = [
    ('hull_mv', 'MV 机器外壳', 2, 'component', '#5bb4e8', lambda: render_hull('MV')),
    ('hull_hv', 'HV 机器外壳', 3, 'component', '#eab308', lambda: render_hull('HV')),
    ('hull_ev', 'EV 机器外壳', 4, 'component', '#34d399', lambda: render_hull('EV')),
    ('hull_iv', 'IV 机器外壳', 5, 'component', '#e2e8f0', lambda: render_hull('IV')),
    ('motor_ev', 'EV 电动马达', 4, 'component', '#34d399', lambda: render_metaitem(603)),
    ('motor_iv', 'IV 电动马达', 5, 'component', '#e2e8f0', lambda: render_metaitem(604)),
    ('motor_luv', 'LuV 电动马达', 6, 'component', '#e879f9', lambda: render_metaitem(606)),
    ('pump_hv', 'HV 电动泵', 3, 'component', '#eab308', lambda: render_metaitem(612)),
    ('pump_ev', 'EV 电动泵', 4, 'component', '#34d399', lambda: render_metaitem(613)),
    ('pump_iv', 'IV 电动泵', 5, 'component', '#e2e8f0', lambda: render_metaitem(614)),
    ('piston_mv', 'MV 电动活塞', 2, 'component', '#5bb4e8', lambda: render_metaitem(641)),
    ('piston_hv', 'HV 电动活塞', 3, 'component', '#eab308', lambda: render_metaitem(642)),
    ('piston_ev', 'EV 电动活塞', 4, 'component', '#34d399', lambda: render_metaitem(643)),
    ('piston_iv', 'IV 电动活塞', 5, 'component', '#e2e8f0', lambda: render_metaitem(644)),
    ('conveyor_mv', 'MV 传送带', 2, 'component', '#5bb4e8', lambda: render_metaitem(631)),
    ('conveyor_hv', 'HV 传送带', 3, 'component', '#eab308', lambda: render_metaitem(632)),
    ('conveyor_ev', 'EV 传送带', 4, 'component', '#34d399', lambda: render_metaitem(633)),
    ('conveyor_iv', 'IV 传送带', 5, 'component', '#e2e8f0', lambda: render_metaitem(634)),
    ('robot_arm_mv', 'MV 机械臂', 2, 'component', '#5bb4e8', lambda: render_metaitem(651)),
    ('robot_arm_hv', 'HV 机械臂', 3, 'component', '#eab308', lambda: render_metaitem(652)),
    ('robot_arm_ev', 'EV 机械臂', 4, 'component', '#34d399', lambda: render_metaitem(653)),
    ('robot_arm_iv', 'IV 机械臂', 5, 'component', '#e2e8f0', lambda: render_metaitem(654)),
]

next_idx = len(items)
for iid, nm, tier, sh, col, _ in NEW_COMPONENTS:
    obj = {
        'id': iid,
        'name': nm,
        'formula': '',
        'unit': '个',
        'tier': tier,
        'color': col,
        'shape': sh,
        'cat': 'part',
        'idx': next_idx,
        'procedural': False,
    }
    items.append(obj)
    item_by_id[iid] = obj
    next_idx += 1

# --- Build expanded 512x1024 atlas_items.png (16x32 = 512 slots) from Modernity-GTNH ---
orig = Image.open(ORIG_ATLAS).convert('RGBA')
atlas = Image.new('RGBA', (512, 1024), (0, 0, 0, 0))
atlas.paste(orig, (0, 0))

def put_slot(idx, img32):
    x = (idx % 16) * 32
    y = (idx // 16) * 32
    atlas.paste(Image.new('RGBA', (32, 32), (0, 0, 0, 0)), (x, y))
    atlas.paste(img32, (x, y))

# 1. Fix 4 mismatched dust items in 0..252 using Modernity-GTNH dust.png
for iid, col in [('sulfur', '#eab308'), ('naq_oxide_mix', '#2f5d3e'), ('cosmic_dust', '#7c4dcc'), ('pd_metallic', '#9aa5b1')]:
    it = item_by_id[iid]
    put_slot(it['idx'], render_shape('dust', col, iid))
    it['shape'] = 'dust'
    it['color'] = col
    it['procedural'] = False

# 2. Keep Modernity-GTNH hull_lv + LV/MV/HV components consistent directly from Modernity-GTNH repo
put_slot(item_by_id['hull_lv']['idx'], render_hull('LV'))
put_slot(item_by_id['motor_lv']['idx'], render_metaitem(600))
put_slot(item_by_id['pump_lv']['idx'], render_metaitem(610))
put_slot(item_by_id['piston_lv']['idx'], render_metaitem(640))
put_slot(item_by_id['conveyor_lv']['idx'], render_metaitem(630))
put_slot(item_by_id['robot_arm_lv']['idx'], render_metaitem(650))
put_slot(item_by_id['motor_mv']['idx'], render_metaitem(601))
put_slot(item_by_id['pump_mv']['idx'], render_metaitem(611))
put_slot(item_by_id['motor_hv']['idx'], render_metaitem(602))

# 3. Replace ALL 110 procedural items (253..362) with Modernity-GTNH textures!
for it in items[253:363]:
    put_slot(it['idx'], render_shape(it.get('shape', 'dust'), it.get('color', '#94a3b8'), it['id']))
    it['procedural'] = False

# 4. Bake all 22 new tier components (363..384) from Modernity-GTNH
for iid, _, _, _, _, fn in NEW_COMPONENTS:
    put_slot(item_by_id[iid]['idx'], fn())

atlas.save(ATLAS_PATH, optimize=True)
print(f'Saved Modernity-GTNH atlas_items.png (512x1024), slots: {len(items)}/512, procedural remaining: {sum(1 for x in items if x.get("procedural"))}')

# --- Recipes: idempotent p20_ recipes ---
recipes = [r for r in cat['recipes'] if not r['id'].startswith('p20_')]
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

ASM = ['assembler', 'gt292_21054', 'gt292_21088', 'gtnl_steam_assline']
ASM_HIGH = ['assembler', 'gt292_21054', 'gt292_21088']
CA = ['circuit_assembler', 'gtnl_circuit', 'gt292_12735', 'gt292_21152']

# 1. Authentic GTNH recipes for all 22 new tier components
add_rec('p20_hull_mv', 'MV 机器外壳装配', ASM_HIGH, 2, 16, 4.0, {'aluminium_plate': 8, 'copper_wire': 2, 'rubber': 2, 'iron_frame': 1}, {'hull_mv': 1})
add_rec('p20_hull_hv', 'HV 机器外壳装配', ASM_HIGH, 3, 64, 5.0, {'stainless_plate': 8, 'gold_wire': 2, 'polyethylene': 2, 'aluminium_frame': 1}, {'hull_hv': 1})
add_rec('p20_hull_ev', 'EV 机器外壳装配', ASM_HIGH, 4, 192, 6.0, {'titanium_plate': 8, 'aluminium_rod': 4, 'polyethylene': 2, 'aluminium_frame': 1}, {'hull_ev': 1})
add_rec('p20_hull_iv', 'IV 机器外壳装配', ASM_HIGH, 5, 480, 7.0, {'tungstensteel_plate': 8, 'titanium_rod': 4, 'ptfe': 2, 'stainless_steel_frame': 1}, {'hull_iv': 1})

add_rec('p20_motor_ev', 'EV 电动马达装配', ASM_HIGH, 4, 192, 5.0, {'titanium_rod': 2, 'copper_wire': 4, 'steel_rod_mag': 1, 'aluminium_gear': 2}, {'motor_ev': 1})
add_rec('p20_motor_iv', 'IV 电动马达装配', ASM_HIGH, 5, 480, 6.0, {'tungstensteel_rod': 2, 'gold_wire': 4, 'steel_rod_mag': 1, 'titanium_gear': 2}, {'motor_iv': 1})
add_rec('p20_motor_luv', 'LuV 电动马达装配', ASM_HIGH, 6, 1536, 8.0, {'tungstensteel_plate': 4, 'platinum_plate': 2, 'sm_magnet': 1, 'tungstensteel_gear': 2}, {'motor_luv': 1})

add_rec('p20_pump_hv', 'HV 电动泵装配', ASM_HIGH, 3, 64, 5.0, {'motor_hv': 1, 'stainless_steel_rotor': 1, 'stainless_steel_pipe': 1, 'rubber_ring': 2, 'gold_wire': 1}, {'pump_hv': 1})
add_rec('p20_pump_ev', 'EV 电动泵装配', ASM_HIGH, 4, 192, 6.0, {'motor_ev': 1, 'titanium_rotor': 1, 'titanium_pipe': 1, 'rubber_ring': 2, 'pvc': 1}, {'pump_ev': 1})
add_rec('p20_pump_iv', 'IV 电动泵装配', ASM_HIGH, 5, 480, 7.0, {'motor_iv': 1, 'tungstensteel_rotor': 1, 'tungstensteel_pipe': 1, 'ptfe': 1, 'rubber_ring': 2}, {'pump_iv': 1})

add_rec('p20_piston_mv', 'MV 电动活塞装配', ASM_HIGH, 2, 30, 4.5, {'motor_mv': 1, 'aluminium_plate': 3, 'aluminium_rod': 2, 'aluminium_gear': 1, 'copper_wire': 2}, {'piston_mv': 1})
add_rec('p20_piston_hv', 'HV 电动活塞装配', ASM_HIGH, 3, 96, 5.5, {'motor_hv': 1, 'stainless_plate': 3, 'stainless_rod': 2, 'stainless_steel_gear': 1, 'gold_wire': 2}, {'piston_hv': 1})
add_rec('p20_piston_ev', 'EV 电动活塞装配', ASM_HIGH, 4, 256, 6.5, {'motor_ev': 1, 'titanium_plate': 3, 'titanium_rod': 2, 'titanium_gear': 1, 'pvc': 2}, {'piston_ev': 1})
add_rec('p20_piston_iv', 'IV 电动活塞装配', ASM_HIGH, 5, 768, 7.5, {'motor_iv': 1, 'tungstensteel_plate': 3, 'tungstensteel_rod': 2, 'tungstensteel_gear': 1, 'ptfe': 2}, {'piston_iv': 1})

add_rec('p20_conveyor_mv', 'MV 传送带装配', ASM_HIGH, 2, 24, 4.0, {'motor_mv': 2, 'rubber': 6, 'copper_wire': 1, 'aluminium_plate': 2}, {'conveyor_mv': 1})
add_rec('p20_conveyor_hv', 'HV 传送带装配', ASM_HIGH, 3, 80, 5.0, {'motor_hv': 2, 'polyethylene': 6, 'gold_wire': 1, 'stainless_plate': 2}, {'conveyor_hv': 1})
add_rec('p20_conveyor_ev', 'EV 传送带装配', ASM_HIGH, 4, 240, 6.0, {'motor_ev': 2, 'pvc': 6, 'aluminium_double_plate': 2, 'titanium_rod': 2}, {'conveyor_ev': 1})
add_rec('p20_conveyor_iv', 'IV 传送带装配', ASM_HIGH, 5, 640, 7.0, {'motor_iv': 2, 'ptfe': 6, 'titanium_double_plate': 2, 'tungstensteel_rod': 2}, {'conveyor_iv': 1})

add_rec('p20_robot_arm_mv', 'MV 机械臂装配', ASM_HIGH, 2, 30, 5.0, {'motor_mv': 2, 'piston_mv': 1, 'aluminium_rod': 2, 'copper_wire': 3, 'circ_mv': 1}, {'robot_arm_mv': 1})
add_rec('p20_robot_arm_hv', 'HV 机械臂装配', ASM_HIGH, 3, 120, 6.0, {'motor_hv': 2, 'piston_hv': 1, 'stainless_rod': 2, 'gold_wire': 3, 'circ_hv': 1}, {'robot_arm_hv': 1})
add_rec('p20_robot_arm_ev', 'EV 机械臂装配', ASM_HIGH, 4, 384, 7.0, {'motor_ev': 2, 'piston_ev': 1, 'titanium_rod': 2, 'aluminium_gear': 1, 'circ_ev': 1}, {'robot_arm_ev': 1})
add_rec('p20_robot_arm_iv', 'IV 机械臂装配', ASM_HIGH, 5, 1024, 8.0, {'motor_iv': 2, 'piston_iv': 1, 'tungstensteel_rod': 2, 'titanium_gear': 1, 'circ_iv': 1}, {'robot_arm_iv': 1})

# 2. Part-linkage recipes so EVERY low-usage part participates meaningfully
add_rec('p20_steam_kit', '蒸汽高压管件组件', ASM, 0, 0, 3.0, {'bronze_pipe': 4, 'copper_pipe': 4, 'bronze_double_plate': 2, 'copper_gear': 2, 'iron_gear': 2}, {'mech_parts': 2}, circuit=4)
add_rec('p20_lv_frame_bundle', '工业加固金属框组', ASM_HIGH, 2, 24, 4.0, {'bronze_frame': 2, 'copper_frame': 2, 'iron_frame': 2, 'tin_frame': 2, 'steel_bolt': 8}, {'mech_parts': 3}, circuit=5)
add_rec('p20_dense_armor', '致密复合装甲板', ASM_HIGH, 3, 96, 5.0, {'bronze_dense': 1, 'copper_dense': 1, 'iron_dense': 1, 'tin_dense': 1, 'gold_dense': 1, 'nickel_dense': 1}, {'mech_parts': 6}, circuit=6)
add_rec('p20_coil_support', '高温线圈绝缘支架', ASM_HIGH, 2, 30, 4.0, {'cupronickel_frame': 2, 'cupronickel_double_plate': 2, 'cupronickel_dense': 1, 'kanthal_rod': 4, 'nickel_rod': 4}, {'mech_parts': 4}, circuit=7)
add_rec('p20_circuit_bus', '信号总线与电子母排', CA, 2, 24, 3.5, {'tin_wire': 6, 'red_alloy_wire': 6, 'red_alloy_rod': 2, 'gold_gear': 1, 'nickel_gear': 1, 'tin_gear': 2, 'vacuum_tube': 2}, {'smd_basic': 2}, circuit=8)
add_rec('p20_mag_core', '电磁驱动转子芯', ASM_HIGH, 2, 28, 3.5, {'iron_rod_mag': 4, 'steel_rod_mag': 2, 'copper_double_plate': 2, 'tin_double_plate': 2, 'gold_double_plate': 1, 'nickel_double_plate': 1}, {'motor_mv': 1}, circuit=9)
add_rec('p20_gold_frame_bus', '精密导电框架', ASM_HIGH, 3, 64, 4.0, {'gold_frame': 2, 'nickel_frame': 2, 'red_alloy_wire': 4, 'tin_wire': 4}, {'smd_adv': 2}, circuit=10)

# 3. GTNH-scale Coil Block Recipes (8x wire + 8x foil + plates -> 1 coil; 16 coils -> 128+ wires & foils!)
rec_by_id = {r['id']: r for r in recipes}
if 'p19_coil_cupronickel' in rec_by_id:
    rec_by_id['p19_coil_cupronickel']['in'] = {'cupronickel_wire': 8, 'bronze_plate': 4, 'copper_foil': 8}
    rec_by_id['p19_coil_cupronickel']['dur'] = 6.0
if 'p19_coil_kanthal' in rec_by_id:
    rec_by_id['p19_coil_kanthal']['in'] = {'kanthal_wire': 8, 'aluminium_plate': 4, 'copper_foil': 8, 'cupronickel_plate': 2}
    rec_by_id['p19_coil_kanthal']['dur'] = 8.0
if 'p19_coil_nichrome' in rec_by_id:
    rec_by_id['p19_coil_nichrome']['in'] = {'chrome': 8, 'nickel_plate': 8, 'stainless_steel_frame': 2, 'stainless_steel_pipe': 2, 'steel_bolt': 8}
    rec_by_id['p19_coil_nichrome']['dur'] = 10.0
if 'p19_coil_rtm' in rec_by_id:
    rec_by_id['p19_coil_rtm']['in'] = {'ruthenium': 8, 'iridium': 4, 'titanium_double_plate': 4, 'titanium_frame': 2, 'titanium_pipe': 2}
    rec_by_id['p19_coil_rtm']['dur'] = 12.0
if 'p19_coil_eternal' in rec_by_id:
    rec_by_id['p19_coil_eternal']['in'] = {'tritanium': 8, 'neutronium': 4, 'tungstensteel_dense': 4, 'tungstensteel_frame': 4, 'tungstensteel_pipe': 4}
    rec_by_id['p19_coil_eternal']['dur'] = 16.0

# Ensure recipes list is fully clean of duplicate p20_ entries and also update diesel_gen to use robot_arm_mv? No, t==3 multis already cover it.
# Make sure robot_arm_mv is also useful in high-precision MV-era assembly: add p20_mv_upgrade recipe
add_rec('p20_mv_module', 'MV 自动化模组封装', ASM_HIGH, 2, 32, 4.5, {'hull_mv': 1, 'robot_arm_mv': 1, 'conveyor_mv': 1, 'piston_mv': 1}, {'mech_parts': 8}, circuit=11)
add_rec('p20_hv_module', 'HV 自动化模组封装', ASM_HIGH, 3, 96, 5.5, {'hull_hv': 1, 'robot_arm_hv': 1, 'conveyor_hv': 1, 'pump_hv': 1}, {'mech_parts': 16}, circuit=12)

# Upgrade Machine Build Costs across ALL tiers
mach_by_id = {m['id']: m for m in cat['machines']}

def merge_cost(mid, updates):
    if mid not in mach_by_id:
        return
    c = dict(mach_by_id[mid].get('cost') or {})
    for k, v in updates.items():
        if v <= 0:
            c.pop(k, None)
        else:
            c[k] = v
    mach_by_id[mid]['cost'] = c

merge_cost('tst_mega_bbf', {'bronze_frame': 8, 'bronze_pipe': 8, 'iron_frame': 8, 'steel_bolt': 16})
merge_cost('thaum_altar', {'gold_frame': 2, 'iron_plate': 8, 'copper_pipe': 4})
merge_cost('blood_altar', {'iron_dense': 4, 'bronze_double_plate': 4, 'red_alloy_rod': 4})
merge_cost('botania_portal', {'stainless_steel_frame': 4, 'gold_gear': 4, 'tin_frame': 4})

merge_cost('diesel_gen', {'motor_mv': 2, 'piston_mv': 2, 'aluminium_gear': 2})
merge_cost('ebf', {'steel_bolt': 16, 'iron_frame': 4})

for m in cat['machines']:
    if m.get('kind') != 'multi':
        continue
    mid = m['id']
    if mid in ('tst_mega_bbf', 'thaum_altar', 'blood_altar', 'botania_portal', 'coke_oven', 'bbf', 'ebf'):
        continue
    t = m.get('minTier', 0)
    c = dict(m.get('cost') or {})
    if t == 3:
        c['hull_mv'] = max(c.get('hull_mv', 0), 2)
        c['piston_mv'] = max(c.get('piston_mv', 0), 2)
        c['conveyor_mv'] = max(c.get('conveyor_mv', 0), 2)
        c['robot_arm_mv'] = max(c.get('robot_arm_mv', 0), 2)
        c['aluminium_frame'] = max(c.get('aluminium_frame', 0), 4)
        c['aluminium_rotor'] = max(c.get('aluminium_rotor', 0), 2)
    elif t == 4:
        c.pop('pump_mv', None)
        c['hull_hv'] = max(c.get('hull_hv', 0), 2)
        c['pump_hv'] = max(c.get('pump_hv', 0), 2)
        c['piston_hv'] = max(c.get('piston_hv', 0), 2)
        c['conveyor_hv'] = max(c.get('conveyor_hv', 0), 2)
        c['robot_arm_hv'] = max(c.get('robot_arm_hv', 0), 1)
        c['stainless_steel_frame'] = max(c.get('stainless_steel_frame', 0), 4)
        c['stainless_steel_pipe'] = max(c.get('stainless_steel_pipe', 0), 4)
    elif t == 5:
        c.pop('motor_hv', None); c.pop('pump_mv', None)
        c['hull_ev'] = max(c.get('hull_ev', 0), 2)
        c['motor_ev'] = max(c.get('motor_ev', 0), 4)
        c['pump_ev'] = max(c.get('pump_ev', 0), 2)
        c['piston_ev'] = max(c.get('piston_ev', 0), 2)
        c['conveyor_ev'] = max(c.get('conveyor_ev', 0), 2)
        c['robot_arm_ev'] = max(c.get('robot_arm_ev', 0), 2)
        c['titanium_frame'] = max(c.get('titanium_frame', 0), 6)
        c['titanium_gear'] = max(c.get('titanium_gear', 0), 4)
    elif t == 6:
        c.pop('motor_hv', None); c.pop('pump_mv', None)
        c['hull_iv'] = max(c.get('hull_iv', 0), 2)
        c['motor_iv'] = max(c.get('motor_iv', 0), 4)
        c['pump_iv'] = max(c.get('pump_iv', 0), 4)
        c['piston_iv'] = max(c.get('piston_iv', 0), 2)
        c['conveyor_iv'] = max(c.get('conveyor_iv', 0), 4)
        c['robot_arm_iv'] = max(c.get('robot_arm_iv', 0), 2)
        c['tungstensteel_frame'] = max(c.get('tungstensteel_frame', 0), 8)
        c['tungstensteel_pipe'] = max(c.get('tungstensteel_pipe', 0), 6)
    elif t >= 7:
        c.pop('motor_hv', None); c.pop('pump_mv', None)
        c['motor_luv'] = max(c.get('motor_luv', 0), 4)
        c['pump_iv'] = max(c.get('pump_iv', 0), 4)
        c['robot_arm_iv'] = max(c.get('robot_arm_iv', 0), 4)
        c['conveyor_iv'] = max(c.get('conveyor_iv', 0), 4)
        c['tungstensteel_dense'] = max(c.get('tungstensteel_dense', 0), 8)
    m['cost'] = c

# Starter machines stay cleanly accessible
mach_by_id['coal_boiler']['cost'] = {'bronze': 6, 'iron': 4}
mach_by_id['steam_macerator']['cost'] = {'bronze': 8}
mach_by_id['steam_furnace']['cost'] = {'bronze': 8}
mach_by_id['steam_compressor']['cost'] = {'bronze': 8}
mach_by_id['ore_drill']['cost'] = {'iron': 8, 'bronze': 6}

# Bump versionCode 11 / versionName '1.10.0'
gradle = ROOT / 'app' / 'build.gradle'
gtxt = gradle.read_text(encoding='utf-8')
gtxt = gtxt.replace('versionCode 10', 'versionCode 11').replace("versionName '1.9.0'", "versionName '1.10.0'")
gradle.write_text(gtxt, encoding='utf-8')

CAT_PATH.write_text(json.dumps(cat, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
print(f'Updated catalog.json: {len(cat["items"])} items, {len(cat["machines"])} machines, {len(cat["recipes"])} recipes')
