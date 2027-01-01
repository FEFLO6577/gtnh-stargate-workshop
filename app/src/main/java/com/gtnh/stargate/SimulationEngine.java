package com.gtnh.stargate;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.Iterator;
import java.util.List;
import java.util.Map;

/* loaded from: classes.dex */
public final class SimulationEngine {
    public static final int DEFAULT_GRID = 12;
    public static final int MAX_GRID = 20;
    public static final int NUM_ZONES = 4;
    public static final int ST_IDLE = 0;
    public static final int ST_LOW_COIL = 5;
    public static final int ST_LOW_POWER = 4;
    public static final int ST_LOW_VOLT = 6;
    public static final int ST_NO_INPUT = 2;
    public static final int ST_OUTPUT_FULL = 3;
    public static final int ST_PAUSED = 7;
    public static final int ST_RUNNING = 1;
    public CoilDef[] coils;
    public double[] consRate;
    public boolean[] itemFluid;
    public String[] itemIds;
    public int[] itemTier;
    public MachineDef[] machines;
    public double[] netRate;
    public int numItems;
    public double[] prodRate;
    public boolean[] questClaimed;
    public QuestDef[] quests;
    public RecipeDef[] recipes;
    public double[] stock;
    public double[] tempCons;
    public double[] tempProd;
    public double[] tierVoltages;
    public double[] totalProduced;
    public boolean[] voidOverflow;
    public Map<String, Integer> itemMap = new HashMap();
    public Map<String, Integer> machineMap = new HashMap();
    public Map<String, Integer> recipeMap = new HashMap();
    public Map<String, Integer> questMap = new HashMap();
    public int[] zoneSize = {12, 12, 12, 12};
    public final List<PlacedNode> nodes = new ArrayList();
    public int nextNodeId = 1;
    public int currentTier = 0;
    public int coilTier = 0;
    public boolean[] waterTuned = new boolean[8];
    public int beeTier = 0;
    public int cropGene = 1;
    public int godforgeLvl = 0;
    public int eohComp = 1;
    public int eohDil = 1;
    public int eohStab = 1;
    public int astralArray = 0;
    public boolean stargateBuilt = false;
    public boolean tutorialDone = false;
    public double storageBonusMult = 1.0d;
    public double euSupply = 0.0d;
    public double euDemand = 0.0d;
    public double euScale = 1.0d;
    public double steamSupply = 0.0d;
    public double steamDemand = 0.0d;
    public double steamScale = 1.0d;
    public double playSeconds = 0.0d;
    public double lastTickMicros = 0.0d;
    public long lastSaveEpochMs = System.currentTimeMillis();
    public double lastOfflineSeconds = 0.0d;
    public int lastOfflineItemsGained = 0;
    public boolean paused = false;
    public final Object lock = new Object();

    public static final class CoilDef {
        public double bonusSpeed;
        public int[] costItems;
        public double[] costQtys;
        public int tier;
    }

    public static final class MachineDef {
        public int[] allowedRecipes;
        public String cat;
        public int[] costItems;
        public double[] costQtys;
        public double energyDiscount;
        public int h;
        public String id;
        public int idx;
        public boolean isMulti;
        public int maxTier;
        public int minTier;
        public String mod;
        public String name;
        public int parallelBase;
        public boolean perfectOC;
        public int replacesIdx = -1;
        public double speedMult;
        public int w;
    }

    public static final class PlacedNode {
        public boolean enabled;
        public int id;
        public int machineIdx;
        public int parallelCores;
        public int recipeIdx;
        public int stackCount;
        public int voltageTier;
        public int x;
        public int y;
        public int zone;
        public double wallshareSpeed = 1.0d;
        public double wallshareEnergy = 1.0d;
        public int status = 0;
        public int bottleneckItem = -1;
        public double cyclesPerSec = 0.0d;
        public double euFlow = 0.0d;
        public double steamFlow = 0.0d;
        public double progress = 0.0d;
    }

    public static final class QuestDef {
        public String ch;
        public int[] depIndices;
        public String id;
        public int reqBee;
        public int reqCoil;
        public int reqCrop;
        public int reqEoh;
        public int reqGf;
        public int[] reqItems;
        public int[] reqMachIndices;
        public double[] reqQtys;
        public int reqWater;
        public int[] rewItems;
        public double[] rewQtys;
        public int tier;
    }

    public static final class RecipeDef {
        public int coilReq;
        public double dur;
        public double eu;
        public String id;
        public int idx;
        public int[] inItems;
        public double[] inQtys;
        public String line;
        public String name;
        public int[] outItems;
        public double[] outQtys;
        public double steam;
        public int tier;
    }

    public SimulationEngine(String str) {
        loadCatalog(str);
        resetNewGame();
    }

