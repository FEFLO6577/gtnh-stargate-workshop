"""Upgrade catalog for v1.9.0:
1. Append 5 real heating coil block items (preserving idx 0..357 unchanged).
2. Update EBF coil upgrades to require 16 matching coil blocks + circuits.
3. Add coil crafting recipes & deep GT part linkage recipes so every part has real uses.
4. Generate zh_maps.json from local GTNH zh_CN.lang files for the graphic codex.
"""
from pathlib import Path
import json
import pathlib
import re
import zipfile

CATALOG_PATH = Path("app/src/main/assets/catalog.json")
OUT_ZH_MAPS = Path("app/src/main/assets/registry/zh_maps.json")

c = json.loads(CATALOG_PATH.read_text(encoding="utf8"))
it = {i["id"]: i for i in c["items"]}
ms = {m["id"]: m for m in c["machines"]}

# 1. Append 5 real coil block items at the tail (never reorder existing items!)
NEW_COILS = [
    {"id": "coil_cupronickel", "name": "铜镍合金线圈方块", "cat": "comp", "tier": 2, "fluid": False, "color": "#d9a066", "formula": "CuNi-1800K", "shape": "plate", "procedural": True},
    {"id": "coil_kanthal", "name": "铁铬铝合金线圈方块", "cat": "comp", "tier": 3, "fluid": False, "color": "#e2c84f", "formula": "FeCrAl-2700K", "shape": "plate", "procedural": True},
    {"id": "coil_nichrome", "name": "镍铬合金线圈方块", "cat": "comp", "tier": 4, "fluid": False, "color": "#6aa8d6", "formula": "NiCr-4500K", "shape": "plate", "procedural": True},
    {"id": "coil_rtm", "name": "硅岩合金线圈方块", "cat": "comp", "tier": 6, "fluid": False, "color": "#45b87f", "formula": "Nq-7200K", "shape": "plate", "procedural": True},
    {"id": "coil_eternal", "name": "超维度永恒线圈方块", "cat": "comp", "tier": 10, "fluid": False, "color": "#b47ce8", "formula": "ET-13500K", "shape": "plate", "procedural": True},
]
for spec in NEW_COILS:
    if spec["id"] not in it:
        item = dict(spec)
        item["idx"] = len(c["items"])
        c["items"].append(item)
        it[item["id"]] = item
    else:
        it[spec["id"]]["name"] = spec["name"]
        it[spec["id"]]["formula"] = spec["formula"]

# Fix mistranslated GTNH circuit names ("Assembly" was mistranslated as "组装机")
CIRCUIT_NAMES = {
    "circ_mv": "MV 集成电路组件",
    "circ_ev": "EV 纳米组件 / 量子处理器",
    "circ_iv": "IV 量子组件 / 晶体处理器",
    "circ_luv": "LuV 晶体组件 / 湿件处理器",
    "circ_zpm": "ZPM 湿件组件 / 生物处理器",
    "circ_uv": "UV 湿件超算 / 生物组件",
    "circ_uhv": "UHV 生物超算 / 光学处理器",
    "circ_uev": "UEV 光学组件 / 奇点处理器",
    "circ_uiv": "UIV 光学超算 / 奇点组件",
}
for cid, cname in CIRCUIT_NAMES.items():
    if cid in it:
        it[cid]["name"] = cname
RECIPE_RENAMES = {
    "r_circ_mv": "组装 MV 集成电路组件",
    "r_circ_uiv": "组装 UIV 奇点组件",
}
for r in c["recipes"]:
    if r["id"] in RECIPE_RENAMES:
        r["name"] = RECIPE_RENAMES[r["id"]]

# 2. Update coil tier upgrade costs to require 16 coil blocks + circuits
COIL_COSTS = {
    0: {},
    1: {"coil_kanthal": 16, "circ_mv": 4},
    2: {"coil_nichrome": 16, "circ_hv": 4},
    3: {"coil_rtm": 16, "circ_iv": 6},
    4: {"coil_eternal": 16, "circ_uhv": 6},
}
for coil in c["coils"]:
    t = coil["tier"]
    if t in COIL_COSTS:
        coil["cost"] = COIL_COSTS[t]
    if t == 2:
        coil["name"] = "镍铬合金线圈 (4500K)"

# Require 16 real coil blocks for EBF, Cracking Unit, and Pyro Oven (authentic GTNH!)
for mid, old_k, new_k in [
    ("ebf", "cupronickel", "coil_cupronickel"),
    ("cracking_unit", "cupronickel_wire", "coil_cupronickel"),
    ("pyro_oven", "kanthal_wire", "coil_kanthal"),
]:
    if mid in ms:
        ms[mid]["cost"].pop(old_k, None)
        ms[mid]["cost"][new_k] = 16