    private void loadCatalog(String str) {
        int i;
        String str2;
        String str3;
        String str4;
        Map<String, Object> mapAsMap = MiniJson.asMap(MiniJson.parse(str));
        List<Object> listAsList = MiniJson.asList(mapAsMap.get("tiers"));
        this.tierVoltages = new double[listAsList.size()];
        for (int i2 = 0; i2 < listAsList.size(); i2++) {
            this.tierVoltages[i2] = MiniJson.asDouble(MiniJson.asMap(listAsList.get(i2)).get("eu"), 0.0d);
        }
        List<Object> listAsList2 = MiniJson.asList(mapAsMap.get("items"));
        int size = listAsList2.size();
        this.numItems = size;
        this.itemIds = new String[size];
        this.itemFluid = new boolean[size];
        this.itemTier = new int[size];
        int i3 = 0;
        while (true) {
            i = this.numItems;
            if (i3 >= i) {
                break;
            }
            Map<String, Object> mapAsMap2 = MiniJson.asMap(listAsList2.get(i3));
            String strAsStr = MiniJson.asStr(mapAsMap2.get("id"), "");
            this.itemIds[i3] = strAsStr;
            this.itemFluid[i3] = MiniJson.asBool(mapAsMap2.get("fluid"), false);
            this.itemTier[i3] = MiniJson.asInt(mapAsMap2.get("tier"), 0);
            this.itemMap.put(strAsStr, Integer.valueOf(i3));
            i3++;
        }
        this.stock = new double[i];
        this.totalProduced = new double[i];
        this.prodRate = new double[i];
        this.consRate = new double[i];
        this.netRate = new double[i];
        this.voidOverflow = new boolean[i];
        this.tempProd = new double[i];
        this.tempCons = new double[i];
        String str5 = "machines";
        List<Object> listAsList3 = MiniJson.asList(mapAsMap.get("machines"));
        this.machines = new MachineDef[listAsList3.size()];
        int i4 = 0;
        while (true) {
            str2 = "cost";
            str3 = "basic";
            str4 = "name";
            if (i4 >= listAsList3.size()) {
                break;
            }
            Map<String, Object> mapAsMap3 = MiniJson.asMap(listAsList3.get(i4));
            MachineDef machineDef = new MachineDef();
            machineDef.idx = i4;
            machineDef.id = MiniJson.asStr(mapAsMap3.get("id"), "");
            machineDef.name = MiniJson.asStr(mapAsMap3.get("name"), machineDef.id);
            machineDef.mod = MiniJson.asStr(mapAsMap3.get("mod"), "GTNH");
            machineDef.cat = MiniJson.asStr(mapAsMap3.get("cat"), "basic");
            machineDef.isMulti = "multi".equals(MiniJson.asStr(mapAsMap3.get("kind"), "single"));
            machineDef.w = MiniJson.asInt(mapAsMap3.get("w"), 1);
            machineDef.h = MiniJson.asInt(mapAsMap3.get("h"), 1);
            machineDef.minTier = MiniJson.asInt(mapAsMap3.get("minTier"), 0);
            machineDef.maxTier = MiniJson.asInt(mapAsMap3.get("maxTier"), 15);
            machineDef.parallelBase = MiniJson.asInt(mapAsMap3.get("parallelBase"), 1);
            machineDef.perfectOC = MiniJson.asBool(mapAsMap3.get("perfectOC"), false);
            machineDef.speedMult = MiniJson.asDouble(mapAsMap3.get("speedMult"), 1.0d);
            Object obj = mapAsMap3.get("energyDiscount");
            String str6 = str5;
            machineDef.energyDiscount = MiniJson.asDouble(obj, 1.0d);
            Map<String, Object> mapAsMap4 = MiniJson.asMap(mapAsMap3.get("cost"));
            machineDef.costItems = new int[mapAsMap4.size()];
            machineDef.costQtys = new double[mapAsMap4.size()];
            int i5 = 0;
            for (Map.Entry<String, Object> entry : mapAsMap4.entrySet()) {
                machineDef.costItems[i5] = this.itemMap.get(entry.getKey()).intValue();
                machineDef.costQtys[i5] = MiniJson.asDouble(entry.getValue(), 1.0d);
                i5++;
            }
            this.machines[i4] = machineDef;
            this.machineMap.put(machineDef.id, Integer.valueOf(i4));
            i4++;
            str5 = str6;
        }
        String str7 = str5;
        for (int i6 = 0; i6 < listAsList3.size(); i6++) {
            String strAsStr2 = MiniJson.asStr(MiniJson.asMap(listAsList3.get(i6)).get("replaces"), "");
            if (!strAsStr2.isEmpty() && this.machineMap.containsKey(strAsStr2)) {
                this.machines[i6].replacesIdx = this.machineMap.get(strAsStr2).intValue();
            }
        }
        List<Object> listAsList4 = MiniJson.asList(mapAsMap.get("recipes"));
        this.recipes = new RecipeDef[listAsList4.size()];
        List[] listArr = new List[this.machines.length];
        for (int i7 = 0; i7 < this.machines.length; i7++) {
            listArr[i7] = new ArrayList();
        }
        int i8 = 0;
        while (i8 < listAsList4.size()) {
            Map<String, Object> mapAsMap5 = MiniJson.asMap(listAsList4.get(i8));
            RecipeDef recipeDef = new RecipeDef();
            recipeDef.idx = i8;
            recipeDef.id = MiniJson.asStr(mapAsMap5.get("id"), "");
            List<Object> list = listAsList4;
            recipeDef.name = MiniJson.asStr(mapAsMap5.get(str4), recipeDef.id);
            recipeDef.line = MiniJson.asStr(mapAsMap5.get("line"), str3);
            recipeDef.tier = MiniJson.asInt(mapAsMap5.get("tier"), 0);
            String str8 = str2;
            String str9 = str3;
            String str10 = str4;
            recipeDef.eu = MiniJson.asDouble(mapAsMap5.get("eu"), 0.0d);
            recipeDef.steam = MiniJson.asDouble(mapAsMap5.get("steam"), 0.0d);
            recipeDef.dur = Math.max(0.2d, MiniJson.asDouble(mapAsMap5.get("dur"), 2.0d));
            recipeDef.coilReq = MiniJson.asInt(mapAsMap5.get("coilReq"), 0);
            Map<String, Object> mapAsMap6 = MiniJson.asMap(mapAsMap5.get("in"));
            recipeDef.inItems = new int[mapAsMap6.size()];
            recipeDef.inQtys = new double[mapAsMap6.size()];
            int i9 = 0;
            for (Iterator<Map.Entry<String, Object>> it = mapAsMap6.entrySet().iterator(); it.hasNext(); it = it) {
                Map.Entry<String, Object> next = it.next();
                recipeDef.inItems[i9] = this.itemMap.get(next.getKey()).intValue();
                recipeDef.inQtys[i9] = MiniJson.asDouble(next.getValue(), 1.0d);
                i9++;
            }
            Map<String, Object> mapAsMap7 = MiniJson.asMap(mapAsMap5.get("out"));
            recipeDef.outItems = new int[mapAsMap7.size()];
            recipeDef.outQtys = new double[mapAsMap7.size()];
            int i10 = 0;
            for (Iterator<Map.Entry<String, Object>> it2 = mapAsMap7.entrySet().iterator(); it2.hasNext(); it2 = it2) {
                Map.Entry<String, Object> next2 = it2.next();
                recipeDef.outItems[i10] = this.itemMap.get(next2.getKey()).intValue();
                recipeDef.outQtys[i10] = MiniJson.asDouble(next2.getValue(), 1.0d);
                i10++;
            }
            Iterator<Object> it3 = MiniJson.asList(mapAsMap5.get(str7)).iterator();
            while (it3.hasNext()) {
                Integer num = this.machineMap.get(MiniJson.asStr(it3.next(), ""));
                if (num != null) {
                    listArr[num.intValue()].add(Integer.valueOf(i8));
                }
            }
            this.recipes[i8] = recipeDef;
            this.recipeMap.put(recipeDef.id, Integer.valueOf(i8));
            i8++;
            str2 = str8;
            str4 = str10;
            listAsList4 = list;
            str3 = str9;
        }
        String str11 = str2;
        for (int i11 = 0; i11 < this.machines.length; i11++) {
            List list2 = listArr[i11];
            int[] iArr = new int[list2.size()];
            for (int i12 = 0; i12 < list2.size(); i12++) {
                iArr[i12] = ((Integer) list2.get(i12)).intValue();
            }
            this.machines[i11].allowedRecipes = iArr;
        }
        List<Object> listAsList5 = MiniJson.asList(mapAsMap.get("coils"));
        this.coils = new CoilDef[listAsList5.size()];
        int i13 = 0;
        while (i13 < listAsList5.size()) {
            Map<String, Object> mapAsMap8 = MiniJson.asMap(listAsList5.get(i13));
            CoilDef coilDef = new CoilDef();
            coilDef.tier = MiniJson.asInt(mapAsMap8.get("tier"), i13);
            coilDef.bonusSpeed = MiniJson.asDouble(mapAsMap8.get("bonusSpeed"), 1.0d);
            String str12 = str11;
            Map<String, Object> mapAsMap9 = MiniJson.asMap(mapAsMap8.get(str12));
            coilDef.costItems = new int[mapAsMap9.size()];
            coilDef.costQtys = new double[mapAsMap9.size()];
            int i14 = 0;
            for (Map.Entry<String, Object> entry2 : mapAsMap9.entrySet()) {
                coilDef.costItems[i14] = this.itemMap.get(entry2.getKey()).intValue();
                coilDef.costQtys[i14] = MiniJson.asDouble(entry2.getValue(), 1.0d);
                i14++;
            }
            this.coils[i13] = coilDef;
            i13++;
            str11 = str12;
        }
        List<Object> listAsList6 = MiniJson.asList(mapAsMap.get("quests"));
        this.quests = new QuestDef[listAsList6.size()];
        this.questClaimed = new boolean[listAsList6.size()];
        this.questMap.clear();
        for (int i15 = 0; i15 < listAsList6.size(); i15++) {
            Map<String, Object> mapAsMap10 = MiniJson.asMap(listAsList6.get(i15));
            QuestDef questDef = new QuestDef();
            questDef.id = MiniJson.asStr(mapAsMap10.get("id"), "");
            questDef.ch = MiniJson.asStr(mapAsMap10.get("ch"), "ch_steam");
            questDef.tier = MiniJson.asInt(mapAsMap10.get("tier"), 0);
            Map<String, Object> mapAsMap11 = MiniJson.asMap(mapAsMap10.get("req"));
            questDef.reqItems = new int[mapAsMap11.size()];
            questDef.reqQtys = new double[mapAsMap11.size()];
            int i16 = 0;
            for (Map.Entry<String, Object> entry3 : mapAsMap11.entrySet()) {
                questDef.reqItems[i16] = this.itemMap.get(entry3.getKey()).intValue();
                questDef.reqQtys[i16] = MiniJson.asDouble(entry3.getValue(), 1.0d);
                i16++;
            }
            List<Object> listAsList7 = MiniJson.asList(mapAsMap10.get("reqMach"));
            ArrayList arrayList = new ArrayList();
            Iterator<Object> it4 = listAsList7.iterator();
            while (it4.hasNext()) {
                Integer num2 = this.machineMap.get(MiniJson.asStr(it4.next(), ""));
                if (num2 != null) {
                    arrayList.add(num2);
                }
            }
            questDef.reqMachIndices = new int[arrayList.size()];
            for (int i17 = 0; i17 < arrayList.size(); i17++) {
                questDef.reqMachIndices[i17] = ((Integer) arrayList.get(i17)).intValue();
            }
            Map<String, Object> mapAsMap12 = MiniJson.asMap(mapAsMap10.get("reqSpec"));
            questDef.reqCoil = MiniJson.asInt(mapAsMap12.get("coil"), 0);
            questDef.reqWater = MiniJson.asInt(mapAsMap12.get("water"), 0);
            questDef.reqBee = MiniJson.asInt(mapAsMap12.get("bee"), 0);
            questDef.reqCrop = MiniJson.asInt(mapAsMap12.get("crop"), 0);
            questDef.reqGf = MiniJson.asInt(mapAsMap12.get("gf"), 0);
            questDef.reqEoh = MiniJson.asInt(mapAsMap12.get("eoh"), 0);
            Map<String, Object> mapAsMap13 = MiniJson.asMap(mapAsMap10.get("reward"));
            questDef.rewItems = new int[mapAsMap13.size()];
            questDef.rewQtys = new double[mapAsMap13.size()];
            int i18 = 0;
            for (Map.Entry<String, Object> entry4 : mapAsMap13.entrySet()) {
                questDef.rewItems[i18] = this.itemMap.get(entry4.getKey()).intValue();
                questDef.rewQtys[i18] = MiniJson.asDouble(entry4.getValue(), 1.0d);
                i18++;
            }
            this.quests[i15] = questDef;
            this.questMap.put(questDef.id, Integer.valueOf(i15));
        }
        for (int i19 = 0; i19 < listAsList6.size(); i19++) {
            List<Object> listAsList8 = MiniJson.asList(MiniJson.asMap(listAsList6.get(i19)).get("deps"));
            ArrayList arrayList2 = new ArrayList();
            Iterator<Object> it5 = listAsList8.iterator();
            while (it5.hasNext()) {
                Integer num3 = this.questMap.get(MiniJson.asStr(it5.next(), ""));
                if (num3 != null) {
                    arrayList2.add(num3);
                }
            }
            this.quests[i19].depIndices = new int[arrayList2.size()];
            for (int i20 = 0; i20 < arrayList2.size(); i20++) {
                this.quests[i19].depIndices[i20] = ((Integer) arrayList2.get(i20)).intValue();
            }
        }
    }