# 3. Remove previous p19_ recipes for idempotency and append real coil + part recipes
c["recipes"] = [r for r in c["recipes"] if not r["id"].startswith("p19_")]

NEW_RECIPES = [
    # --- 5 Heating Coil Block Crafting Recipes ---
    {
        "id": "p19_coil_cupronickel",
        "name": "组装铜镍合金线圈方块 (1800K)",
        "line": "metal",
        "machines": ["assembler", "gt292_21054", "gt292_21088"],
        "tier": 2,
        "eu": 30,
        "steam": 0,
        "dur": 6.0,
        "in": {"cupronickel_wire": 8, "copper_foil": 2, "bronze_frame": 1, "iron_bolt": 4},
        "out": {"coil_cupronickel": 1},
        "sourceMap": "gt.recipe.assembler",
        "sourceTicks": 120,
    },
    {
        "id": "p19_coil_kanthal",
        "name": "组装铁铬铝合金线圈方块 (2700K)",
        "line": "metal",
        "machines": ["assembler", "gt292_21054", "gt292_21088"],
        "tier": 3,
        "eu": 120,
        "steam": 0,
        "dur": 8.0,
        "in": {"kanthal_wire": 8, "aluminium_frame": 1, "cupronickel_rod": 2, "steel_screw": 4},
        "out": {"coil_kanthal": 1},
        "sourceMap": "gt.recipe.assembler",
        "sourceTicks": 160,
    },
    {
        "id": "p19_coil_nichrome",
        "name": "组装镍铬合金线圈方块 (4500K)",
        "line": "metal",
        "machines": ["assembler", "gt292_21054", "gt292_21088"],
        "tier": 4,
        "eu": 480,
        "steam": 0,
        "dur": 10.0,
        "in": {"chrome": 2, "nickel": 4, "stainless_steel_frame": 1, "stainless_steel_pipe": 2, "steel_bolt": 4},
        "out": {"coil_nichrome": 1},
        "sourceMap": "gt.recipe.assembler",
        "sourceTicks": 200,
    },
    {
        "id": "p19_coil_rtm",
        "name": "组装硅岩合金线圈方块 (7200K)",
        "line": "metal",
        "machines": ["assembler", "gt292_21054", "gt292_21088", "assline"],
        "tier": 6,
        "eu": 7680,
        "steam": 0,
        "dur": 12.0,
        "in": {"tungstensteel_gear": 1, "platinum_plate": 2, "titanium_frame": 1, "titanium_pipe": 2, "stainless_rod": 4},
        "out": {"coil_rtm": 1},
        "sourceMap": "gt.recipe.assembler",
        "sourceTicks": 240,
    },
    {
        "id": "p19_coil_eternal",
        "name": "组装超维度永恒线圈方块 (13500K)",
        "line": "endgame",
        "machines": ["assline", "gtnl_grand_assline", "tst_tentacle"],
        "tier": 10,
        "eu": 1966080,
        "steam": 0,
        "dur": 16.0,
        "in": {"naquadah": 4, "osmium": 2, "tungstensteel_frame": 1, "tungstensteel_pipe": 2, "titanium_rotor": 1},
        "out": {"coil_eternal": 1},
        "sourceMap": "gt.recipe.fakeAssemblylineProcess",
        "sourceTicks": 320,
    },
    # --- Deep GT Part Linkage Recipes (eliminates idle part items!) ---
    {
        "id": "p19_part_piston_spring",
        "name": "装配 · 弹簧强化 LV 电动活塞",
        "line": "metal",
        "machines": ["assembler", "gt292_21054", "gt292_21088"],
        "tier": 2,
        "eu": 30,
        "steam": 0,
        "dur": 5.0,
        "in": {"steel_spring": 2, "steel_double_plate": 1, "iron_screw": 4, "steel_rod": 2},
        "out": {"piston_lv": 2},
        "sourceMap": "gt.recipe.assembler",
        "sourceTicks": 100,
    },
    {
        "id": "p19_part_pump_alu",
        "name": "装配 · 铝质强化 MV 电动泵",
        "line": "metal",
        "machines": ["assembler", "gt292_21054", "gt292_21088"],
        "tier": 3,
        "eu": 120,
        "steam": 0,
        "dur": 6.0,
        "in": {"aluminium_double_plate": 2, "aluminium_dense": 1, "aluminium_rotor": 1, "rubber_ring": 2},
        "out": {"pump_mv": 2},
        "sourceMap": "gt.recipe.assembler",
        "sourceTicks": 120,
    },
    {
        "id": "p19_part_motor_stainless",
        "name": "装配 · 不锈钢驱动 HV 电动马达",
        "line": "metal",
        "machines": ["assembler", "gt292_21054", "gt292_21088"],
        "tier": 4,
        "eu": 480,
        "steam": 0,
        "dur": 6.0,
        "in": {"stainless_steel_dense": 1, "stainless_steel_gear": 2, "stainless_steel_rotor": 1, "stainless_steel_pipe": 1},
        "out": {"motor_hv": 2},
        "sourceMap": "gt.recipe.assembler",
        "sourceTicks": 120,
    },
    {
        "id": "p19_part_core_titanium",
        "name": "装配 · 钛合金结构并行核心",
        "line": "metal",
        "machines": ["assembler", "gt292_21054", "gt292_21088", "assline"],
        "tier": 5,
        "eu": 1920,
        "steam": 0,
        "dur": 8.0,
        "in": {"titanium_dense": 1, "titanium_gear": 2, "titanium_frame": 1, "titanium_pipe": 1, "circ_hv": 1},
        "out": {"parallel_core": 6},
        "sourceMap": "gt.recipe.assembler",
        "sourceTicks": 160,
    },
    {
        "id": "p19_part_core_tungstensteel",
        "name": "装配 · 钨钢重型并行核心组",
        "line": "metal",
        "machines": ["assembler", "gt292_21054", "gt292_21088", "assline"],
        "tier": 6,
        "eu": 7680,
        "steam": 0,
        "dur": 10.0,
        "in": {"tungstensteel_dense": 1, "tungstensteel_rotor": 1, "tungstensteel_pipe": 2, "tungstensteel_frame": 1, "circ_ev": 1},
        "out": {"parallel_core": 12},
        "sourceMap": "gt.recipe.assembler",
        "sourceTicks": 200,
    },
]