    public void resetNewGame() {
        synchronized (this.lock) {
            Arrays.fill(this.stock, 0.0d);
            Arrays.fill(this.totalProduced, 0.0d);
            Arrays.fill(this.prodRate, 0.0d);
            Arrays.fill(this.consRate, 0.0d);
            Arrays.fill(this.netRate, 0.0d);
            Arrays.fill(this.voidOverflow, false);
            this.nodes.clear();
            this.nextNodeId = 1;
            this.zoneSize = new int[]{12, 12, 12, 12};
            this.currentTier = 0;
            this.coilTier = 0;
            Arrays.fill(this.waterTuned, false);
            this.beeTier = 0;
            this.cropGene = 1;
            this.godforgeLvl = 0;
            this.eohComp = 1;
            this.eohDil = 1;
            this.eohStab = 1;
            this.astralArray = 0;
            Arrays.fill(this.questClaimed, false);
            this.stargateBuilt = false;
            this.tutorialDone = false;
            this.storageBonusMult = 1.0d;
            this.playSeconds = 0.0d;
            this.paused = false;
            setVoid("water", true);
            setVoid("steam", true);
            setVoid("air", true);
            addStock("bronze", 48.0d);
            addStock("iron", 36.0d);
            addStock("copper", 24.0d);
            addStock("tin", 12.0d);
            addStock("coal", 40.0d);
            addStock("wood", 40.0d);
            addStock("water", 2000.0d);
            addStock("sticky_resin", 16.0d);
            placeNodeInternal(0, 1, 1, "ore_drill", "r_pump_water", 0);
            placeNodeInternal(0, 2, 1, "coal_boiler", "r_boil_coal", 0);
            placeNodeInternal(0, 3, 1, "ore_drill", "r_mine_basic", 0);
            placeNodeInternal(0, 4, 1, "steam_furnace", "r_smelt_basic", 0);
            placeNodeInternal(0, 1, 3, "coke_oven", "r_coke_coal", 0);
            placeNodeInternal(0, 3, 3, "crop_field", "r_crop_rubber", 0);
            recomputeWallsharing();
        }
    }

    private void setVoid(String str, boolean z) {
        Integer num = this.itemMap.get(str);
        if (num != null) {
            this.voidOverflow[num.intValue()] = z;
        }
    }

    private void addStock(String str, double d) {
        Integer num = this.itemMap.get(str);
        if (num != null) {
            double[] dArr = this.stock;
            int iIntValue = num.intValue();
            dArr[iIntValue] = dArr[iIntValue] + d;
            double[] dArr2 = this.totalProduced;
            int iIntValue2 = num.intValue();
            dArr2[iIntValue2] = dArr2[iIntValue2] + d;
        }
    }

    private PlacedNode placeNodeInternal(int i, int i2, int i3, String str, String str2, int i4) {
        int iIntValue;
        PlacedNode placedNode = new PlacedNode();
        int i5 = this.nextNodeId;
        this.nextNodeId = i5 + 1;
        placedNode.id = i5;
        placedNode.zone = i;
        placedNode.x = i2;
        placedNode.y = i3;
        placedNode.machineIdx = this.machineMap.get(str).intValue();
        if (str2 == null || !this.recipeMap.containsKey(str2)) {
            iIntValue = this.machines[placedNode.machineIdx].allowedRecipes.length > 0 ? this.machines[placedNode.machineIdx].allowedRecipes[0] : -1;
        } else {
            iIntValue = this.recipeMap.get(str2).intValue();
        }
        placedNode.recipeIdx = iIntValue;
        placedNode.voltageTier = Math.max(this.machines[placedNode.machineIdx].minTier, i4);
        placedNode.parallelCores = 0;
        placedNode.stackCount = 1;
        placedNode.enabled = true;
        this.nodes.add(placedNode);
        return placedNode;
    }

    public double getStorageCap(int i) {
        return (this.itemFluid[i] ? 100000.0d : 5000.0d) * Math.pow(2.4d, Math.max(0, this.currentTier)) * this.storageBonusMult;
    }

    private boolean isRectFree(int i, int i2, int i3, int i4, int i5, int i6) {
        int i7;
        int i8;
        int i9 = this.zoneSize[i];
        if (i2 < 0 || i3 < 0 || (i7 = i4 + i2) > i9 || (i8 = i5 + i3) > i9) {
            return false;
        }
        for (int i10 = 0; i10 < this.nodes.size(); i10++) {
            PlacedNode placedNode = this.nodes.get(i10);
            if (placedNode.zone == i && placedNode.id != i6) {
                MachineDef machineDef = this.machines[placedNode.machineIdx];
                if (i2 < placedNode.x + machineDef.w && i7 > placedNode.x && i3 < placedNode.y + machineDef.h && i8 > placedNode.y) {
                    return false;
                }
            }
        }
        return true;
    }

    private boolean canAfford(int[] iArr, double[] dArr, double d) {
        for (int i = 0; i < iArr.length; i++) {
            if (this.stock[iArr[i]] + 1.0E-6d < dArr[i] * d) {
                return false;
            }
        }
        return true;
    }

    private void spend(int[] iArr, double[] dArr, double d) {
        for (int i = 0; i < iArr.length; i++) {
            double[] dArr2 = this.stock;
            int i2 = iArr[i];
            dArr2[i2] = Math.max(0.0d, dArr2[i2] - (dArr[i] * d));
        }
    }

    public void recomputeWallsharing() {
        int size = this.nodes.size();
        for (int i = 0; i < size; i++) {
            PlacedNode placedNode = this.nodes.get(i);
            placedNode.wallshareSpeed = 1.0d;
            placedNode.wallshareEnergy = 1.0d;
            MachineDef machineDef = this.machines[placedNode.machineIdx];
            boolean z = false;
            boolean z2 = false;
            for (int i2 = 0; i2 < size; i2++) {
                if (i != i2) {
                    PlacedNode placedNode2 = this.nodes.get(i2);
                    if (placedNode2.zone == placedNode.zone) {
                        MachineDef machineDef2 = this.machines[placedNode2.machineIdx];
                        boolean z3 = (placedNode.x + machineDef.w == placedNode2.x || placedNode2.x + machineDef2.w == placedNode.x) && placedNode.y < placedNode2.y + machineDef2.h && placedNode.y + machineDef.h > placedNode2.y;
                        boolean z4 = (placedNode.y + machineDef.h == placedNode2.y || placedNode2.y + machineDef2.h == placedNode.y) && placedNode.x < placedNode2.x + machineDef2.w && placedNode.x + machineDef.w > placedNode2.x;
                        if (z3 || z4) {
                            if (placedNode.machineIdx == placedNode2.machineIdx || (machineDef.isMulti && machineDef2.isMulti)) {
                                z = true;
                            }
                            if ("eoh".equals(machineDef.id) && "gtnl_eoh_injector".equals(machineDef2.id)) {
                                z2 = true;
                            }
                        }
                    }
                }
            }
            if (z) {
                placedNode.wallshareSpeed *= 1.15d;
                placedNode.wallshareEnergy *= 0.9d;
            }
            if (z2) {
                placedNode.wallshareSpeed *= 1.45d;
            }
        }
    }

    private double getSpecialMult(MachineDef machineDef, RecipeDef recipeDef) {
        double d;
        int iCharAt;
        if ("ebf".equals(machineDef.id) || "gtnl_mega_ebf".equals(machineDef.id)) {
            d = this.coils[Math.min(this.coilTier, this.coils.length - 1)].bonusSpeed * 1.0d;
        } else {
            d = 1.0d;
        }
        if ("water_plant".equals(machineDef.id) && recipeDef.id.startsWith("r_water_g") && (iCharAt = recipeDef.id.charAt(recipeDef.id.length() - 1) - '1') >= 0 && iCharAt < 8 && this.waterTuned[iCharAt]) {
            d *= 3.0d;
        }
        if ("apiary".equals(machineDef.id) || "alveary".equals(machineDef.id)) {
            d *= (this.beeTier * 1.0d) + 1.0d;
        }
        if ("crop_field".equals(machineDef.id) || "gtnl_eden_garden".equals(machineDef.id)) {
            d *= ((this.cropGene - 1) * 0.15d) + 1.0d;
        }
        if ("godforge".equals(machineDef.id)) {
            d *= (this.godforgeLvl * 0.85d) + 1.0d;
        }
        if (!"eoh".equals(machineDef.id)) {
            return d;
        }
        return d * (((this.eohComp - 1) * 0.35d) + 1.0d) * (((this.eohDil - 1) * 0.45d) + 1.0d) * Math.min(1.0d, ((this.eohStab - 1) * 0.07d) + 0.45d) * ((this.astralArray * 2.5d) + 1.0d);
    }

    
    
    
    // Reconstructed from the original DEX instruction flow, not a substitute engine.
    public void tick(double dt) {
        if (dt <= 0) return;
        long start = System.nanoTime();
        synchronized (lock) {
            if (paused) return;
            playSeconds += dt;
            Arrays.fill(tempProd, 0.0);
            Arrays.fill(tempCons, 0.0);
            int size = nodes.size();
            double[] rates = new double[size], euNeed = new double[size], steamNeed = new double[size];
            boolean[] generators = new boolean[size];
            double steamDemandSum = 0, steamSupplySum = 0, euSupplySum = 0, euDemandSum = 0;
            for (int j = 0; j < size; j++) {
                PlacedNode n = nodes.get(j);
                n.cyclesPerSec = n.euFlow = n.steamFlow = 0.0;
                n.bottleneckItem = -1;
                if (!n.enabled) { n.status = ST_PAUSED; continue; }
                if (n.recipeIdx < 0 || n.recipeIdx >= recipes.length) { n.status = ST_IDLE; continue; }
                MachineDef m = machines[n.machineIdx];
                RecipeDef r = recipes[n.recipeIdx];
                if (r.coilReq > coilTier && ("ebf".equals(m.id) || "gtnl_mega_ebf".equals(m.id))) {
                    n.status = ST_LOW_COIL; continue;
                }
                if (r.tier > n.voltageTier && (m.minTier != 0 || r.tier > m.maxTier || r.steam <= 0.0)) {
                    n.status = ST_LOW_VOLT; continue;
                }
                int oc = Math.max(0, n.voltageTier - Math.max(1, r.tier));
                if (r.eu <= 0.0) oc = Math.max(0, n.voltageTier - r.tier);
                oc = Math.min(oc, 6);
                double speedOC = Math.pow(m.perfectOC ? 4.0 : 2.0, oc);
                double euOC = Math.pow(4.0, oc);
                double parallel = m.parallelBase * (n.parallelCores * 2.0 + 1.0) * n.stackCount;
                double cps = m.speedMult * parallel * speedOC * n.wallshareSpeed * getSpecialMult(m,r) / r.dur;
                rates[j] = cps;
                if (r.eu < 0.0 || r.steam < 0.0) {
                    generators[j] = true;
                    int bottleneck = -1;
                    double ratio = 1.0;
                    for (int k = 0; k < r.inItems.length; k++) {
                        int item = r.inItems[k];
                        double need = r.inQtys[k] * cps * dt;
                        if (need > 0.0 && stock[item] < need) {
                            double fraction = stock[item] / need;
                            if (fraction < ratio) { ratio = fraction; bottleneck = item; }
                        }
                    }
                    double actual = cps * ratio;
                    if (actual <= 1.0E-12) {
                        n.status = ST_NO_INPUT; n.bottleneckItem = bottleneck; continue;
                    }
                    applyRecipe(r,actual,dt);
                    if (r.eu < 0.0) {
                        double supply = -r.eu * parallel * Math.pow(2.0,Math.min(oc,4)) * ratio;
                        euSupplySum += supply; n.euFlow = supply;
                    }
                    if (r.steam < 0.0) {
                        double supply = -r.steam * parallel * m.speedMult * ratio;
                        steamSupplySum += supply; n.steamFlow = supply;
                    }
                    n.cyclesPerSec = actual;
                    n.status = ratio < .999 ? ST_NO_INPUT : ST_RUNNING;
                    if (ratio < .999) n.bottleneckItem = bottleneck;
                    n.progress = (n.progress + actual * dt) % 1.0;
                } else {
                    n.status = ST_RUNNING;
                    double eu = r.eu > 0.0 ?
                        ("water_plant".equals(m.id) && r.id.startsWith("r_water_g") ? .7 : 1.0)
                        * r.eu * euOC * (n.parallelCores * .65 + 1.0) * n.stackCount * m.energyDiscount * n.wallshareEnergy : 0.0;
                    double steam = 0.0;
                    if (r.steam > 0.0 && n.voltageTier <= 1) {
                        steam = r.steam * Math.sqrt(parallel) * m.energyDiscount;
                        eu = 0.0;
                    }
                    euNeed[j] = eu; steamNeed[j] = steam;
                    euDemandSum += eu; steamDemandSum += steam;
                }
            }
            Integer steamItem = itemMap.get("steam");
            if (steamItem != null && stock[steamItem] > 1.0 && steamDemandSum > steamSupplySum) {
                steamSupplySum += Math.min(steamDemandSum - steamSupplySum, stock[steamItem] / Math.max(dt,0.1));
            }
            euSupply = euSupplySum; euDemand = euDemandSum;
            euScale = euDemandSum <= 1.0E-9 ? 1.0 : Math.min(1.0,euSupplySum/euDemandSum);
            steamSupply = steamSupplySum; steamDemand = steamDemandSum;
            steamScale = steamDemandSum <= 1.0E-9 ? 1.0 : Math.min(1.0,steamSupplySum/steamDemandSum);
            Integer[] order = new Integer[size];
            for (int j = 0; j < size; j++) order[j] = j;
            Arrays.sort(order, this::m7lambda$tick$0$comgtnhstargateSimulationEngine);
            for (int j : order) {
                if (generators[j]) continue;
                PlacedNode n = nodes.get(j);
                if (n.status == ST_PAUSED || n.status == ST_IDLE || n.status == ST_LOW_COIL || n.status == ST_LOW_VOLT) continue;
                RecipeDef r = recipes[n.recipeIdx];
                double gridRatio = euNeed[j] > 0.0 ? Math.min(1.0,euScale) : 1.0;
                if (steamNeed[j] > 0.0) gridRatio = Math.min(gridRatio,steamScale);
                double cps = rates[j] * gridRatio;
                if (cps <= 1.0E-12) { n.status = ST_LOW_POWER; continue; }
                double inputRatio = 1.0, outputRatio = 1.0;
                int inputBottleneck = -1, outputBottleneck = -1;
                for (int k = 0; k < r.inItems.length; k++) {
                    int item = r.inItems[k];
                    double required = r.inQtys[k] * cps * dt;
                    if (required > 0.0 && stock[item] < required) {
                        double fraction = stock[item] / required;
                        if (fraction < inputRatio) { inputRatio = fraction; inputBottleneck = item; }
                    }
                }
                for (int k = 0; k < r.outItems.length; k++) {
                    int item = r.outItems[k];
                    if (voidOverflow[item]) continue;
                    double remaining = Math.max(0.0,getStorageCap(item) - stock[item]);
                    double amount = r.outQtys[k] * cps * dt;
                    if (amount > 0.0 && remaining < amount) {
                        double fraction = remaining / amount;
                        if (fraction < outputRatio) { outputRatio = fraction; outputBottleneck = item; }
                    }
                }
                double ratio = Math.min(inputRatio,outputRatio);
                double actual = cps * ratio;
                if (actual > 1.0E-12) {
                    applyRecipe(r, actual, dt);
                    if (steamNeed[j] > 0.0 && steamItem != null) {
                        stock[steamItem] = Math.max(0.0, stock[steamItem] - steamNeed[j] * ratio * dt);
                        tempCons[steamItem] += steamNeed[j] * ratio;
                    }
                }
                n.cyclesPerSec = actual;
                n.euFlow = -euNeed[j] * gridRatio * ratio;
                n.steamFlow = -steamNeed[j] * gridRatio * ratio;
                n.progress = (n.progress + Math.min(actual * dt,.99)) % 1.0;
                if (outputRatio < .05) { n.status = ST_OUTPUT_FULL; n.bottleneckItem = outputBottleneck; }
                else if (inputRatio < .98) { n.status = ST_NO_INPUT; n.bottleneckItem = inputBottleneck; }
                else if (gridRatio < .98) n.status = ST_LOW_POWER;
                else n.status = ST_RUNNING;
            }
            for (int j = 0; j < numItems; j++) {
                prodRate[j] = tempProd[j]; consRate[j] = tempCons[j];
                netRate[j] = tempProd[j] - tempCons[j];
                if (stock[j] > .5 && itemTier[j] > currentTier) currentTier = itemTier[j];
            }
            Integer gate = itemMap.get("stargate");
            if (gate != null && stock[gate] >= 1.0) stargateBuilt = true;
            lastTickMicros = (System.nanoTime() - start) / 1000.0;
        }
    }

    private void applyRecipe(RecipeDef r, double actual, double dt) {
        for (int k = 0; k < r.inItems.length; k++) {
            int item = r.inItems[k];
            double rate = r.inQtys[k] * actual;
            stock[item] = Math.max(0.0,stock[item] - rate * dt);
            tempCons[item] += rate;
        }
        for (int k = 0; k < r.outItems.length; k++) {
            int item = r.outItems[k];
            double rate = r.outQtys[k] * actual, amount = rate * dt;
            stock[item] = Math.min(getStorageCap(item),stock[item] + amount);
            totalProduced[item] += amount;
            tempProd[item] += rate;
        }
    }

    /* renamed from: lambda$tick$0$com-gtnh-stargate-SimulationEngine, reason: not valid java name */
    /* synthetic */ int m7lambda$tick$0$comgtnhstargateSimulationEngine(Integer num, Integer num2) {
        int i = this.nodes.get(num.intValue()).recipeIdx;
        int i2 = this.nodes.get(num2.intValue()).recipeIdx;
        return Integer.compare(i >= 0 ? this.recipes[i].tier : 99, i2 >= 0 ? this.recipes[i2].tier : 99);
    }

    public void simulateOffline(double d) {
        double dMin = Math.min(86400.0d, Math.max(0.0d, d));
        if (dMin < 5.0d) {
            return;
        }
        double d2 = 0.0d;
        for (double d3 : this.totalProduced) {
            d2 += d3;
        }
        int iMin = Math.min(180, Math.max(10, (int) (dMin / 10.0d)));
        double d4 = dMin / iMin;
        for (int i = 0; i < iMin; i++) {
            tick(d4);
        }
        double d5 = 0.0d;
        for (double d6 : this.totalProduced) {
            d5 += d6;
        }
        this.lastOfflineSeconds = dMin;
        this.lastOfflineItemsGained = (int) Math.min(2.147483647E9d, Math.max(0.0d, d5 - d2));
    }

    public String placeMachine(int i, int i2, int i3, String str, String str2, int i4) {
        synchronized (this.lock) {
            if (i < 0 || i >= 4) {
                return err("无效车间");
            }
            Integer num = this.machineMap.get(str);
            if (num == null) {
                return err("未知机器");
            }
            MachineDef machineDef = this.machines[num.intValue()];
            if (!isRectFree(i, i2, i3, machineDef.w, machineDef.h, -1)) {
                return err("该网格位置空间不足或已被占用");
            }
            if (!canAfford(machineDef.costItems, machineDef.costQtys, 1.0d)) {
                return err("建造材料不足");
            }
            spend(machineDef.costItems, machineDef.costQtys, 1.0d);
            PlacedNode placedNodePlaceNodeInternal = placeNodeInternal(i, i2, i3, str, str2, Math.max(machineDef.minTier, Math.min(machineDef.maxTier, Math.max(i4, machineDef.minTier))));
            recomputeWallsharing();
            return ok("已部署 " + machineDef.name + " (#" + placedNodePlaceNodeInternal.id + ")", placedNodePlaceNodeInternal.id);
        }
    }