# Verify items and machines exist
for rec in NEW_RECIPES:
    assert all(k in it for k in rec["in"]), f"Missing input in {rec['id']}"
    assert all(k in it for k in rec["out"]), f"Missing output in {rec['id']}"
    rec["machines"] = [m for m in rec["machines"] if m in ms and rec["tier"] <= ms[m]["maxTier"]]
    assert rec["machines"], f"No machine for {rec['id']}"
    c["recipes"].append(rec)

# 3b. Fix all procedural item shapes & duplicate colors (audit of idx 253..362)
SHAPE_RULES = [
    ("_double_plate", "double_plate"),
    ("_dense", "dense"),
    ("_frame", "frame"),
    ("_rotor", "rotor"),
    ("_pipe", "pipe"),
    ("_gear", "gear"),
    ("_bolt", "bolt"),
    ("_screw", "screw"),
    ("_ring", "ring"),
    ("_spring", "spring"),
    ("_foil", "foil"),
    ("_fine_wire", "wire"),
    ("_wire", "wire"),
    ("_rod", "rod"),
    ("_plate", "plate"),
]
METAL_COLOR_FIX = {
    "centrifuged_iron": "#9ca7b1",
    "centrifuged_copper": "#d27537",
    "centrifuged_tin": "#b3c5d4",
    "centrifuged_gold": "#edc034",
    "centrifuged_nickel": "#d1c69a",
    "fine_iron_dust": "#9ca7b1",
    "fine_copper_dust": "#d27537",
    "fine_steel_dust": "#7f8c9b",
}
for item in c["items"]:
    if not item.get("procedural"):
        continue
    iid = item["id"]
    if iid.startswith("coil_"):
        item["shape"] = "coil"
    elif iid.startswith("crushed_"):
        item["shape"] = "crushed"
    elif iid.startswith("washed_"):
        item["shape"] = "washed"
    elif iid.startswith("centrifuged_"):
        item["shape"] = "centrifuged"
    elif iid.startswith("fine_") and iid.endswith("_dust"):
        item["shape"] = "small_dust"
    else:
        for suf, shp in SHAPE_RULES:
            if iid.endswith(suf):
                item["shape"] = shp
                break
    if iid in METAL_COLOR_FIX:
        item["color"] = METAL_COLOR_FIX[iid]

CATALOG_PATH.write_bytes((json.dumps(c, ensure_ascii=False, separators=(",", ":")) + "\n").encode("utf8"))