    public String moveNode(int i, int i2, int i3) {
        synchronized (this.lock) {
            PlacedNode placedNodeFindNode = findNode(i);
            if (placedNodeFindNode == null) {
                return err("机器不存在");
            }
            MachineDef machineDef = this.machines[placedNodeFindNode.machineIdx];
            if (!isRectFree(placedNodeFindNode.zone, i2, i3, machineDef.w, machineDef.h, placedNodeFindNode.id)) {
                return err("目标格子被占用或越界");
            }
            placedNodeFindNode.x = i2;
            placedNodeFindNode.y = i3;
            recomputeWallsharing();
            return ok("已移动 " + machineDef.name, placedNodeFindNode.id);
        }
    }

    public String removeNode(int i) {
        synchronized (this.lock) {
            PlacedNode placedNodeFindNode = findNode(i);
            if (placedNodeFindNode == null) {
                return err("机器不存在");
            }
            MachineDef machineDef = this.machines[placedNodeFindNode.machineIdx];
            for (int i2 = 0; i2 < machineDef.costItems.length; i2++) {
                double[] dArr = this.stock;
                int i3 = machineDef.costItems[i2];
                dArr[i3] = dArr[i3] + (machineDef.costQtys[i2] * placedNodeFindNode.stackCount);
            }
            Integer num = this.itemMap.get("parallel_core");
            if (num != null && placedNodeFindNode.parallelCores > 0) {
                double[] dArr2 = this.stock;
                int iIntValue = num.intValue();
                dArr2[iIntValue] = dArr2[iIntValue] + placedNodeFindNode.parallelCores;
            }
            this.nodes.remove(placedNodeFindNode);
            recomputeWallsharing();
            return ok("已拆除 " + machineDef.name + "（100% 返还建材）", 0);
        }
    }

    public String setRecipe(int i, String str) {
        synchronized (this.lock) {
            PlacedNode placedNodeFindNode = findNode(i);
            if (placedNodeFindNode == null) {
                return err("机器不存在");
            }
            Integer num = this.recipeMap.get(str);
            if (num == null) {
                return err("未知配方");
            }
            placedNodeFindNode.recipeIdx = num.intValue();
            return ok("已切换配方：" + this.recipes[num.intValue()].name, placedNodeFindNode.id);
        }
    }

    public String toggleNode(int i) {
        synchronized (this.lock) {
            PlacedNode placedNodeFindNode = findNode(i);
            if (placedNodeFindNode == null) {
                return err("机器不存在");
            }
            placedNodeFindNode.enabled = !placedNodeFindNode.enabled;
            return ok(placedNodeFindNode.enabled ? "已启动" : "已暂停", placedNodeFindNode.id);
        }
    }

    public String upgradeVoltage(int i) {
        synchronized (this.lock) {
            PlacedNode placedNodeFindNode = findNode(i);
            if (placedNodeFindNode == null) {
                return err("机器不存在");
            }
            if (placedNodeFindNode.voltageTier >= this.machines[placedNodeFindNode.machineIdx].maxTier) {
                return err("已达该机器最高电压阶");
            }
            int i2 = placedNodeFindNode.voltageTier + 1;
            String strTierCircuitId = tierCircuitId(i2);
            Integer num = this.itemMap.get(strTierCircuitId);
            if (num != null && this.stock[num.intValue()] < 2.0d) {
                return err("升压至 " + i2 + " 阶需要 2 个 " + strTierCircuitId);
            }
            if (num != null) {
                double[] dArr = this.stock;
                int iIntValue = num.intValue();
                dArr[iIntValue] = dArr[iIntValue] - 2.0d;
            }
            placedNodeFindNode.voltageTier = i2;
            return ok("电压等级已提升", placedNodeFindNode.id);
        }
    }

    public String addParallelCore(int i) {
        synchronized (this.lock) {
            PlacedNode placedNodeFindNode = findNode(i);
            if (placedNodeFindNode == null) {
                return err("机器不存在");
            }
            if (placedNodeFindNode.parallelCores >= 16) {
                return err("并行核心插槽已满 (16/16)");
            }
            Integer num = this.itemMap.get("parallel_core");
            if (num != null && this.stock[num.intValue()] >= 1.0d) {
                double[] dArr = this.stock;
                int iIntValue = num.intValue();
                dArr[iIntValue] = dArr[iIntValue] - 1.0d;
                placedNodeFindNode.parallelCores++;
                return ok("已安装并行控制核心 (" + placedNodeFindNode.parallelCores + "/16)", placedNodeFindNode.id);
            }
            return err("需要 1 个 GTNL 并行控制核心");
        }
    }

    public String addStackCopy(int i) {
        synchronized (this.lock) {
            PlacedNode placedNodeFindNode = findNode(i);
            if (placedNodeFindNode == null) {
                return err("机器不存在");
            }
            if (placedNodeFindNode.stackCount >= 64) {
                return err("单格堆叠上限 64 台");
            }
            MachineDef machineDef = this.machines[placedNodeFindNode.machineIdx];
            if (!canAfford(machineDef.costItems, machineDef.costQtys, 1.0d)) {
                return err("材料不足，无法扩建同型机组");
            }
            spend(machineDef.costItems, machineDef.costQtys, 1.0d);
            placedNodeFindNode.stackCount++;
            return ok("机组扩容至 ×" + placedNodeFindNode.stackCount, placedNodeFindNode.id);
        }
    }

    public String replaceMachine(int i, String str) {
        int i2;
        synchronized (this.lock) {
            PlacedNode placedNodeFindNode = findNode(i);
            if (placedNodeFindNode == null) {
                return err("机器不存在");
            }
            Integer num = this.machineMap.get(str);
            if (num == null) {
                return err("目标替换机器不存在");
            }
            MachineDef machineDef = this.machines[placedNodeFindNode.machineIdx];
            MachineDef machineDef2 = this.machines[num.intValue()];
            if (machineDef2.replacesIdx != machineDef.idx) {
                return err("该机器不在结构替换链中");
            }
            int i3 = -1;
            int[][] iArr = {new int[]{0, 0}, new int[]{-1, 0}, new int[]{0, -1}, new int[]{-1, -1}, new int[]{1, 0}, new int[]{0, 1}};
            int i4 = 0;
            while (true) {
                if (i4 >= 6) {
                    i2 = -1;
                    break;
                }
                int[] iArr2 = iArr[i4];
                int i5 = i4;
                if (isRectFree(placedNodeFindNode.zone, iArr2[0] + placedNodeFindNode.x, iArr2[1] + placedNodeFindNode.y, machineDef2.w, machineDef2.h, placedNodeFindNode.id)) {
                    i3 = placedNodeFindNode.x + iArr2[0];
                    i2 = placedNodeFindNode.y + iArr2[1];
                    break;
                }
                i4 = i5 + 1;
            }
            if (i3 < 0) {
                return err("周围格子不足以容纳新结构 (" + machineDef2.w + "×" + machineDef2.h + ")，请先腾出相邻空位");
            }
            for (int i6 = 0; i6 < machineDef.costItems.length; i6++) {
                double[] dArr = this.stock;
                int i7 = machineDef.costItems[i6];
                dArr[i7] = dArr[i7] + machineDef.costQtys[i6];
            }
            if (!canAfford(machineDef2.costItems, machineDef2.costQtys, 1.0d)) {
                for (int i8 = 0; i8 < machineDef.costItems.length; i8++) {
                    double[] dArr2 = this.stock;
                    int i9 = machineDef.costItems[i8];
                    dArr2[i9] = dArr2[i9] - machineDef.costQtys[i8];
                }
                return err("结构替换材料不足");
            }
            spend(machineDef2.costItems, machineDef2.costQtys, 1.0d);
            placedNodeFindNode.machineIdx = num.intValue();
            placedNodeFindNode.x = i3;
            placedNodeFindNode.y = i2;
            placedNodeFindNode.voltageTier = Math.max(placedNodeFindNode.voltageTier, machineDef2.minTier);
            int[] iArr3 = machineDef2.allowedRecipes;
            int length = iArr3.length;
            int i10 = 0;
            while (true) {
                if (i10 < length) {
                    if (iArr3[i10] == placedNodeFindNode.recipeIdx) {
                        break;
                    }
                    i10++;
                } else if (machineDef2.allowedRecipes.length > 0) {
                    placedNodeFindNode.recipeIdx = machineDef2.allowedRecipes[0];
                }
            }
            recomputeWallsharing();
            return ok("结构替换完成: " + machineDef.name + " → " + machineDef2.name, placedNodeFindNode.id);
        }
    }

    public String toggleVoid(String str) {
        synchronized (this.lock) {
            Integer num = this.itemMap.get(str);
            if (num == null) {
                return err("未知物品");
            }
            this.voidOverflow[num.intValue()] = !this.voidOverflow[num.intValue()];
            return ok(this.voidOverflow[num.intValue()] ? "已开启溢流销毁阀（防堵线）" : "已关闭溢流销毁阀", 0);
        }
    }

    public String expandZone(int i) {
        synchronized (this.lock) {
            if (i < 0 || i >= 4) {
                return err("无效车间");
            }
            if (this.zoneSize[i] >= 20) {
                return err("该车间已扩至最大 20×20");
            }
            Integer num = this.itemMap.get("steel");
            double d = (this.zoneSize[i] - 11) * 24.0d;
            if (this.stock[num.intValue()] < d) {
                return err("扩建车间需要 " + ((int) d) + " 钢锭");
            }
            double[] dArr = this.stock;
            int iIntValue = num.intValue();
            dArr[iIntValue] = dArr[iIntValue] - d;
            int[] iArr = this.zoneSize;
            int i2 = iArr[i] + 2;
            iArr[i] = i2;
            return ok("车间已扩建至 " + i2 + "×" + i2, 0);
        }
    }

    
    // Reconstructed string switch from DEX. Costs and messages match v1.3.0.
    public String upgradeSpecial(String key, int index) {
        synchronized(lock) {
            switch(key) {
                case "coil": {
                    if (coilTier >= coils.length - 1) return err("线圈已升至最高级");
                    CoilDef c = coils[coilTier+1];
                    if (!canAfford(c.costItems,c.costQtys,1.0)) return err("升级线圈材料不足");
                    spend(c.costItems,c.costQtys,1.0);
                    return ok("电高炉线圈已升级",++coilTier);
                }
                case "water": {
                    if(index<0||index>=8) return err("无效水线级别");
                    if(waterTuned[index]) return err("该级净化单元已调谐");
                    int grade=index+1;
                    Integer it=itemMap.get("water_g"+grade);
                    if(it==null||stock[it]<400) return err("需先产出 400L 该级超纯水方可完成调谐");
                    stock[it]-=400; waterTuned[index]=true;
                    return ok("超纯水 G"+grade+" 调谐完成，产出 x3",index);
                }
                case "bee": {
                    if(beeTier>=5) return err("育蜂基因已达顶级");
                    int honey=itemMap.get("honey"),frame=itemMap.get("frenzy_frame");
                    double h=Math.pow(2.0,beeTier)*16.0,f=beeTier>=1?beeTier*2:0;
                    if(stock[honey]<h||(f>0&&stock[frame]<f)) return err("需要 "+(int)h+" 蜂蜜"+(f>0?" + "+(int)f+" 狂热蜂框":""));
                    stock[honey]-=h;
                    if(f>0)stock[frame]-=f;
                    beeTier++;
                    return ok("养蜂基因升至 Lv."+beeTier+"（全蜂房 ×"+(beeTier+1)+"）",beeTier);
                }
                case "crop": {
                    if(cropGene>=31) return err("作物基因已满 31/31/31");
                    int oil=itemMap.get("seed_oil");double cost=(cropGene*.4+1.0)*200.0;
                    if(stock[oil]<cost) return err("杂交选育需要 "+(int)cost+"L 种子油");
                    stock[oil]-=cost; cropGene=Math.min(31,cropGene+5);
                    return ok("CropsNH 基因培育至 "+cropGene+"/"+cropGene+"/"+cropGene,cropGene);
                }
                case "godforge": {
                    if(godforgeLvl>=5) return err("神之锻炉升级树已全部点亮 (END)");
                    int shard=itemMap.get("graviton_shard");double cost=Math.pow(2.0,godforgeLvl)*16.0;
                    if(stock[shard]<cost) return err("需要 "+(int)cost+" 引力子碎片");
                    stock[shard]-=cost;++godforgeLvl;
                    return ok("神之锻炉升级点亮 Lv."+godforgeLvl+(godforgeLvl==5?" [END 达成!]":""),godforgeLvl);
                }
                case "eoh_comp": case "eoh_dil": case "eoh_stab": {
                    int level=key.equals("eoh_comp")?eohComp:key.equals("eoh_dil")?eohDil:eohStab;
                    if(level>=9) return err("该力场发生器已满 9 级");
                    int spacetime=itemMap.get("spacetime");double cost=level*300;
                    if(stock[spacetime]<cost) return err("需要 "+(int)cost+"L 时空流体");
                    stock[spacetime]-=cost;
                    if(key.equals("eoh_comp"))eohComp++; else if(key.equals("eoh_dil"))eohDil++;else eohStab++;
                    return ok("鸿蒙之眼升级至 "+eohComp+"/"+eohDil+"/"+eohStab,level+1);
                }
                case "astral": {
                    if(astralArray>=8) return err("星辰阵列已达上限");
                    int uni=itemMap.get("universium");double cost=(astralArray+1)*300;
                    if(stock[uni]<cost) return err("安装星辰阵列需要 "+(int)cost+"L 宇宙素");
                    stock[uni]-=cost;++astralArray;
                    return ok("星辰阵列已扩建至 x"+astralArray,astralArray);
                }
                case "storage": {
                    int steel=itemMap.get("steel");double cost=storageBonusMult*30.0;
                    if(stock[steel]<cost)return err("扩容 ME 磁盘需要 "+(int)cost+" 钢锭");
                    stock[steel]-=cost;storageBonusMult*=4.0;
                    return ok("ME 仓储容量已扩容 x4",0);
                }
                default:return err("未知升级项");
            }
        }
    }

    
    private boolean hasMachineOrUpgrade(int target) {
        for (PlacedNode n : nodes) {
            int idx=n.machineIdx;
            if (idx==target) return true;
            for (int i=0; i<6 && idx>=0 && idx<machines.length; i++) {
                int previous=machines[idx].replacesIdx;
                if (previous==target) return true;
                if (previous<0 || previous==idx) break;
                idx=previous;
            }
        }
        return false;
    }

    private int countTunedWater() {
        int i = 0;
        int i2 = 0;
        while (true) {
            boolean[] zArr = this.waterTuned;
            if (i >= zArr.length) {
                return i2;
            }
            if (zArr[i]) {
                i2++;
            }
            i++;
        }
    }

    private String checkQuestError(int i) {
        QuestDef questDef = this.quests[i];
        if (questDef.depIndices != null) {
            for (int i2 : questDef.depIndices) {
                if (i2 >= 0) {
                    boolean[] zArr = this.questClaimed;
                    if (i2 < zArr.length && !zArr[i2]) {
                        return "请先领取前置任务奖励";
                    }
                }
            }
        }
        for (int i3 = 0; i3 < questDef.reqItems.length; i3++) {
            if (this.totalProduced[questDef.reqItems[i3]] + 1.0E-6d < questDef.reqQtys[i3]) {
                return "物品产出目标尚未达成";
            }
        }
        if (questDef.reqMachIndices != null) {
            for (int i4 : questDef.reqMachIndices) {
                if (!hasMachineOrUpgrade(i4)) {
                    return "尚未部署需求机器：" + this.machines[i4].name;
                }
            }
        }
        if (questDef.reqCoil > 0 && this.coilTier < questDef.reqCoil) {
            return "电高炉线圈等级不足";
        }
        if (questDef.reqWater > 0 && countTunedWater() < questDef.reqWater) {
            return "超纯水线已调谐级数不足";
        }
        if (questDef.reqBee > 0 && this.beeTier < questDef.reqBee) {
            return "养蜂基因等级不足";
        }
        if (questDef.reqCrop > 0 && this.cropGene < questDef.reqCrop) {
            return "CropsNH 作物基因不足";
        }
        if (questDef.reqGf > 0 && this.godforgeLvl < questDef.reqGf) {
            return "神之锻炉等级不足";
        }
        if (questDef.reqEoh <= 0 || this.eohComp + this.eohDil + this.eohStab >= questDef.reqEoh) {
            return null;
        }
        return "鸿蒙之眼三重力场总等级不足";
    }

    public String claimQuest(int i) {
        synchronized (this.lock) {
            if (i >= 0) {
                if (i < this.quests.length) {
                    if (this.questClaimed[i]) {
                        return err("奖励已领取");
                    }
                    String strCheckQuestError = checkQuestError(i);
                    if (strCheckQuestError != null) {
                        return err(strCheckQuestError);
                    }
                    QuestDef questDef = this.quests[i];
                    this.questClaimed[i] = true;
                    for (int i2 = 0; i2 < questDef.rewItems.length; i2++) {
                        double[] dArr = this.stock;
                        int i3 = questDef.rewItems[i2];
                        dArr[i3] = dArr[i3] + questDef.rewQtys[i2];
                        double[] dArr2 = this.totalProduced;
                        int i4 = questDef.rewItems[i2];
                        dArr2[i4] = dArr2[i4] + questDef.rewQtys[i2];
                    }
                    if (questDef.tier > this.currentTier) {
                        this.currentTier = questDef.tier;
                    }
                    return ok("任务完成，已发放补给", i);
                }
            }
            return err("无效任务");
        }
    }

    public String claimChapterQuests(String str) {
        synchronized (this.lock) {
            int i = 0;
            boolean z = true;
            while (z) {
                z = false;
                for (int i2 = 0; i2 < this.quests.length; i2++) {
                    if (!this.questClaimed[i2] && ((str == null || str.isEmpty() || str.equals(this.quests[i2].ch)) && checkQuestError(i2) == null)) {
                        QuestDef questDef = this.quests[i2];
                        this.questClaimed[i2] = true;
                        for (int i3 = 0; i3 < questDef.rewItems.length; i3++) {
                            double[] dArr = this.stock;
                            int i4 = questDef.rewItems[i3];
                            dArr[i4] = dArr[i4] + questDef.rewQtys[i3];
                            double[] dArr2 = this.totalProduced;
                            int i5 = questDef.rewItems[i3];
                            dArr2[i5] = dArr2[i5] + questDef.rewQtys[i3];
                        }
                        if (questDef.tier > this.currentTier) {
                            this.currentTier = questDef.tier;
                        }
                        i++;
                        z = true;
                    }
                }
            }
            if (i == 0) {
                return err("当前章节暂无可领取任务");
            }
            return ok("已批量领取 " + i + " 项任务补给", i);
        }
    }