# Audit remaining parts not in recipe.in or coils
used_in = {k for r in c["recipes"] for k in r["in"]}
used_coil = {k for co in c["coils"] for k in co["cost"]}
unused_parts = [i["id"] for i in c["items"] if i["cat"] == "part" and i["id"] not in used_in and i["id"] not in used_coil]
print(f"Items: {len(c['items'])}, Recipes: {len(c['recipes'])}, Parts not in recipe.in/coils: {len(unused_parts)} {unused_parts}")

# 4. Generate zh_maps.json using local GTNH zh_CN.lang + verified Chinese names
zh_lang = {}
for jar_pat, lang_paths in [
    ("gregtech-*.jar", ["assets/gregtech/lang/zh_CN.lang", "assets/goodgenerator/lang/zh_CN.lang", "assets/bartworks/lang/zh_CN.lang"]),
    ("sciencenot*.jar", ["assets/sciencenotleisure/lang/zh_CN.lang"]),
]:
    for jp in pathlib.Path("build/pack/mods").glob(jar_pat):
        z = zipfile.ZipFile(jp)
        for lp in lang_paths:
            if lp in z.namelist():
                txt = z.read(lp).decode("utf8", "replace")
                for line in txt.splitlines():
                    if "=" in line and not line.lstrip().startswith("#"):
                        k, v = line.split("=", 1)
                        v = re.sub(r"§.", "", v.strip())
                        if v:
                            zh_lang[k.strip()] = v

zh_maps = {
    "gt.recipe.assembler": "组装机",
    "gt.recipe.circuitassembler": "电路组装机",
    "gt.recipe.wiremill": "线材轧机",
    "gt.recipe.lathe": "精密车床",
    "gt.recipe.metalbender": "弯板机",
    "gt.recipe.macerator": "粉碎机",
    "gt.recipe.orewasher": zh_lang.get("gt.mbtt.machine_type.ore_washer_simple_washer", "洗矿机"),
    "gt.recipe.thermalcentrifuge": "热离心机",
    "gt.recipe.sifter": "筛选机",
    "gt.recipe.centrifuge": "离心机",
    "gt.recipe.electrolyzer": "电解机",
    "gt.recipe.chemicalreactor": "化学反应釜",
    "gt.recipe.largechemicalreactor": "大型化学反应釜",
    "gt.recipe.fluidchemicaleactor": "流体化学反应釜",
    "gt.recipe.chemicalbath": "化学浸洗机",
    "gt.recipe.chemicaldehydrator": "化学脱水机",
    "gt.recipe.mixer": "搅拌机",
    "gt.recipe.multimixer": "大型搅拌机",
    "gt.recipe.distillery": "蒸馏室",
    "gt.recipe.distillationtower": "蒸馏塔",
    "gt.recipe.craker": "石油裂化机",
    "gt.recipe.pyro": "热解炉",
    "gt.recipe.cuttingsaw": "切割机",
    "gt.recipe.extruder": "挤压机",
    "gt.recipe.hammer": "锻造锤",
    "gt.recipe.blastfurnace": "电力高炉",
    "gt.recipe.alloyblastsmelter": "合金冶炼高炉",
    "gt.recipe.vacuumfreezer": "真空冷冻机",
    "gt.recipe.fusionreactor": zh_lang.get("gt.mbtt.machine_type.fusion_reactor", "核聚变反应堆"),
    "gt.recipe.pcbfactory": "PCB 工厂",
    "gt.recipe.fakeAssemblylineProcess": "装配线",
    "gt.recipe.laserengraver": "激光蚀刻机",
    "gtnhlanth.recipe.digester": "蒸煮器",
    "gtnhlanth.recipe.disstank": "溶解罐",
    "gg.recipe.naquadah_fuel_refine_factory": "硅岩燃料精炼厂",
    "tst.recipe.IntensifyChemicalDistorterRecipeMap.name": "深度化学扭曲仪",
    "tst.recipe.MiracleTopRecipeMap.name": "奇迹顶点",
    "tst.recipe.AdvCircuitAssemblyLineRecipeMap.name": "先进电路装配线",
    "tst.recipe.StellarForgeRecipeMap.name": "星辰锻造炉",
}
OUT_ZH_MAPS.write_bytes((json.dumps(zh_maps, ensure_ascii=False, separators=(",", ":")) + "\n").encode("utf8"))
print(f"Wrote {len(zh_maps)} Chinese recipe map names -> {OUT_ZH_MAPS}")