    private PlacedNode findNode(int i) {
        for (int i2 = 0; i2 < this.nodes.size(); i2++) {
            if (this.nodes.get(i2).id == i) {
                return this.nodes.get(i2);
            }
        }
        return null;
    }

    private String tierCircuitId(int i) {
        return new String[]{"circ_lv", "circ_lv", "circ_lv", "circ_mv", "circ_hv", "circ_ev", "circ_iv", "circ_luv", "circ_zpm", "circ_uv", "circ_uhv", "circ_uev", "circ_uiv", "circ_umv", "circ_uxv", "circ_max"}[Math.max(0, Math.min(15, i))];
    }

    private String ok(String str, int i) {
        return "{\"ok\":true,\"msg\":\"" + MiniJson.escape(str) + "\",\"id\":" + i + "}";
    }

    private String err(String str) {
        return "{\"ok\":false,\"msg\":\"" + MiniJson.escape(str) + "\"}";
    }

    public String getSnapshotJson() {
        String string;
        synchronized (this.lock) {
            StringBuilder sb = new StringBuilder(8192);
            sb.append("{\"tier\":");
            sb.append(this.currentTier);
            sb.append(",\"coil\":");
            sb.append(this.coilTier);
            sb.append(",\"bee\":");
            sb.append(this.beeTier);
            sb.append(",\"crop\":");
            sb.append(this.cropGene);
            sb.append(",\"gf\":");
            sb.append(this.godforgeLvl);
            sb.append(",\"eoh\":[");
            sb.append(this.eohComp);
            sb.append(',');
            sb.append(this.eohDil);
            sb.append(',');
            sb.append(this.eohStab);
            sb.append(',');
            sb.append(this.astralArray);
            sb.append(']');
            sb.append(",\"storMult\":");
            sb.append(this.storageBonusMult);
            sb.append(",\"euSup\":");
            sb.append(round2(this.euSupply));
            sb.append(",\"euDem\":");
            sb.append(round2(this.euDemand));
            sb.append(",\"euScale\":");
            sb.append(round3(this.euScale));
            sb.append(",\"stSup\":");
            sb.append(round2(this.steamSupply));
            sb.append(",\"stDem\":");
            sb.append(round2(this.steamDemand));
            sb.append(",\"stScale\":");
            sb.append(round3(this.steamScale));
            sb.append(",\"playSec\":");
            sb.append((long) this.playSeconds);
            sb.append(",\"tickUs\":");
            sb.append(round2(this.lastTickMicros));
            sb.append(",\"sg\":");
            sb.append(this.stargateBuilt);
            sb.append(",\"tut\":");
            sb.append(this.tutorialDone);
            sb.append(",\"paused\":");
            sb.append(this.paused);
            sb.append(",\"offSec\":");
            sb.append((long) this.lastOfflineSeconds);
            sb.append(",\"offGain\":");
            sb.append(this.lastOfflineItemsGained);
            sb.append(",\"zSz\":[");
            for (int i = 0; i < 4; i++) {
                if (i > 0) {
                    sb.append(',');
                }
                sb.append(this.zoneSize[i]);
            }
            sb.append("],\"wTuned\":[");
            int i2 = 0;
            while (true) {
                char c = '1';
                if (i2 >= 8) {
                    break;
                }
                if (i2 > 0) {
                    sb.append(',');
                }
                if (!this.waterTuned[i2]) {
                    c = '0';
                }
                sb.append(c);
                i2++;
            }
            sb.append("],\"qDone\":[");
            for (int i3 = 0; i3 < this.questClaimed.length; i3++) {
                if (i3 > 0) {
                    sb.append(',');
                }
                sb.append(this.questClaimed[i3] ? '1' : '0');
            }
            sb.append("],\"items\":[");
            boolean z = true;
            for (int i4 = 0; i4 < this.numItems; i4++) {
                if (this.stock[i4] > 1.0E-4d || this.totalProduced[i4] > 1.0E-4d || Math.abs(this.netRate[i4]) > 1.0E-5d || this.prodRate[i4] > 1.0E-5d || this.consRate[i4] > 1.0E-5d || this.voidOverflow[i4]) {
                    if (!z) {
                        sb.append(',');
                    }
                    sb.append('[');
                    sb.append(i4);
                    sb.append(',');
                    sb.append(round2(this.stock[i4]));
                    sb.append(',');
                    sb.append(round2(this.netRate[i4]));
                    sb.append(',');
                    sb.append(round2(this.prodRate[i4]));
                    sb.append(',');
                    sb.append(round2(this.consRate[i4]));
                    sb.append(',');
                    sb.append(round2(this.totalProduced[i4]));
                    sb.append(',');
                    sb.append(this.voidOverflow[i4] ? '1' : '0');
                    sb.append(',');
                    sb.append(round2(getStorageCap(i4)));
                    sb.append(']');
                    z = false;
                }
            }
            sb.append("],\"nodes\":[");
            for (int i5 = 0; i5 < this.nodes.size(); i5++) {
                if (i5 > 0) {
                    sb.append(',');
                }
                PlacedNode placedNode = this.nodes.get(i5);
                sb.append('[');
                sb.append(placedNode.id);
                sb.append(',');
                sb.append(placedNode.zone);
                sb.append(',');
                sb.append(placedNode.x);
                sb.append(',');
                sb.append(placedNode.y);
                sb.append(',');
                sb.append(placedNode.machineIdx);
                sb.append(',');
                sb.append(placedNode.recipeIdx);
                sb.append(',');
                sb.append(placedNode.voltageTier);
                sb.append(',');
                sb.append(placedNode.parallelCores);
                sb.append(',');
                sb.append(placedNode.stackCount);
                sb.append(',');
                sb.append(placedNode.enabled ? '1' : '0');
                sb.append(',');
                sb.append(placedNode.status);
                sb.append(',');
                sb.append(placedNode.bottleneckItem);
                sb.append(',');
                sb.append(round3(placedNode.cyclesPerSec));
                sb.append(',');
                sb.append(round2(placedNode.euFlow));
                sb.append(',');
                sb.append(placedNode.wallshareSpeed > 1.01d ? '1' : '0');
                sb.append(',');
                sb.append(round2(placedNode.progress));
                sb.append(']');
            }
            sb.append("]}");
            string = sb.toString();
        }
        return string;
    }

    public void clearOfflineNotice() {
        synchronized (this.lock) {
            this.lastOfflineSeconds = 0.0d;
            this.lastOfflineItemsGained = 0;
        }
    }

    public String exportSaveJson() {
        String string;
        synchronized (this.lock) {
            this.lastSaveEpochMs = System.currentTimeMillis();
            StringBuilder sb = new StringBuilder(8192);
            sb.append("{\"v\":2,\"ts\":");
            sb.append(this.lastSaveEpochMs);
            sb.append(",\"play\":");
            sb.append(round2(this.playSeconds));
            sb.append(",\"tier\":");
            sb.append(this.currentTier);
            sb.append(",\"coil\":");
            sb.append(this.coilTier);
            sb.append(",\"bee\":");
            sb.append(this.beeTier);
            sb.append(",\"crop\":");
            sb.append(this.cropGene);
            sb.append(",\"gf\":");
            sb.append(this.godforgeLvl);
            sb.append(",\"eoh\":[");
            sb.append(this.eohComp);
            sb.append(',');
            sb.append(this.eohDil);
            sb.append(',');
            sb.append(this.eohStab);
            sb.append(',');
            sb.append(this.astralArray);
            sb.append(']');
            sb.append(",\"stor\":");
            sb.append(this.storageBonusMult);
            sb.append(",\"tut\":");
            sb.append(this.tutorialDone);
            sb.append(",\"nextId\":");
            sb.append(this.nextNodeId);
            sb.append(",\"zSz\":[");
            sb.append(this.zoneSize[0]);
            sb.append(',');
            boolean z = true;
            sb.append(this.zoneSize[1]);
            sb.append(',');
            sb.append(this.zoneSize[2]);
            sb.append(',');
            sb.append(this.zoneSize[3]);
            sb.append(']');
            sb.append(",\"wt\":[");
            for (int i = 0; i < 8; i++) {
                if (i > 0) {
                    sb.append(',');
                }
                sb.append(this.waterTuned[i] ? '1' : '0');
            }
            sb.append("],\"qdIds\":[");
            int i2 = 0;
            boolean z2 = true;
            while (true) {
                boolean[] zArr = this.questClaimed;
                if (i2 >= zArr.length) {
                    break;
                }
                if (zArr[i2]) {
                    if (!z2) {
                        sb.append(',');
                    }
                    sb.append('\"');
                    sb.append(this.quests[i2].id);
                    sb.append('\"');
                    z2 = false;
                }
                i2++;
            }
            sb.append("],\"st\":{");
            boolean z3 = true;
            for (int i3 = 0; i3 < this.numItems; i3++) {
                if (this.stock[i3] > 1.0E-4d) {
                    if (!z3) {
                        sb.append(',');
                    }
                    sb.append('\"');
                    sb.append(this.itemIds[i3]);
                    sb.append("\":");
                    sb.append(round2(this.stock[i3]));
                    z3 = false;
                }
            }
            sb.append("},\"tp\":{");
            boolean z4 = true;
            for (int i4 = 0; i4 < this.numItems; i4++) {
                if (this.totalProduced[i4] > 1.0E-4d) {
                    if (!z4) {
                        sb.append(',');
                    }
                    sb.append('\"');
                    sb.append(this.itemIds[i4]);
                    sb.append("\":");
                    sb.append(round2(this.totalProduced[i4]));
                    z4 = false;
                }
            }
            sb.append("},\"vf\":[");
            for (int i5 = 0; i5 < this.numItems; i5++) {
                if (this.voidOverflow[i5]) {
                    if (!z) {
                        sb.append(',');
                    }
                    sb.append('\"');
                    sb.append(this.itemIds[i5]);
                    sb.append('\"');
                    z = false;
                }
            }
            sb.append("],\"nd\":[");
            for (int i6 = 0; i6 < this.nodes.size(); i6++) {
                if (i6 > 0) {
                    sb.append(',');
                }
                PlacedNode placedNode = this.nodes.get(i6);
                sb.append("{\"id\":");
                sb.append(placedNode.id);
                sb.append(",\"z\":");
                sb.append(placedNode.zone);
                sb.append(",\"x\":");
                sb.append(placedNode.x);
                sb.append(",\"y\":");
                sb.append(placedNode.y);
                sb.append(",\"m\":\"");
                sb.append(this.machines[placedNode.machineIdx].id);
                sb.append('\"');
                sb.append(",\"r\":\"");
                sb.append(placedNode.recipeIdx >= 0 ? this.recipes[placedNode.recipeIdx].id : "");
                sb.append('\"');
                sb.append(",\"vt\":");
                sb.append(placedNode.voltageTier);
                sb.append(",\"pc\":");
                sb.append(placedNode.parallelCores);
                sb.append(",\"sc\":");
                sb.append(placedNode.stackCount);
                sb.append(",\"en\":");
                sb.append(placedNode.enabled);
                sb.append('}');
            }
            sb.append("]}");
            string = sb.toString();
        }
        return string;
    }

    public boolean importSaveJson(String str, boolean z) {
        int iIntValue;
        try {
            Map<String, Object> mapAsMap = MiniJson.asMap(MiniJson.parse(str));
            if (!mapAsMap.isEmpty() && mapAsMap.containsKey("nd")) {
                synchronized (this.lock) {
                    Arrays.fill(this.stock, 0.0d);
                    Arrays.fill(this.totalProduced, 0.0d);
                    Arrays.fill(this.voidOverflow, false);
                    Arrays.fill(this.questClaimed, false);
                    this.nodes.clear();
                    this.playSeconds = MiniJson.asDouble(mapAsMap.get("play"), 0.0d);
                    this.currentTier = MiniJson.asInt(mapAsMap.get("tier"), 0);
                    this.coilTier = Math.max(0, Math.min(this.coils.length - 1, MiniJson.asInt(mapAsMap.get("coil"), 0)));
                    this.beeTier = MiniJson.asInt(mapAsMap.get("bee"), 0);
                    this.cropGene = Math.max(1, Math.min(31, MiniJson.asInt(mapAsMap.get("crop"), 1)));
                    this.godforgeLvl = MiniJson.asInt(mapAsMap.get("gf"), 0);
                    List<Object> listAsList = MiniJson.asList(mapAsMap.get("eoh"));
                    if (listAsList.size() >= 4) {
                        this.eohComp = Math.max(1, MiniJson.asInt(listAsList.get(0), 1));
                        this.eohDil = Math.max(1, MiniJson.asInt(listAsList.get(1), 1));
                        this.eohStab = Math.max(1, MiniJson.asInt(listAsList.get(2), 1));
                        this.astralArray = Math.max(0, MiniJson.asInt(listAsList.get(3), 0));
                    }
                    this.storageBonusMult = Math.max(1.0d, MiniJson.asDouble(mapAsMap.get("stor"), 1.0d));
                    this.tutorialDone = MiniJson.asBool(mapAsMap.get("tut"), this.playSeconds > 60.0d);
                    this.nextNodeId = Math.max(1, MiniJson.asInt(mapAsMap.get("nextId"), 1));
                    List<Object> listAsList2 = MiniJson.asList(mapAsMap.get("zSz"));
                    for (int i = 0; i < Math.min(4, listAsList2.size()); i++) {
                        this.zoneSize[i] = Math.max(12, Math.min(20, MiniJson.asInt(listAsList2.get(i), 12)));
                    }
                    List<Object> listAsList3 = MiniJson.asList(mapAsMap.get("wt"));
                    for (int i2 = 0; i2 < Math.min(8, listAsList3.size()); i2++) {
                        this.waterTuned[i2] = MiniJson.asInt(listAsList3.get(i2), 0) != 0;
                    }
                    List<Object> listAsList4 = MiniJson.asList(mapAsMap.get("qdIds"));
                    if (!listAsList4.isEmpty()) {
                        Iterator<Object> it = listAsList4.iterator();
                        while (it.hasNext()) {
                            Integer num = this.questMap.get(MiniJson.asStr(it.next(), ""));
                            if (num != null) {
                                this.questClaimed[num.intValue()] = true;
                            }
                        }
                    } else {
                        List<Object> listAsList5 = MiniJson.asList(mapAsMap.get("qd"));
                        for (int i3 = 0; i3 < Math.min(this.questClaimed.length, listAsList5.size()); i3++) {
                            this.questClaimed[i3] = MiniJson.asInt(listAsList5.get(i3), 0) != 0;
                        }
                    }
                    for (Map.Entry<String, Object> entry : MiniJson.asMap(mapAsMap.get("st")).entrySet()) {
                        Integer num2 = this.itemMap.get(entry.getKey());
                        if (num2 != null) {
                            this.stock[num2.intValue()] = Math.max(0.0d, MiniJson.asDouble(entry.getValue(), 0.0d));
                        }
                    }
                    for (Map.Entry<String, Object> entry2 : MiniJson.asMap(mapAsMap.get("tp")).entrySet()) {
                        Integer num3 = this.itemMap.get(entry2.getKey());
                        if (num3 != null) {
                            this.totalProduced[num3.intValue()] = Math.max(0.0d, MiniJson.asDouble(entry2.getValue(), 0.0d));
                        }
                    }
                    Iterator<Object> it2 = MiniJson.asList(mapAsMap.get("vf")).iterator();
                    while (it2.hasNext()) {
                        Integer num4 = this.itemMap.get(MiniJson.asStr(it2.next(), ""));
                        if (num4 != null) {
                            this.voidOverflow[num4.intValue()] = true;
                        }
                    }
                    Iterator<Object> it3 = MiniJson.asList(mapAsMap.get("nd")).iterator();
                    while (it3.hasNext()) {
                        Map<String, Object> mapAsMap2 = MiniJson.asMap(it3.next());
                        Integer num5 = this.machineMap.get(MiniJson.asStr(mapAsMap2.get("m"), ""));
                        if (num5 != null) {
                            PlacedNode placedNode = new PlacedNode();
                            Object obj = mapAsMap2.get("id");
                            int i4 = this.nextNodeId;
                            this.nextNodeId = i4 + 1;
                            placedNode.id = MiniJson.asInt(obj, i4);
                            placedNode.zone = Math.max(0, Math.min(3, MiniJson.asInt(mapAsMap2.get("z"), 0)));
                            placedNode.x = MiniJson.asInt(mapAsMap2.get("x"), 0);
                            placedNode.y = MiniJson.asInt(mapAsMap2.get("y"), 0);
                            placedNode.machineIdx = num5.intValue();
                            Integer num6 = this.recipeMap.get(MiniJson.asStr(mapAsMap2.get("r"), ""));
                            if (num6 != null) {
                                iIntValue = num6.intValue();
                            } else {
                                iIntValue = this.machines[num5.intValue()].allowedRecipes.length > 0 ? this.machines[num5.intValue()].allowedRecipes[0] : -1;
                            }
                            placedNode.recipeIdx = iIntValue;
                            placedNode.voltageTier = MiniJson.asInt(mapAsMap2.get("vt"), this.machines[num5.intValue()].minTier);
                            placedNode.parallelCores = MiniJson.asInt(mapAsMap2.get("pc"), 0);
                            placedNode.stackCount = Math.max(1, MiniJson.asInt(mapAsMap2.get("sc"), 1));
                            placedNode.enabled = MiniJson.asBool(mapAsMap2.get("en"), true);
                            this.nodes.add(placedNode);
                            if (placedNode.id >= this.nextNodeId) {
                                this.nextNodeId = placedNode.id + 1;
                            }
                        }
                    }
                    recomputeWallsharing();
                    long jAsLong = MiniJson.asLong(mapAsMap.get("ts"), System.currentTimeMillis());
                    if (z) {
                        double dCurrentTimeMillis = (System.currentTimeMillis() - jAsLong) / 1000.0d;
                        if (dCurrentTimeMillis >= 20.0d) {
                            simulateOffline(dCurrentTimeMillis);
                        }
                    }
                }
                return true;
            }
        } catch (Throwable unused) {
        }
        return false;
    }

    private static double round2(double d) {
        if (Double.isFinite(d)) {
            return Math.abs(d) > 1.0E12d ? d : Math.round(d * 100.0d) / 100.0d;
        }
        return 0.0d;
    }

    private static double round3(double d) {
        if (Double.isFinite(d)) {
            return Math.abs(d) > 1.0E10d ? d : Math.round(d * 1000.0d) / 1000.0d;
        }
        return 0.0d;
    }
}
