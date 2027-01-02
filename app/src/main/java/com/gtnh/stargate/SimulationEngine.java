package com.gtnh.stargate;

import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Deque;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.StringJoiner;

/* loaded from: classes.dex */
public final class SimulationEngine {
    public static final int DEFAULT_GRID = 24;
    public static final int MAX_GRID = 40;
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
    public String[] tierCodes;
    public double[] totalProduced;
    public boolean[] voidOverflow;
    public Map<String, Integer> itemMap = new HashMap();
    public Map<String, Integer> machineMap = new HashMap();
    public Map<String, Integer> recipeMap = new HashMap();
    public Map<String, Integer> questMap = new HashMap();
    public int[] zoneSize = {DEFAULT_GRID, DEFAULT_GRID, DEFAULT_GRID, DEFAULT_GRID};
    public final List<PlacedNode> nodes = new ArrayList();
    public boolean[] machinePlaced;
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
    public int aeCpuLvl = 0;
    public int aeParLvl = 0;
    /** 可升级 AE2 合成缓存等级 (0..11 => 4k..16G，忠实 AE2 MegaCells；流体 1000 mB = 1 B) */
    public int aeCacheLvl = 0;
    public static final double[] AE_CACHE_CAPS = {
        4096.0, 16384.0, 65536.0, 262144.0, 1048576.0,
        4194304.0, 16777216.0, 67108864.0, 268435456.0, 1073741824.0,
        4294967296.0, 17179869184.0
    };
    public static final String[] AE_CACHE_LABELS = {"4k", "16k", "64k", "256k", "1M", "4M", "16M", "64M", "256M", "1G", "4G", "16G"};
    /** 独立受保护的 AE2 合成缓存池（与 stock[] 物理互斥，常驻普通机器绝不可消耗） */
    public double[] aeCache;
    private String pendingBuilds = "[]";
    private String zoneRegions = "[]";
    private double[] pendingNeedCache;
    private String pendingNeedKey = "";
    private boolean finalizingPending = false;
    private final Deque<String> pendingEvents = new ArrayDeque<>();
    private int nextPendingEventSeq = 1;
    private static final int MAX_PENDING_EVENTS = 12;
    public final Map<String, Integer> machineStock = new java.util.LinkedHashMap<>();

    private static String machKey(String mId, int tier) {
        return mId + "|" + tier;
    }

    public int getMachineStock(String mId, int tier) {
        return this.machineStock.getOrDefault(machKey(mId, tier), 0);
    }

    private static final int MACHINE_CAP = 9999;
    // Legacy units refund materials. Only paid variants return as upgraded models.
    private boolean canReturn(PlacedNode n,int take) {
        MachineDef m=machines[n.machineIdx];
        int normal=Math.min(take,n.stackCount-n.legacyCount);
        int paid=n.voltageTier>m.minTier?Math.min(n.paidVariants,normal):0;
        return getMachineStock(m.id,n.voltageTier)+paid<=MACHINE_CAP
            && getMachineStock(m.id,m.minTier)+normal-paid<=MACHINE_CAP;
    }

    private void addMachineStock(String mId, int tier, int delta) {
        String key = machKey(mId, tier);
        int next = this.machineStock.getOrDefault(key, 0) + delta;
        if (next <= 0) this.machineStock.remove(key);
        else this.machineStock.put(key, Math.min(MACHINE_CAP, next));
    }
    public double euSupply = 0.0d;
    public double euCapacity = 0.0d;
    public double euDemand = 0.0d;
    public double euNet = 0.0d;
    public double euScale = 1.0d;
    public double euBuffer = 0.0d;
    public double euBufferCap = 0.0d;
    public double euStorage = 0.0d;
    public double euStorageCap = 0.0d;
    public double euNodeBuf = 0.0d;
    public double euNodeCap = 0.0d;
    public int euStorCount = 0;
    public double euEtaSec = -1.0d;
    public double euAmpsSupply = 0.0d;
    public double euAmpsDemand = 0.0d;
    public double steamSupply = 0.0d;
    public double steamDemand = 0.0d;
    public double steamScale = 1.0d;
    public double playSeconds = 0.0d;
    public double lastTickMicros = 0.0d;
    public long lastSaveEpochMs = System.currentTimeMillis();
    public double lastOfflineSeconds = 0.0d;
    public int lastOfflineItemsGained = 0;
    public String lastOfflineDetailJson = "";
    public boolean paused = false;
    private final CraftingCPU processor = new CraftingCPU(this);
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
        public boolean generator;
        public int maxTier;
        public boolean steamOnly;
        public final Map<Integer,Double> legacyCost = new HashMap<>();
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
        public int orderItem = -1;
        public double target;
        public int paidVariants;
        public int legacyCount;
        public boolean batchOrder;
        public boolean cpu;
        public int parallelLimit;
        public int mode;
        public boolean continuousRods;
        public int priority = 1;
        public int maintenance = 1000;
        public int hatchTier = 0;
        /** 0=单能源仓(2A), 1=造价内置双能源仓(4A/+1级), 2=后装双能源仓(4A/+1级, 拆机/升压退仓) */
        public int dualHatch = 0;
        public boolean patternLock = false;
        public boolean oreAuto;
        public String oreStage="";
        public int oreKeep;
        public int oreActive=-1, oreCursor;
        double oreTime;
        public final java.util.Set<String> pullBlock=new java.util.LinkedHashSet<>();
        public final java.util.Set<String> pullAllow=new java.util.LinkedHashSet<>();
        public final java.util.Map<String, Double> minInputKeep=new java.util.LinkedHashMap<>();
        public final java.util.Set<String> prefRecipes=new java.util.LinkedHashSet<>();
        public final java.util.Set<String> banRecipes=new java.util.LinkedHashSet<>();
        /** 0=默认/优先中间品, 1=低功耗, 2=低成本, 3=高速度 */
        public int routePolicy = 0;
        /** 0=无, 1=库存, 2=本机电池电量%, 3=输出目标 */
        public int condType = 0;
        public int condItem = -1;
        public double condStart = 0.0d;
        public double condStop = 0.0d;
        public boolean condHold = false;
        /** M05 细分原因: 0无 1无料 2拉取受限 3输出堵塞 4配方不可用/被禁 5条件停机 6缺电 7线圈不足 8电压不足 9等待AE 10已达目标 11手动暂停 */
        public int waitReason = 0;
        public String recipeReason = "";
        /** E05 发电机燃料自动切换（默认关闭，旧档及核燃料默认手选） */
        public boolean fuelAuto = false;
        public final List<String> fuelOrder = new ArrayList<>();
        public final Map<String, Double> fuelKeep = new LinkedHashMap<>();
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
        public double ratedOutput;
        public double localEu = 0.0d;
        public double localEuCap = 0.0d;
        public int batLvl = 0;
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
        public String oreFeed, oreStage;
        public int circuit;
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
        public double[] outChances;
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
        this.tierCodes = new String[listAsList.size()];
        for (int i2 = 0; i2 < listAsList.size(); i2++) {
            Map<String, Object> tMap = MiniJson.asMap(listAsList.get(i2));
            this.tierVoltages[i2] = MiniJson.asDouble(tMap.get("eu"), 0.0d);
            this.tierCodes[i2] = MiniJson.asStr(tMap.get("code"), "T" + i2);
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
        this.aeCache = new double[i];
        this.pendingNeedCache = new double[i];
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
        this.machinePlaced = new boolean[listAsList3.size()];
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
            machineDef.generator = MiniJson.asBool(mapAsMap3.get("generator"), false);
            machineDef.isMulti = "multi".equals(MiniJson.asStr(mapAsMap3.get("kind"), "single"));
            machineDef.w = MiniJson.asInt(mapAsMap3.get("w"), 1);
            machineDef.h = MiniJson.asInt(mapAsMap3.get("h"), 1);
            machineDef.steamOnly = MiniJson.asBool(mapAsMap3.get("steamOnly"), false);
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
            for (Map.Entry<String,Object> old : MiniJson.asMap(mapAsMap3.get("legacyCost")).entrySet())
                machineDef.legacyCost.put(itemMap.get(old.getKey()), MiniJson.asDouble(old.getValue(),0));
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
            recipeDef.oreStage=MiniJson.asStr(mapAsMap5.get("oreStage"),"");
            recipeDef.oreFeed=MiniJson.asStr(mapAsMap5.get("oreFeed"),"");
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
            recipeDef.circuit = MiniJson.asInt(mapAsMap5.get("circuit"), -1);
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
            Map<String, Object> chanceMap = MiniJson.asMap(mapAsMap5.get("outChance"));
            recipeDef.outItems = new int[mapAsMap7.size()];
            recipeDef.outQtys = new double[mapAsMap7.size()];
            recipeDef.outChances = new double[mapAsMap7.size()];
            int i10 = 0;
            for (Iterator<Map.Entry<String, Object>> it2 = mapAsMap7.entrySet().iterator(); it2.hasNext(); it2 = it2) {
                Map.Entry<String, Object> next2 = it2.next();
                recipeDef.outItems[i10] = this.itemMap.get(next2.getKey()).intValue();
                recipeDef.outQtys[i10] = MiniJson.asDouble(next2.getValue(), 1.0d);
                double bps = chanceMap.containsKey(next2.getKey()) ? MiniJson.asDouble(chanceMap.get(next2.getKey()), 10000.0d) : 10000.0d;
                recipeDef.outChances[i10] = Math.max(0.0d, Math.min(1.0d, bps / 10000.0d));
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
            lastOfflineSeconds = lastOfflineItemsGained = 0;
            euDemand = euSupply = euCapacity = euNet = steamDemand = steamSupply = 0;
            euBuffer = euBufferCap = euStorage = euStorageCap = euNodeBuf = euNodeCap = euAmpsSupply = euAmpsDemand = 0;
            euStorCount = 0;
            euEtaSec = -1.0d;
            euScale = steamScale = 1;
            Arrays.fill(this.stock, 0.0d);
            Arrays.fill(this.totalProduced, 0.0d);
            Arrays.fill(this.prodRate, 0.0d);
            Arrays.fill(this.consRate, 0.0d);
            Arrays.fill(this.netRate, 0.0d);
            Arrays.fill(this.voidOverflow, false);
            processor.reset();
            this.nodes.clear();
            if (this.machinePlaced != null) Arrays.fill(this.machinePlaced, false);
            this.nextNodeId = 1;
            this.zoneSize = new int[]{DEFAULT_GRID, DEFAULT_GRID, DEFAULT_GRID, DEFAULT_GRID};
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
            this.aeCpuLvl = 0;
            this.aeParLvl = 0;
            this.aeCacheLvl = 0;
            if (this.aeCache != null) Arrays.fill(this.aeCache, 0.0d);
            if (this.pendingNeedCache != null) Arrays.fill(this.pendingNeedCache, 0.0d);
            this.pendingNeedKey = "";
            pendingBuilds="[]";
            zoneRegions="[]";
            this.pendingEvents.clear();
            this.nextPendingEventSeq = 1;
            this.machineStock.clear();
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
        placedNode.voltageTier = Math.max(this.machines[placedNode.machineIdx].minTier, i4);
        MachineDef pm = machines[placedNode.machineIdx];
        placedNode.dualHatch = (pm.isMulti && !isStorageMachine(pm) && placedNode.voltageTier >= 2 && placedNode.voltageTier < 11
            && placedNode.voltageTier == pm.minTier && hasBuiltinDualHatch(pm, placedNode.voltageTier)) ? 1 : 0;
        if (str2 == null || !this.recipeMap.containsKey(str2)) {
            iIntValue = defaultRecipe(pm, effectiveTier(placedNode));
        } else {
            iIntValue = this.recipeMap.get(str2).intValue();
        }
        placedNode.recipeIdx = iIntValue;
        placedNode.parallelCores = 0;
        placedNode.stackCount = 1;
        placedNode.enabled = true;
        this.nodes.add(placedNode);
        if (this.machinePlaced != null && placedNode.machineIdx >= 0 && placedNode.machineIdx < this.machinePlaced.length) {
            this.machinePlaced[placedNode.machineIdx] = true;
        }
        return placedNode;
    }

    public int getUnlockedCpus() {
        return CraftingCPU.CPU_TIERS[Math.max(0, Math.min(CraftingCPU.CPU_TIERS.length - 1, this.aeCpuLvl))];
    }

    public int getAeParallelMult() {
        return 8 << Math.max(0, Math.min(11, this.aeParLvl));
    }

    public double getAeCacheCap() {
        return AE_CACHE_CAPS[Math.max(0, Math.min(AE_CACHE_CAPS.length - 1, this.aeCacheLvl))];
    }

    /** AE2 字节换算：固体 1 件 = 1 B，流体 1000 mB = 1 B */
    public double cacheByteWeight(int idx) {
        return (idx >= 0 && idx < numItems && this.itemFluid[idx]) ? 0.001d : 1.0d;
    }

    public double getAeCacheUsed() {
        if (this.aeCache == null) return 0.0d;
        double sum = 0.0d;
        for (int i = 0; i < this.aeCache.length; i++) {
            if (this.aeCache[i] > 0.0d) sum += this.aeCache[i] * cacheByteWeight(i);
        }
        return sum;
    }

    public double totalAvail(int idx) {
        if (idx < 0 || idx >= numItems) return 0.0d;
        return this.stock[idx] + (this.aeCache != null ? this.aeCache[idx] : 0.0d);
    }

    /** 优先消耗自由库存，不足部分再从 aeCache 接力扣除（供 AE2 下单防误伤 pendingBuilds 锁料） */
    void consumeFreeFirst(int idx, double qty) {
        if (idx < 0 || idx >= numItems || qty <= 0.0d) return;
        double fromFree = Math.min(this.stock[idx], qty);
        this.stock[idx] = Math.max(0.0d, this.stock[idx] - fromFree);
        double rem = qty - fromFree;
        if (rem > 0.0d && this.aeCache != null && this.aeCache[idx] > 0.0d) {
            this.aeCache[idx] = Math.max(0.0d, this.aeCache[idx] - rem);
        }
    }

    private void spendWithCache(int idx, double qty) {
        if (idx < 0 || idx >= numItems || qty <= 0.0d) return;
        double rem = qty;
        if (this.aeCache != null && this.aeCache[idx] > 0.0d) {
            double fromCache = Math.min(this.aeCache[idx], rem);
            this.aeCache[idx] = Math.max(0.0d, this.aeCache[idx] - fromCache);
            rem -= fromCache;
        }
        if (rem > 0.0d) {
            this.stock[idx] = Math.max(0.0d, this.stock[idx] - rem);
        }
    }

    /** 将 AE2 补料/合成产物优先锁入独立合成缓存池（流体按 1000 mB = 1 B 计），溢出部分安全退回 ME 仓储 */
    double depositAeCache(int idx, double qty) {
        if (idx < 0 || idx >= numItems || qty <= 0.0d || this.aeCache == null) return 0.0d;
        double w = cacheByteWeight(idx);
        double freeBytes = Math.max(0.0d, getAeCacheCap() - getAeCacheUsed());
        double take = Math.min(qty, freeBytes / w);
        if (take > 1e-9d) {
            this.aeCache[idx] += take;
            return take;
        }
        return 0.0d;
    }

    private void rebuildPendingNeed() {
        if (pendingBuilds == null) pendingBuilds = "[]";
        if (pendingBuilds.equals(pendingNeedKey) && pendingNeedCache != null) return;
        pendingNeedKey = pendingBuilds;
        double[] need = new double[numItems];
        try {
            Object parsed = MiniJson.parse(pendingBuilds);
            if (parsed instanceof List) {
                for (Object o : (List<?>) parsed) {
                    Map<String, Object> b = MiniJson.asMap(o);
                    if (MiniJson.asBool(b.get("crafted"), false)) continue;
                    Map<String, Object> cost = MiniJson.asMap(b.get("cost"));
                    for (Map.Entry<String, Object> e : cost.entrySet()) {
                        Integer idx = itemMap.get(e.getKey());
                        double q = MiniJson.asDouble(e.getValue(), 0.0d);
                        if (idx != null && Double.isFinite(q) && q > 0.0d) need[idx] += q;
                    }
                }
            }
        } catch (RuntimeException ignored) {}
        pendingNeedCache = need;
    }

    /** 计算待建任务清单尚需迁入 AE2 合成缓存的物品缺口数量 */
    double pendingCacheDeficit(int idx) {
        if (idx < 0 || idx >= numItems || this.aeCache == null) return 0.0d;
        rebuildPendingNeed();
        return Math.max(0.0d, this.pendingNeedCache[idx] - this.aeCache[idx]);
    }

    private void recordPendingEvent(String kind, int mIdx, int tier, int count, int nodeId, String msg) {
        int seq = this.nextPendingEventSeq++;
        String ev = "[" + seq + ",\"" + MiniJson.escape(kind) + "\"," + mIdx + "," + tier + "," + count + "," + nodeId + ",\"" + MiniJson.escape(msg) + "\"]";
        this.pendingEvents.addLast(ev);
        while (this.pendingEvents.size() > MAX_PENDING_EVENTS) this.pendingEvents.removeFirst();
    }

    private String pendingEventsJson() {
        StringJoiner sj = new StringJoiner(",", "[", "]");
        for (String ev : this.pendingEvents) sj.add(ev);
        return sj.toString();
    }

    private static String encodePendingEntry(Map<String, Object> b) {
        StringBuilder sb = new StringBuilder(256);
        String kind = MiniJson.asStr(b.get("kind"), "place");
        int nodeId = MiniJson.asInt(b.get("nodeId"), 0);
        int count = Math.max(1, Math.min(64, MiniJson.asInt(b.get("count"), 1)));
        String mId = MiniJson.asStr(b.get("mId"), "");
        int tier = Math.max(0, MiniJson.asInt(b.get("tier"), 0));
        String rId = MiniJson.asStr(b.get("rId"), "");
        boolean autoCraft = !b.containsKey("autoCraft") || MiniJson.asBool(b.get("autoCraft"), true);
        boolean crafted = MiniJson.asBool(b.get("crafted"), false);
        boolean autoFailed = MiniJson.asBool(b.get("autoFailed"), false);
        boolean readyNotified = MiniJson.asBool(b.get("readyNotified"), false);
        String autoMsg = MiniJson.asStr(b.get("autoMsg"), "");
        sb.append("{\"kind\":\"").append(MiniJson.escape(kind)).append('"');
        sb.append(",\"nodeId\":").append(nodeId);
        sb.append(",\"count\":").append(count);
        sb.append(",\"mId\":\"").append(MiniJson.escape(mId)).append('"');
        sb.append(",\"tier\":").append(tier);
        sb.append(",\"rId\":\"").append(MiniJson.escape(rId)).append('"');
        sb.append(",\"cost\":{");
        Map<String, Object> cost = MiniJson.asMap(b.get("cost"));
        boolean firstC = true;
        for (Map.Entry<String, Object> e : cost.entrySet()) {
            double q = MiniJson.asDouble(e.getValue(), 0.0d);
            if (!Double.isFinite(q) || q <= 0.0d) continue;
            if (!firstC) sb.append(',');
            sb.append('"').append(MiniJson.escape(e.getKey())).append("\":").append(round2(q));
            firstC = false;
        }
        sb.append('}');
        if (b.get("cpu") != null) sb.append(",\"cpu\":").append(MiniJson.asInt(b.get("cpu"), 0));
        if (b.get("jobIds") instanceof List) {
            sb.append(",\"jobIds\":[");
            boolean firstJ = true;
            for (Object jo : (List<?>) b.get("jobIds")) {
                int jid = MiniJson.asInt(jo, -1);
                if (jid <= 0) continue;
                if (!firstJ) sb.append(',');
                sb.append(jid);
                firstJ = false;
            }
            sb.append(']');
        }
        sb.append(",\"autoCraft\":").append(autoCraft);
        sb.append(",\"crafted\":").append(crafted);
        sb.append(",\"autoFailed\":").append(autoFailed);
        sb.append(",\"readyNotified\":").append(readyNotified);
        if (!autoMsg.isEmpty()) sb.append(",\"autoMsg\":\"").append(MiniJson.escape(autoMsg)).append('"');
        sb.append('}');
        return sb.toString();
    }

    /** 引擎侧原子检查并自动完成已凑齐材料的待建机器/批量制造/堆叠任务，避免零件散留在 AE 缓存中 */
    void tryFinalizePendingBuilds() {
        if (this.finalizingPending) return;
        if (this.pendingBuilds == null || this.pendingBuilds.isEmpty() || "[]".equals(this.pendingBuilds.trim())) return;
        this.finalizingPending = true;
        try {
            Object parsed;
            try {
                parsed = MiniJson.parse(this.pendingBuilds);
            } catch (RuntimeException ex) {
                return;
            }
            if (!(parsed instanceof List)) return;
            List<?> rawList = (List<?>) parsed;
            if (rawList.isEmpty()) return;
            boolean changed = false;
            boolean consumed = false;
            List<Map<String, Object>> keep = new ArrayList<>(rawList.size());
            for (Object o : rawList) {
                Map<String, Object> src = MiniJson.asMap(o);
                if (src == null || src.isEmpty()) { changed = true; continue; }
                Map<String, Object> b = new java.util.LinkedHashMap<>(src);
                String mId = MiniJson.asStr(b.get("mId"), "");
                Integer mIdxObj = this.machineMap.get(mId);
                if (mIdxObj == null) { keep.add(b); continue; }
                MachineDef m = this.machines[mIdxObj];
                String kind = MiniJson.asStr(b.get("kind"), "place");
                int rawTier = MiniJson.asInt(b.get("tier"), m.minTier);
                int t = m.steamOnly ? m.minTier : rawTier;
                if (t < m.minTier || t > m.maxTier) { changed = true; continue; }
                int cnt = Math.max(1, Math.min(64, MiniJson.asInt(b.get("count"), 1)));
                int nodeId = MiniJson.asInt(b.get("nodeId"), 0);
                boolean autoCraft = !b.containsKey("autoCraft") || MiniJson.asBool(b.get("autoCraft"), true);
                boolean crafted = MiniJson.asBool(b.get("crafted"), false);
                String tCode = (this.tierCodes != null && t >= 0 && t < this.tierCodes.length) ? this.tierCodes[t] : "";

                if (crafted) {
                    if (getMachineStock(m.id, t) <= 0) {
                        changed = true;
                        continue;
                    }
                    keep.add(b);
                    continue;
                }
                if (!autoCraft) {
                    keep.add(b);
                    continue;
                }

                if ("craft".equals(kind)) {
                    if (canAffordMachine(m, t, cnt)) {
                        if (getMachineStock(m.id, t) + cnt > MACHINE_CAP) {
                            String msg = "机器库存已满 (9999)，腾出空间后自动合成";
                            if (!msg.equals(MiniJson.asStr(b.get("autoMsg"), ""))) {
                                b.put("autoMsg", msg);
                                changed = true;
                            }
                            keep.add(b);
                            continue;
                        }
                        if (buy(m, t, cnt)) {
                            addMachineStock(m.id, t, cnt);
                            recordPendingEvent("craft", mIdxObj, t, cnt, 0,
                                "AE2 自动完工：已合成 " + tCode + " " + m.name + " ×" + cnt + " 并存入机器库存");
                            changed = true;
                            consumed = true;
                            continue;
                        }
                    } else if (b.containsKey("autoMsg") || MiniJson.asBool(b.get("autoFailed"), false)) {
                        b.remove("autoMsg");
                        b.put("autoFailed", false);
                        changed = true;
                    }
                    keep.add(b);
                } else if ("place".equals(kind)) {
                    if (canAffordMachine(m, t, 1)) {
                        if (getMachineStock(m.id, t) + 1 > MACHINE_CAP) {
                            String msg = "机器库存已满 (9999)，腾出空间后自动合成";
                            if (!msg.equals(MiniJson.asStr(b.get("autoMsg"), ""))) {
                                b.put("autoMsg", msg);
                                changed = true;
                            }
                            keep.add(b);
                            continue;
                        }
                        if (buy(m, t, 1)) {
                            addMachineStock(m.id, t, 1);
                            b.put("crafted", true);
                            b.put("readyNotified", true);
                            b.put("autoFailed", false);
                            b.remove("autoMsg");
                            recordPendingEvent("place", mIdxObj, t, 1, 0,
                                "AE2 自动完工：" + tCode + " " + m.name + " 已合成入库，点击右上角「放置」即可部署");
                            changed = true;
                            consumed = true;
                            keep.add(b);
                            continue;
                        }
                    } else if (b.containsKey("autoMsg") || MiniJson.asBool(b.get("autoFailed"), false)) {
                        b.remove("autoMsg");
                        b.put("autoFailed", false);
                        changed = true;
                    }
                    keep.add(b);
                } else if ("stack".equals(kind)) {
                    PlacedNode target = findNode(nodeId);
                    boolean canStack = target != null && target.machineIdx == mIdxObj && target.voltageTier == t && (64 - target.stackCount >= cnt);
                    if (canStack) {
                        int held = getMachineStock(m.id, t);
                        int fromStock = Math.min(cnt, held);
                        int needBuy = cnt - fromStock;
                        boolean hatchOk = true;
                        if (target.dualHatch == 2) {
                            Integer hIdx = itemMap.get(powerPort(m, energyHatchIdForTier(t)));
                            hatchOk = hIdx != null && totalAvail(hIdx) + 1e-6 >= cnt;
                        }
                        if (!hatchOk) {
                            String msg = "双仓升压需额外 " + cnt + " 个同级" + (m.generator ? "动力仓" : "能源仓");
                            if (!msg.equals(MiniJson.asStr(b.get("autoMsg"), ""))) {
                                b.put("autoMsg", msg);
                                changed = true;
                            }
                            keep.add(b);
                            continue;
                        }
                        if (needBuy == 0 || canAffordMachine(m, t, needBuy)) {
                            String res = addStackCopy(nodeId, cnt);
                            if (res.contains("\"ok\":true")) {
                                recordPendingEvent("stack", mIdxObj, t, cnt, nodeId,
                                    "AE2 自动完工：已为 #" + nodeId + " " + m.name + " 堆叠 +" + cnt);
                                changed = true;
                                consumed = true;
                                continue;
                            }
                        } else if (b.containsKey("autoMsg") || MiniJson.asBool(b.get("autoFailed"), false)) {
                            b.remove("autoMsg");
                            b.put("autoFailed", false);
                            changed = true;
                        }
                        keep.add(b);
                    } else {
                        int missing = Math.max(0, cnt - getMachineStock(m.id, t));
                        if (missing == 0) {
                            changed = true;
                            continue;
                        }
                        if (canAffordMachine(m, t, missing)) {
                            if (getMachineStock(m.id, t) + missing > MACHINE_CAP) {
                                String msg = "机器库存已满 (9999)，腾出空间后自动合成";
                                if (!msg.equals(MiniJson.asStr(b.get("autoMsg"), ""))) {
                                    b.put("autoMsg", msg);
                                    changed = true;
                                }
                                keep.add(b);
                                continue;
                            }
                            if (buy(m, t, missing)) {
                                addMachineStock(m.id, t, missing);
                                recordPendingEvent("craft", mIdxObj, t, missing, 0,
                                    "AE2 自动完工：原设备已更换或满堆，已合成 " + tCode + " " + m.name + " ×" + missing + " 入库");
                                changed = true;
                                consumed = true;
                                continue;
                            }
                        }
                        keep.add(b);
                    }
                } else {
                    keep.add(b);
                }
            }
            if (changed) {
                StringJoiner sj = new StringJoiner(",", "[", "]");
                for (Map<String, Object> b : keep) sj.add(encodePendingEntry(b));
                this.pendingBuilds = sj.toString();
                this.pendingNeedKey = "";
                if (consumed) pullPendingIntoCache();
            }
        } finally {
            this.finalizingPending = false;
        }
    }

    /** 把 stock[] 中属于当前未完成待建任务的物资立即迁入受保护的 AE2 合成缓存，防普通机器偷料 */
    void pullPendingIntoCache() {
        if (this.aeCache == null) return;
        rebuildPendingNeed();
        double freeBytes = Math.max(0.0d, getAeCacheCap() - getAeCacheUsed());
        if (freeBytes <= 1e-6d) return;
        for (int i = 0; i < numItems && freeBytes > 1e-6d; i++) {
            double want = pendingNeedCache[i] - this.aeCache[i];
            if (want <= 1e-6d || this.stock[i] <= 1e-6d) continue;
            double w = cacheByteWeight(i);
            double move = Math.min(Math.min(want, this.stock[i]), freeBytes / w);
            this.stock[i] = Math.max(0.0d, this.stock[i] - move);
            this.aeCache[i] += move;
            freeBytes -= move * w;
        }
    }

    private String releaseAeCache(String itemId) {
        if (aeCache == null) return ok("合成缓存为空", 0);
        boolean all = itemId == null || itemId.isEmpty() || "*".equals(itemId);
        Integer idx = all ? null : itemMap.get(itemId);
        if (!all && idx == null) return err("未知物品");
        int count = 0, remaining = 0;
        for (int i = all ? 0 : idx; i < (all ? numItems : idx + 1); i++) {
            if (aeCache[i] <= 1e-9) continue;
            double room = Math.max(0, getStorageCap(i) - stock[i] - processor.reserved(i));
            double transfer = Math.min(room, aeCache[i]);
            if (transfer > 0) {
                stock[i] += transfer;
                aeCache[i] -= transfer;
                count++;
            }
            if (aeCache[i] > 1e-9) remaining++;
        }
        if (count == 0 && remaining > 0) return err("ME 仓位不足，物品仍在缓存中");
        if (count == 0) return all ? ok("合成缓存为空", 0) : err("该物品不在合成缓存中");
        return ok("已释放 " + count + " 种物品回 ME" +
            (remaining > 0 ? "，仓位不足，仍有 " + remaining + " 种留在缓存" : ""), all ? count : idx);
    }

    private String lockAeCache(String itemId, int qty) {
        Integer idx = itemMap.get(itemId);
        if (idx == null || qty <= 0) return err("物品或数量无效");
        double avail = this.stock[idx];
        if (avail <= 1e-9d) return err("ME 仓储暂无可用库存");
        double moved = depositAeCache(idx, Math.min(avail, qty));
        if (moved <= 1e-9d) return err("AE2 合成缓存已满，请先升级缓存容量");
        this.stock[idx] = Math.max(0.0d, this.stock[idx] - moved);
        String mTxt = this.itemFluid[idx] ? (Math.round(moved) / 1000.0d) + " B" : "×" + (long) Math.floor(moved);
        return ok("已锁定 " + itemIds[idx] + " " + mTxt + " 至 AE2 合成缓存", idx);
    }

    private static Map<String, Double> aeCacheCost(int nextLvl) {
        Map<String, Double> cost = new java.util.LinkedHashMap<>();
        switch (nextLvl) {
            case 1: cost.put("ae_storage_cell", 1.0); cost.put("ae_crafting_unit", 1.0); cost.put("certus_quartz", 8.0); cost.put("redstone", 16.0); break;
            case 2: cost.put("ae_storage_cell", 2.0); cost.put("ae_crafting_unit", 1.0); cost.put("ae_proc_calc", 2.0); cost.put("circ_mv", 2.0); break;
            case 3: cost.put("ae_storage_cell", 4.0); cost.put("ae_crafting_unit", 2.0); cost.put("ae_proc_eng", 2.0); cost.put("circ_hv", 2.0); break;
            case 4: cost.put("ae_storage_cell", 6.0); cost.put("ae_crafting_unit", 2.0); cost.put("ae_fluix_cable", 8.0); cost.put("circ_ev", 4.0); break;
            case 5: cost.put("ae_storage_cell", 8.0); cost.put("ae_crafting_unit", 4.0); cost.put("ae_proc_eng", 4.0); cost.put("circ_iv", 4.0); break;
            case 6: cost.put("ae_storage_cell", 12.0); cost.put("ae_crafting_unit", 4.0); cost.put("bat_luv", 1.0); cost.put("circ_luv", 4.0); break;
            case 7: cost.put("ae_storage_cell", 16.0); cost.put("ae_crafting_unit", 6.0); cost.put("bat_zpm", 1.0); cost.put("circ_zpm", 4.0); break;
            case 8: cost.put("ae_storage_cell", 24.0); cost.put("ae_crafting_unit", 8.0); cost.put("bat_uv", 1.0); cost.put("circ_uv", 4.0); break;
            case 9: cost.put("ae_storage_cell", 32.0); cost.put("ae_crafting_unit", 8.0); cost.put("bat_uhv", 1.0); cost.put("circ_uhv", 4.0); break;
            case 10: cost.put("ae_storage_cell", 48.0); cost.put("ae_crafting_unit", 12.0); cost.put("bat_uev", 1.0); cost.put("circ_uev", 4.0); break;
            case 11: cost.put("ae_storage_cell", 64.0); cost.put("ae_crafting_unit", 16.0); cost.put("bat_uiv", 1.0); cost.put("circ_uiv", 4.0); break;
            default: break;
        }
        return cost;
    }

    private static Map<String, Double> aeCpuCost(int nextLvl) {
        Map<String, Double> cost = new java.util.LinkedHashMap<>();
        switch (nextLvl) {
            case 1: cost.put("ae_crafting_unit", 2.0); cost.put("ae_proc_calc", 2.0); cost.put("ae_fluix_cable", 4.0); cost.put("circ_mv", 2.0); break;
            case 2: cost.put("ae_crafting_unit", 4.0); cost.put("ae_proc_calc", 4.0); cost.put("ae_proc_eng", 2.0); cost.put("circ_hv", 4.0); break;
            case 3: cost.put("ae_crafting_unit", 6.0); cost.put("ae_proc_eng", 4.0); cost.put("ae_fluix_cable", 8.0); cost.put("circ_ev", 4.0); break;
            case 4: cost.put("ae_crafting_unit", 8.0); cost.put("ae_proc_eng", 6.0); cost.put("rhodium_plated_palladium", 16.0); cost.put("circ_luv", 4.0); break;
            case 5: cost.put("ae_crafting_unit", 12.0); cost.put("ae_proc_eng", 8.0); cost.put("osmiridium", 16.0); cost.put("circ_zpm", 4.0); break;
            case 6: cost.put("ae_crafting_unit", 16.0); cost.put("ae_proc_eng", 12.0); cost.put("tritanium", 24.0); cost.put("circ_uv", 4.0); break;
            case 7: cost.put("ae_crafting_unit", 24.0); cost.put("ae_proc_eng", 16.0); cost.put("neutronium", 24.0); cost.put("circ_uhv", 4.0); break;
            case 8: cost.put("ae_crafting_unit", 32.0); cost.put("ae_proc_eng", 24.0); cost.put("infinity", 16.0); cost.put("circ_uev", 4.0); break;
            default: break;
        }
        return cost;
    }

    private static Map<String, Double> aeParallelCost(int nextLvl) {
        Map<String, Double> cost = new java.util.LinkedHashMap<>();
        switch (nextLvl) {
            case 1: cost.put("ae_proc_logic", 2.0); cost.put("ae_fluix_cable", 4.0); cost.put("fluix", 4.0); cost.put("circ_lv", 2.0); break;
            case 2: cost.put("ae_crafting_unit", 1.0); cost.put("ae_proc_logic", 2.0); cost.put("ae_proc_eng", 1.0); cost.put("circ_mv", 2.0); break;
            case 3: cost.put("ae_crafting_unit", 2.0); cost.put("ae_proc_eng", 2.0); cost.put("fluix", 8.0); cost.put("circ_hv", 2.0); break;
            case 4: cost.put("ae_crafting_unit", 3.0); cost.put("ae_proc_eng", 4.0); cost.put("ae_fluix_cable", 8.0); cost.put("circ_hv", 4.0); break;
            case 5: cost.put("ae_crafting_unit", 4.0); cost.put("ae_proc_eng", 6.0); cost.put("titanium_plate", 16.0); cost.put("circ_ev", 4.0); break;
            case 6: cost.put("ae_crafting_unit", 6.0); cost.put("ae_proc_eng", 8.0); cost.put("tungstensteel_plate", 24.0); cost.put("circ_iv", 4.0); break;
            case 7: cost.put("ae_crafting_unit", 8.0); cost.put("ae_proc_eng", 12.0); cost.put("rhodium_plated_palladium", 16.0); cost.put("circ_luv", 4.0); break;
            case 8: cost.put("ae_crafting_unit", 12.0); cost.put("ae_proc_eng", 16.0); cost.put("osmiridium", 16.0); cost.put("circ_zpm", 4.0); break;
            case 9: cost.put("ae_crafting_unit", 16.0); cost.put("ae_proc_eng", 24.0); cost.put("tritanium", 24.0); cost.put("circ_uv", 4.0); break;
            case 10: cost.put("ae_crafting_unit", 24.0); cost.put("ae_proc_eng", 32.0); cost.put("neutronium", 24.0); cost.put("circ_uhv", 4.0); break;
            case 11: cost.put("ae_crafting_unit", 32.0); cost.put("ae_proc_eng", 48.0); cost.put("infinity", 12.0); cost.put("circ_uev", 4.0); break;
            default: break;
        }
        return cost;
    }

    public double getStorageCap(int i) {
        return (this.itemFluid[i] ? 200000.0d : 5000.0d) * Math.pow(this.itemFluid[i] ? 2.6d : 2.4d, Math.max(0, this.currentTier)) * this.storageBonusMult;
    }

    private boolean isRectFree(int i, int i2, int i3, int i4, int i5, int i6) {
        int i7;
        int i8;
        int i9 = this.zoneSize[i];
        if (i2 < 0 || i3 < 0 || i2 >= i9 || i3 >= i9 || (i7 = i4 + i2) > i9 || (i8 = i5 + i3) > i9) {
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
            if (totalAvail(iArr[i]) + 1.0E-6d < dArr[i] * d) {
                return false;
            }
        }
        return true;
    }

    private void spend(int[] iArr, double[] dArr, double d) {
        for (int i = 0; i < iArr.length; i++) {
            spendWithCache(iArr[i], dArr[i] * d);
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
        if (recipeDef.coilReq > 0 || "ebf".equals(machineDef.id) || "gtnl_mega_ebf".equals(machineDef.id)) {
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

    
    
    
    boolean compatible(MachineDef m, int recipe) {
        for (int candidate : m.allowedRecipes) if (candidate == recipe) return true;
        return false;
    }

    boolean supports(MachineDef m, int tier, RecipeDef r) {
        if (tier < m.minTier || tier > m.maxTier) return false;
        if (tier < 2 && r.steam > 0 && r.eu >= 0) return true;
        return r.tier <= tier;
    }

    /** 多方块双能源仓 (2×2A = 4A) 等效提升 1 级电压运行配方，UEV+ 无线仓无限传电无需双仓 */
    int effectiveTier(PlacedNode n) {
        MachineDef m = machines[n.machineIdx];
        if (!m.isMulti || isStorageMachine(m) || n.voltageTier < 2 || n.voltageTier >= 11 || n.dualHatch <= 0) {
            return n.voltageTier;
        }
        return Math.min(m.maxTier, n.voltageTier + 1);
    }

    public static String energyHatchIdForTier(int tier) {
        switch (Math.max(2, Math.min(10, tier))) {
            case 2: return "hatch_energy";
            case 3: return "hatch_energy_mv";
            case 4: return "hatch_energy_hv";
            case 5: return "hatch_energy_ev";
            case 6: return "hatch_energy_iv";
            case 7: return "hatch_energy_luv";
            case 8: return "hatch_energy_zpm";
            case 9: return "hatch_energy_uv";
            default: return "hatch_energy_uhv";
        }
    }

    public static String laserHatchIdForTier(int tier) {
        switch (Math.max(7, Math.min(10, tier))) {
            case 7: return "hatch_laser_luv";
            case 8: return "hatch_laser_zpm";
            case 9: return "hatch_laser_uv";
            default: return "hatch_laser_uhv";
        }
    }

    public static String wirelessHatchIdForTier(int tier) {
        switch (Math.max(11, Math.min(15, tier))) {
            case 11: return "hatch_wireless_uev";
            case 12: return "hatch_wireless_uiv";
            case 13: return "hatch_wireless_umv";
            case 14: return "hatch_wireless_uxv";
            default: return "hatch_wireless_max";
        }
    }

    private static String powerPort(MachineDef m, String id) {
        if (!m.generator) return id;
        return id.replace("hatch_energy", "hatch_dynamo")
                 .replace("hatch_laser", "hatch_source")
                 .replace("hatch_wireless", "hatch_output");
    }

    private boolean hasBuiltinDualHatch(MachineDef m, int tier) {
        if (tier < 2 || tier >= 11) return false;
        Integer hIdx = itemMap.get(powerPort(m, energyHatchIdForTier(tier)));
        if (hIdx == null) return false;
        for (int k = 0; k < m.costItems.length; k++) {
            if (m.costItems[k] == hIdx && m.costQtys[k] >= 2.0d) return true;
        }
        return false;
    }

    private void refundDualHatch(PlacedNode n, int count) {
        if (n.dualHatch != 2 || count <= 0 || n.voltageTier < 2 || n.voltageTier >= 11) return;
        Integer hIdx = itemMap.get(powerPort(machines[n.machineIdx], energyHatchIdForTier(n.voltageTier)));
        if (hIdx != null) stock[hIdx] += count;
    }

    private void refundNodeBattery(PlacedNode n) {
        if (n.batLvl <= 0) return;
        Integer bIdx = itemMap.get(batteryItemForTier(n.voltageTier));
        if (bIdx != null) stock[bIdx] += BAT_TOTAL_REFUND[Math.min(4, n.batLvl)];
        n.batLvl = 0;
        n.localEu = 0.0d;
        n.localEuCap = 0.0d;
    }

    private String installDualHatch(PlacedNode n) {
        if (n == null) return err("机器不存在");
        MachineDef m = machines[n.machineIdx];
        if (!m.isMulti || isStorageMachine(m)) return err("仅多方块控制器支持双仓升压");
        if (n.voltageTier < 2) return err("蒸汽多方块使用蒸汽仓，无需能源仓");
        if (n.voltageTier >= 11) return err("UEV+ 已接入无线仓，无需双仓升压");
        if (n.voltageTier >= m.maxTier) return err("已达该结构最高电压上限");
        if (n.dualHatch > 0) return err("已配备双仓 (4A)");
        String hId = powerPort(machines[n.machineIdx], energyHatchIdForTier(n.voltageTier));
        Integer hIdx = itemMap.get(hId);
        if (hIdx == null) return err("缺少仓口定义：" + hId);
        int need = Math.max(1, n.stackCount);
        if (totalAvail(hIdx) + 1e-6 < need) return err("需要 " + need + " 个 " + hId);
        spendWithCache(hIdx, need);
        n.dualHatch = 2;
        int eff = effectiveTier(n);
        String nextName = eff < tierCodes.length ? tierCodes[eff] : String.valueOf(eff);
        return ok("已加装" + (m.generator ? "双动力仓" : "双能源仓") + " (4A)，等效升压至 " + nextName, n.id);
    }

    private int defaultRecipe(MachineDef m, int tier) {
        for (int idx : m.allowedRecipes) if (supports(m, tier, recipes[idx])) return idx;
        return -1;
    }

    // The virtual input slots describe a pattern. Inventory is drawn only during tick.
    public String program(int id, int circuit, String inputJson) {
        synchronized (lock) {
            PlacedNode n = findNode(id);
            if (n == null || circuit < -1 || circuit > 24) return err("机器或电路设置无效");
            Map<String,Object> slots;
            try {
                Object parsed = MiniJson.parse(inputJson);
                if (!(parsed instanceof Map)) return err("输入槽格式无效");
                slots = MiniJson.asMap(parsed);
            } catch (RuntimeException ex) { return err("无法读取输入槽"); }
            int match = -1;
            for (int idx : machines[n.machineIdx].allowedRecipes) {
                RecipeDef r = recipes[idx];
                if (r.circuit != circuit || r.inItems.length != slots.size() ||
                    !supports(machines[n.machineIdx], effectiveTier(n), r)) continue;
                boolean same = true;
                for (int k = 0; k < r.inItems.length; k++) {
                    double qty = MiniJson.asDouble(slots.get(itemIds[r.inItems[k]]), -1);
                    if (!Double.isFinite(qty) || qty < r.inQtys[k]) { same = false; break; }
                }
                if (!same) continue;
                if (match != -1) return err("存在多条匹配配方，请在列表中明确选择");
                match = idx;
            }
            if (match < 0) return err("没有匹配的配方");
            return setRecipe(id, recipes[match].id);
        }
    }

    public static double modeSpeedMult(int mode) {
        return mode == 1 ? 1.6d : mode == 2 ? 0.7d : mode == 3 ? 0.85d : 1.0d;
    }

    public static double modeEnergyMult(int mode) {
        return mode == 1 ? 1.45d : mode == 2 ? 0.65d : mode == 3 ? 1.2d : 1.0d;
    }

    public static double modeParallelMult(int mode) {
        return mode == 1 ? 0.75d : 1.0d;
    }

    public static double modeChanceMult(int mode) {
        return mode == 1 ? 0.9d : mode == 3 ? 1.35d : 1.0d;
    }

    public static double effectiveChance(RecipeDef r, int outIdx, int mode) {
        if (r.outChances == null || outIdx < 0 || outIdx >= r.outChances.length) return 1.0d;
        return Math.max(0.0d, Math.min(1.0d, r.outChances[outIdx] * modeChanceMult(mode)));
    }

    public static double hatchParallelMult(int hatch) {
        return hatch == 2 ? 1.35d : hatch == 1 ? 1.15d : 1.0d;
    }

    public static double hatchSpeedMult(int hatch) {
        return hatch == 2 ? 1.12d : hatch == 1 ? 1.05d : 1.0d;
    }

    private Map<String, Double> hatchCost(MachineDef m, int targetHatch) {
        Map<String, Double> cost = new HashMap<>();
        int tier = Math.max(2, m.minTier);
        if (targetHatch == 1) {
            cost.put(tier >= 5 ? "titanium_plate" : tier >= 4 ? "stainless_plate" : "steel_plate", 8.0);
            cost.put(tierCircuitId(Math.min(5, tier)), 2.0);
        } else if (targetHatch == 2) {
            cost.put(tier >= 6 ? "tungstensteel_plate" : "titanium_plate", 12.0);
            cost.put(tierCircuitId(Math.min(8, Math.max(4, tier))), 2.0);
            cost.put("parallel_core", 1.0);
        }
        return cost;
    }

    private void refundHatch(PlacedNode n, int sign) {
        if (n.hatchTier <= 0) return;
        MachineDef m = machines[n.machineIdx];
        for (int h = 1; h <= n.hatchTier; h++) {
            for (Map.Entry<String, Double> e : hatchCost(m, h).entrySet()) {
                Integer idx = itemMap.get(e.getKey());
                if (idx != null) stock[idx] += sign * e.getValue();
            }
        }
    }

    public static boolean isStorageMachine(MachineDef m) {
        return "battery_buffer".equals(m.id) || "lsc".equals(m.id) || "mega_capacitor".equals(m.id);
    }

    public static String batteryItemForTier(int tier) {
        if (tier <= 2) return "bat_lv";
        if (tier == 3) return "bat_mv";
        if (tier == 4) return "bat_hv";
        if (tier == 5) return "bat_ev";
        if (tier == 6) return "bat_iv";
        if (tier == 7) return "bat_luv";
        if (tier == 8) return "bat_zpm";
        if (tier == 9) return "bat_uv";
        if (tier == 10) return "bat_uhv";
        if (tier == 11) return "bat_uev";
        if (tier <= 13) return "bat_uiv";
        return "bat_max";
    }

    private static final int[] BAT_UPGRADE_STEP = {0, 1, 3, 5, 7};
    private static final int[] BAT_TOTAL_REFUND = {0, 1, 4, 9, 16};
    private static final double[] BAT_SLOT_TICKS = {100.0, 400.0, 1200.0, 3600.0, 12000.0};
    private static final double[] STOR_BAT_MULT = {1.0, 4.0, 10.0, 24.0, 60.0};

    public double computeStorageNodeCap(PlacedNode n) {
        MachineDef m = machines[n.machineIdx];
        if (!isStorageMachine(m) || n.voltageTier < 2) return 0.0d;
        double v = tierVoltages[Math.min(n.voltageTier, tierVoltages.length - 1)];
        double base = "mega_capacitor".equals(m.id) ? 2000000.0d : ("lsc".equals(m.id) ? 200000.0d : 10000.0d);
        int bl = Math.max(0, Math.min(4, n.batLvl));
        return v * base * Math.max(1, n.stackCount) * STOR_BAT_MULT[bl];
    }

    public double computeNodeBatteryCap(PlacedNode n) {
        MachineDef m = machines[n.machineIdx];
        if (n.voltageTier < 2 || isStorageMachine(m)) return 0.0d;
        double v = tierVoltages[Math.min(n.voltageTier, tierVoltages.length - 1)];
        int bl = Math.max(0, Math.min(4, n.batLvl));
        return Math.max(1000.0d, v * Math.max(1, n.stackCount) * BAT_SLOT_TICKS[bl]);
    }

    public double computeEuBufferCap() {
        double storCap = 0.0d;
        for (PlacedNode n : nodes) {
            if (n.enabled && isStorageMachine(machines[n.machineIdx])) {
                storCap += computeStorageNodeCap(n);
            }
        }
        double baseCap = currentTier >= 2
            ? Math.max(1000.0d, tierVoltages[Math.min(currentTier, tierVoltages.length - 1)] * 400.0d * (1.0d + astralArray * 2.0d))
            : 0.0d;
        return storCap + baseCap;
    }

    private String upgradeNodeBattery(PlacedNode n) {
        if (n == null) return err("机器不存在");
        if (n.voltageTier < 2) return err("蒸汽时代节点无需电池箱，升至 LV 后可加装");
        if (n.batLvl >= 4) return err("电池箱已升至满级 (16 槽)");
        int nextLvl = n.batLvl + 1;
        String batId = batteryItemForTier(n.voltageTier);
        Integer batIdx = itemMap.get(batId);
        if (batIdx == null) return err("未知电池类型：" + batId);
        int need = BAT_UPGRADE_STEP[nextLvl];
        if (totalAvail(batIdx) + 1e-6 < need) return err("需要 " + need + " 个对应电压电池 (" + batId + ")");
        spendWithCache(batIdx, need);
        n.batLvl = nextLvl;
        n.localEuCap = computeNodeBatteryCap(n);
        int slots = BAT_TOTAL_REFUND[nextLvl];
        return ok("节点电池箱已升至 " + slots + " 槽缓存", n.id);
    }

    // Rotate by feed rather than by recipe, so alternate wash recipes do not
    // give one material extra turns. Prefer the player's variant when feasible.
    private static final double ORE_INTERVAL=10.0/20.0; // MC ticks, independent of simulation step size
    private RecipeDef autoOre(PlacedNode n, MachineDef m, double dt) {
        RecipeDef current=null, selected=null;
        int nextDistance=Integer.MAX_VALUE;
        for(int idx:m.allowedRecipes){
            RecipeDef r=recipes[idx];
            if(!n.oreStage.equals(r.oreStage) || r.oreFeed.isEmpty() || n.pullBlock.contains(r.oreFeed)
               || (!n.pullAllow.isEmpty() && !n.pullAllow.contains(r.oreFeed))
               || n.banRecipes.contains(r.id) || r.coilReq>coilTier ||
               !supports(m,effectiveTier(n),r))continue;
            double keepFloor = n.oreKeep;
            Double perFeedKeep = n.minInputKeep.get(r.oreFeed);
            if (perFeedKeep != null && perFeedKeep > keepFloor) keepFloor = perFeedKeep;
            if(stock[itemMap.get(r.oreFeed)]<=keepFloor+1e-8)continue;
            boolean ready=true;
            for(int k=0;k<r.inItems.length;k++)
                if(r.inQtys[k]>0 && stock[r.inItems[k]]<1e-8)ready=false;
            for(int k=0;k<r.outItems.length;k++){
                int out=r.outItems[k];
                if(!voidOverflow[out] && effectiveChance(r,k,n.mode)>0 &&
                    getStorageCap(out)-stock[out]-processor.reserved(out)<1e-8)ready=false;
            }
            if(!ready)continue;
            if(idx==n.oreActive)current=r;
            int distance=Math.floorMod(itemMap.get(r.oreFeed)-n.oreCursor,numItems);
            if(distance<nextDistance || (distance==nextDistance && idx==n.recipeIdx)){
                nextDistance=distance;selected=r;
            }
        }
        if(current!=null && n.oreTime<ORE_INTERVAL-1e-8)selected=current;
        else n.oreTime=0;
        n.oreActive=selected==null?-1:selected.idx;
        if(selected!=null){
            n.oreCursor=(itemMap.get(selected.oreFeed)+1)%numItems;
            n.oreTime+=dt;
        }
        return selected;
    }

    private String configureOre(PlacedNode n,String json) {
        if(n==null)return err("机器不存在");
        try{
            Map<String,Object> cfg=MiniJson.asMap(MiniJson.parse(json));
            if(!(cfg.get("enabled") instanceof Boolean)||!(cfg.get("blocked") instanceof List))return err("配置无效");
            boolean enable=MiniJson.asBool(cfg.get("enabled"),false);
            if(enable && (n.cpu || n.orderItem>=0))return err("请先断开 ME 合成或取消本机订单");
            String stage=MiniJson.asStr(cfg.get("stage"),"");
            java.util.Set<String> stages=new java.util.LinkedHashSet<>();
            java.util.Set<String> feeds=new java.util.HashSet<>();
            MachineDef m=machines[n.machineIdx];
            for(int idx:m.allowedRecipes){
                RecipeDef r=recipes[idx];
                if(!r.oreFeed.isEmpty() && supports(m,effectiveTier(n),r)){feeds.add(r.oreFeed);stages.add(r.oreStage);}
            }
            if(feeds.isEmpty())return err("当前型号没有矿物配方");
            java.util.Set<String> blocked=new java.util.LinkedHashSet<>();
            for(Object o:MiniJson.asList(cfg.get("blocked"))){
                if(!feeds.contains(o))return err("原料不适用");
                blocked.add((String)o);
            }
            if(stage.isEmpty())stage=stages.contains("ore")?"ore":stages.iterator().next();
            if(!stages.contains(stage))return err("该机器不支持此矿物阶段");
            double keep=MiniJson.asDouble(cfg.get("keep"),0);
            if(!Double.isFinite(keep)||keep<0||keep>100000000||keep!=Math.floor(keep))return err("保底量需为非负整数");
            n.oreKeep=(int)keep;
            n.oreStage=stage;
            n.pullBlock.clear();n.pullBlock.addAll(blocked);
            n.oreAuto=enable;n.oreActive=-1;n.oreTime=0;
            return ok(enable?"已开启矿物轮换":"已恢复手选配方",n.id);
        }catch(RuntimeException ex){return err("矿物设置格式无效");}
    }

    public String craft(String action, String item, int value) {
        synchronized (lock) {
            String baseAction = action == null ? "" : action;
            int cpuIdx = 0;
            int colon = baseAction.indexOf(':');
            if (colon > 0) {
                try { cpuIdx = Integer.parseInt(baseAction.substring(colon + 1)); } catch (NumberFormatException ignored) { cpuIdx = 0; }
                baseAction = baseAction.substring(0, colon);
            }
            switch (baseAction) {
                case "ore": return configureOre(findNode(value),item);
                case "maxCraft": return processor.maxCraftable(cpuIdx, item);
                case "clearDone": return processor.clearDone(value);
                case "jobTree": return processor.jobTreeJson(cpuIdx, value);
                case "nodeAdv": return nodeAdvJson(findNode(value));
                case "setNodeAdv": return setNodeAdv(findNode(value), item);
                case "batchModelAe": return batchModelAe(item);
                case "batchModelAdv": return batchModelAdv(item, value != 0);
                case "copyNodeSettings": return copyNodeSettings(item, value != 0);
                case "itemLocks": {
                    Integer li = itemMap.get(item);
                    if (li == null) return err("未知物品");
                    double free = stock[li];
                    double cached = aeCache != null ? aeCache[li] : 0.0;
                    double held = processor.held(li);
                    double incoming = processor.reserved(li);
                    return "{\"ok\":true,\"free\":" + round2(free) + ",\"cache\":" + round2(cached) +
                        ",\"held\":" + round2(held) + ",\"incoming\":" + round2(incoming) + "}";
                }
                case "setRegions": return setRegions(item);
                case "batchMove": return batchMove(item);
                case "batchRemove": return batchRemove(item);
                case "batchAe": return batchAe(item, value != 0);
                case "batchUpgrade": return batchUpgrade(item, value);
                case "blueprint": return applyBlueprint(item, value != 0);
                case "batchEnable": {
                    String[] parts = (item == null ? "-1|" : item).split("\\|", -1);
                    int zFilter = -1;
                    try { zFilter = Integer.parseInt(parts[0].trim()); } catch (NumberFormatException ignored) { zFilter = -1; }
                    String mFilter = parts.length > 1 ? parts[1].trim() : "";
                    boolean targetOn = value != 0;
                    int changed = 0;
                    for (PlacedNode n : nodes) {
                        if (zFilter >= 0 && n.zone != zFilter) continue;
                        if (!mFilter.isEmpty() && !machines[n.machineIdx].id.equals(mFilter)) continue;
                        if (n.enabled != targetOn) { n.enabled = targetOn; changed++; }
                    }
                    String scope = (zFilter >= 0 ? "车间" + (zFilter + 1) : "全部车间") + (mFilter.isEmpty() ? "" : "·" + mFilter);
                    return ok(scope + (targetOn ? " 已启用 " : " 已暂停 ") + changed + " 台机器", changed);
                }
                case "pending":
                    if(item==null || item.length()>262144)return err("待建列表过大");
                    pendingBuilds=item;
                    pendingNeedKey="";
                    pullPendingIntoCache();
                    tryFinalizePendingBuilds();
                    return ok("已记录待建任务",0);
                case "cacheRelease": return releaseAeCache(item);
                case "cacheLock": return lockAeCache(item, value);
                case "restock": return processor.maintain(item,value,cpuIdx);
                case "plan": return processor.request(cpuIdx, item, value, false);
                case "submit": return processor.request(cpuIdx, item, value, true);
                case "planBatch": return processor.batchRequest(cpuIdx, item, false);
                case "submitBatch": return processor.batchRequest(cpuIdx, item, true);
                case "cancel": return processor.cancel(cpuIdx, value);
                case "pattern": {
                    PlacedNode n = findNode(value);
                    if (n == null) return err("机器不存在");
                    n.patternLock = "1".equals(item) || "on".equalsIgnoreCase(item) || "true".equalsIgnoreCase(item);
                    return ok(n.patternLock ? "已锁定仅手选样板" : "已恢复全兼容自动样板", value);
                }
                case "priority": {
                    PlacedNode n = findNode(value);
                    if (n == null) return err("机器不存在");
                    int pr;
                    try { pr = Integer.parseInt(item); } catch (NumberFormatException ex) { return err("优先级无效"); }
                    if (pr < 0 || pr > 2) return err("优先级无效");
                    n.priority = pr;
                    String[] pNames = {"低优先级", "普通优先级", "高优先级"};
                    return ok("已设为" + pNames[pr], value);
                }
                case "maintain": {
                    PlacedNode n = findNode(value);
                    if (n == null || !machines[n.machineIdx].isMulti) return err("仅多方块需要维护");
                    n.maintenance = 1000;
                    return ok("维护检修完成，效率恢复 100%", value);
                }
                case "battery": return upgradeNodeBattery(findNode(value));
                case "dualhatch": return installDualHatch(findNode(value));
                case "hatch": {
                    PlacedNode n = findNode(value);
                    if (n == null || !machines[n.machineIdx].isMulti) return err("仅多方块可升级总线/仓口");
                    if (n.hatchTier >= 2) return err("仓口已达最高等级");
                    int next = n.hatchTier + 1;
                    Map<String, Double> cost = hatchCost(machines[n.machineIdx], next);
                    for (Map.Entry<String, Double> e : cost.entrySet()) {
                        Integer idx = itemMap.get(e.getKey());
                        if (idx == null || totalAvail(idx) + 1e-6 < e.getValue()) return err("仓口升级材料不足");
                    }
                    for (Map.Entry<String, Double> e : cost.entrySet()) {
                        Integer idx = itemMap.get(e.getKey());
                        if (idx != null) spendWithCache(idx, e.getValue());
                    }
                    n.hatchTier = next;
                    return ok("仓口已升级至 Lv." + next, value);
                }
                case "mode": {
                    PlacedNode n = findNode(value);
                    if (n == null || !machines[n.machineIdx].isMulti) return err("仅多方块支持工作模式切换");
                    if (processor.busy(n)) return err("请先完成或取消相关 ME 订单");
                    int mVal;
                    try { mVal = Integer.parseInt(item); } catch (NumberFormatException ex) { return err("工作模式无效"); }
                    if (mVal < 0 || mVal > 3) return err("工作模式无效");
                    if ("fission_reactor".equals(machines[n.machineIdx].id)) {
                        if (mVal > 1) return err("裂变堆仅支持跟随负载或持续产棒");
                        n.continuousRods = mVal == 1;
                        return ok(mVal == 1 ? "持续产棒：满电仍消耗燃料" : "已切换为跟随负载", value);
                    }
                    n.mode = mVal;
                    String[] labels = {"标准模式", "高速模式", "节能模式", "富集副产"};
                    return ok("已切换为" + labels[mVal], value);
                }
                case "parallel": {
                    PlacedNode n=findNode(value);
                    if(n==null || !machines[n.machineIdx].isMulti)return err("需要多方块控制器");
                    int cap;
                    try { cap=Integer.parseInt(item); } catch(NumberFormatException ex){return err("并行上限无效");}
                    if(cap!=0 && cap!=1 && cap!=4 && cap!=16)return err("并行上限无效");
                    n.parallelLimit=cap;
                    return ok("已调整并行",value);
                }
                case "upgrade": {
                    PlacedNode n=findNode(value);
                    if(n==null || processor.busy(n))return err("机器不存在或正在执行订单");
                    MachineDef m=machines[n.machineIdx];
                    int tier=n.voltageTier+1;
                    if(m.steamOnly || tier>m.maxTier || tier>currentTier)return err("请先解锁下一电压或更换机器");
                    if(n.recipeIdx>=0 && !supports(m,tier,recipes[n.recipeIdx]))return err("请先切换兼容配方");
                    Map<String,Double> nextCost=upgradeCostMap(m,tier);
                    for(Map.Entry<String,Double> e:nextCost.entrySet()){
                        Integer idx=itemMap.get(e.getKey());
                        if(idx==null || totalAvail(idx)+1e-6<e.getValue()*n.stackCount)return err("升级材料不足");
                    }
                    for(Map.Entry<String,Double> e:nextCost.entrySet()){
                        Integer idx=itemMap.get(e.getKey());
                        if(idx!=null)spendWithCache(idx,e.getValue()*n.stackCount);
                    }
                    if(n.paidVariants>0){
                        Map<String,Double> oldCost=upgradeCostMap(m,n.voltageTier);
                        for(Map.Entry<String,Double> e:oldCost.entrySet()){
                            Integer idx=itemMap.get(e.getKey());
                            if(idx!=null)stock[idx]+=e.getValue()*n.paidVariants;
                        }
                    }
                    refundDualHatch(n, n.stackCount);
                    refundNodeBattery(n);
                    n.dualHatch = (m.isMulti && !isStorageMachine(m) && tier >= 2 && tier < 11 && tier == m.minTier && hasBuiltinDualHatch(m, tier)) ? 1 : 0;
                    n.voltageTier=tier;
                    n.paidVariants=n.stackCount;
                    return ok("已升压（旧电池箱电池已退还至 ME）",value);
                }
                case "link": {
                    PlacedNode n=findNode(value);
                    if (n==null) return err("机器不存在");
                    if (processor.busy(n)) return err("机器有待执行的订单");
                    if (n.orderItem>=0) return err("请先解除本机库存订单");
                    boolean usable=false;
                    for(int idx:machines[n.machineIdx].allowedRecipes) {
                        RecipeDef r=recipes[idx];
                        if(r.eu>=0 && r.steam>=0 && supports(machines[n.machineIdx],effectiveTier(n),r)) usable=true;
                    }
                    if(!usable) return err("发电机与锅炉由全厂调度");
                    if(n.oreAuto)return err("请先关闭矿物轮换");
                    n.cpu=!n.cpu;
                    return ok(n.cpu?"已接入 ME，等待下单":"已恢复独立生产",value);
                }
                default: return err("无效操作");
            }
        }
    }

    public String setOrder(int id, String item, double target, boolean batch) {
        synchronized (lock) {
            PlacedNode n = findNode(id);
            if (n == null || n.recipeIdx < 0) return err("请选择机器与配方");
            if(n.oreAuto)return err("请先关闭矿物轮换");
            if (n.cpu) return err("请先断开 ME 自动合成");
            if (target == 0) {
                n.orderItem = -1;
                n.target = 0;
                n.batchOrder = false;
                return ok("已恢复连续生产", id);
            }
            Integer idx = itemMap.get(item);
            if (idx == null || !Double.isFinite(target) || target < 1 || target > getStorageCap(idx) || target != Math.rint(target))
                return err("目标须在 1 与仓储上限之间");
            for (int out : recipes[n.recipeIdx].outItems) if (out == idx) {
                n.orderItem = idx;
                n.target = target;
                n.batchOrder = batch;
                return ok(batch ? "已下单，按新增产量计数" : "已绑定 ME 库存，低于目标自动补货", id);
            }
            return err("请选择当前配方的产物");
        }
    }

    private void produce(PlacedNode n, RecipeDef r, double actual, double dt) {
        applyRecipe(r, actual, dt, n.mode);
        if (!n.batchOrder || n.orderItem < 0) return;
        for (int k = 0; k < r.outItems.length; k++) if (r.outItems[k] == n.orderItem) {
            double outRate = r.outQtys[k] * effectiveChance(r, k, n.mode);
            n.target = Math.max(0, n.target - outRate * actual * dt);
            if (n.target < 1e-8) {
                n.target = 0;
                n.status = ST_TARGET;
            }
        }
    }

    // Reserve only productive work against shared inputs and tank space.
    private double limitBatch(PlacedNode n, RecipeDef r, double batch, double[] available,
                              double[] occupied, boolean reserve) {
        double allowed = batch;
        for (int k = 0; k < r.inItems.length; k++) {
            int item = r.inItems[k];
            String itemId = itemIds[item];
            if ((!n.pullAllow.isEmpty() && !n.pullAllow.contains(itemId)) || n.pullBlock.contains(itemId)) {
                n.status = ST_NO_INPUT;
                n.waitReason = WR_PULL_BLOCK;
                n.bottleneckItem = item;
                return 0.0;
            }
            double usable = available[item];
            boolean restricted = false;
                if (n.oreAuto && itemId.equals(r.oreFeed) && n.oreKeep > 0) {
                usable = Math.max(0, usable - n.oreKeep);
                restricted = true;
            }
            if (n.fuelAuto && machines[n.machineIdx].generator) {
                Double fk = n.fuelKeep.get(itemId);
                if (fk != null && fk > 0) {
                    if (usable - fk < allowed * r.inQtys[k]) restricted = true;
                    usable = Math.max(0, usable - fk);
                }
            }
            Double minKeep = n.minInputKeep.get(itemId);
            if (minKeep != null && minKeep > 0) {
                if (usable - minKeep < allowed * r.inQtys[k]) restricted = true;
                usable = Math.max(0, usable - minKeep);
            }
            if (r.inQtys[k] > 0 && usable < allowed * r.inQtys[k]) {
                allowed = usable / r.inQtys[k];
                n.status = ST_NO_INPUT;
                n.waitReason = restricted ? WR_PULL_BLOCK : WR_NO_INPUT;
                n.bottleneckItem = item;
            }
        }
        for (int k = 0; k < r.outItems.length; k++) {
            int item = r.outItems[k];
            double qty = r.outQtys[k] * effectiveChance(r, k, n.mode);
            boolean bound = n.orderItem == item;
            if (!bound && voidOverflow[item]) continue;
            double cap = bound && !n.batchOrder ? n.target : getStorageCap(item);
            double room = Math.max(0, cap - occupied[item] - processor.reserved(item));
            boolean targetLimited = bound && (!n.batchOrder || n.target <= room);
            if (bound && n.batchOrder) room = Math.min(room, n.target);
            if (qty > 0 && room < allowed * qty) {
                allowed = room / qty;
                n.status = targetLimited ? ST_TARGET : ST_OUTPUT_FULL;
                n.waitReason = targetLimited ? WR_TARGET : WR_OUTPUT_FULL;
                n.bottleneckItem = item;
            }
        }
        if (reserve) {
            for (int k = 0; k < r.inItems.length; k++)
                available[r.inItems[k]] = Math.max(0, available[r.inItems[k]] - allowed * r.inQtys[k]);
            for (int k = 0; k < r.outItems.length; k++)
                occupied[r.outItems[k]] += allowed * r.outQtys[k] * effectiveChance(r, k, n.mode);
        }
        return allowed;
    }

    public static final int ST_TARGET = 8;
    public static final int WR_NONE = 0;
    public static final int WR_NO_INPUT = 1;
    public static final int WR_PULL_BLOCK = 2;
    public static final int WR_OUTPUT_FULL = 3;
    public static final int WR_NO_RECIPE = 4;
    public static final int WR_COND_STOP = 5;
    public static final int WR_LOW_POWER = 6;
    public static final int WR_LOW_COIL = 7;
    public static final int WR_LOW_VOLT = 8;
    public static final int WR_WAIT_AE = 9;
    public static final int WR_TARGET = 10;
    public static final int WR_PAUSED = 11;

    private int nodeAdvMask(PlacedNode n) {
        int mask = 0;
        if (!n.pullAllow.isEmpty()) mask |= 1;
        if (!n.pullBlock.isEmpty()) mask |= 2;
        if (!n.minInputKeep.isEmpty()) mask |= 4;
        if (!n.prefRecipes.isEmpty()) mask |= 8;
        if (!n.banRecipes.isEmpty()) mask |= 16;
        if (n.routePolicy != 0) mask |= 32;
        if (n.condType != 0) mask |= 64;
        if (n.fuelAuto || !n.fuelOrder.isEmpty() || !n.fuelKeep.isEmpty()) mask |= 128;
        return mask;
    }

    /** E05: 按允许顺序与保留量选择发电机燃料配方；无可用返回 null */
    private RecipeDef pickAutoFuel(PlacedNode n, MachineDef m) {
        int eff = effectiveTier(n);
        for (String rid : n.fuelOrder) {
            Integer ri = recipeMap.get(rid);
            if (ri == null || !compatible(m, ri)) continue;
            RecipeDef r = recipes[ri];
            if (r.eu >= 0 || r.coilReq > coilTier || !supports(m, eff, r) || n.banRecipes.contains(r.id)) continue;
            boolean enough = true;
            for (int k = 0; k < r.inItems.length; k++) {
                int ii = r.inItems[k];
                double keep = n.fuelKeep.getOrDefault(itemIds[ii], 0.0);
                if (stock[ii] <= keep + Math.max(1e-8, r.inQtys[k] * 1e-4)) {
                    enough = false;
                    break;
                }
            }
            if (enough) return r;
        }
        return null;
    }

    private boolean evalConditionStop(PlacedNode n) {
        if (n.condType == 0) { n.condHold = false; return false; }
        double val = 0.0;
        if (n.condType == 2) {
            if (n.localEuCap <= 1e-6) { n.condHold = false; return false; }
            val = Math.max(0.0, Math.min(100.0, (n.localEu / n.localEuCap) * 100.0));
        } else {
            if (n.condItem < 0 || n.condItem >= numItems) { n.condHold = false; return false; }
            val = stock[n.condItem];
        }
        double on = n.condStart, off = n.condStop;
        if (Math.abs(on - off) < 1e-9) {
            n.condHold = val < on;
            return n.condHold;
        }
        if (on < off) {
            // 低启高停（补货/充电型）
            if (val <= on + 1e-9) n.condHold = false;
            else if (val >= off - 1e-9) n.condHold = true;
        } else {
            // 高启低停（消耗/放电型）
            if (val >= on - 1e-9) n.condHold = false;
            else if (val <= off + 1e-9) n.condHold = true;
        }
        return n.condHold;
    }

    private boolean followsLoad(PlacedNode n, RecipeDef r) {
        return r.outItems.length == 0 || ("fission_reactor".equals(machines[n.machineIdx].id) && !n.continuousRods);
    }

    public void tick(double dt) {
        if (!Double.isFinite(dt) || dt <= 0) return;
        long start = System.nanoTime();
        synchronized (lock) {
            if (paused) return;
            playSeconds += dt;
            Arrays.fill(tempProd, 0.0);
            Arrays.fill(tempCons, 0.0);
            processor.beginTick(dt);
            int size = nodes.size();
            CraftingCPU.Step[] cpuSteps = new CraftingCPU.Step[size];
            RecipeDef[] work = new RecipeDef[size];
            double[] rates = new double[size], euNeed = new double[size], steamNeed = new double[size];
            double[] generation = new double[size];
            int steamItem = itemMap.get("steam");
            double steamDemandSum = 0, steamSupplySum = 0, euSupplySum = 0, euDemandSum = 0;
            // Within a priority, reserve continuous fuel before dispatchable units can block it.
            Integer[] order = new Integer[size];
            for (int j = 0; j < size; j++) order[j] = j;
            Arrays.sort(order, (a, b) -> {
                PlacedNode na = nodes.get(a), nb = nodes.get(b);
                int c = Integer.compare(nb.priority, na.priority);
                if (c == 0) c = Boolean.compare(nb.continuousRods, na.continuousRods);
                return c != 0 ? c : Integer.compare(na.id, nb.id);
            });
            double ticksStep = 20.0 * dt;
            double preStorCap = 0.0d;
            double preNodeCap = 0.0d;
            double preNodeBuf = 0.0d;
            int storCount = 0;
            for (int j = 0; j < size; j++) {
                PlacedNode n = nodes.get(j);
                MachineDef m = machines[n.machineIdx];
                n.ratedOutput = n.cyclesPerSec = n.euFlow = n.steamFlow = 0.0;
                n.bottleneckItem = -1;
                n.waitReason = WR_NONE;
                n.recipeReason = "";
                if (isStorageMachine(m)) {
                    n.localEuCap = 0.0d;
                    n.localEu = 0.0d;
                    if (n.enabled && n.voltageTier >= 2) {
                        preStorCap += computeStorageNodeCap(n);
                        storCount += n.stackCount;
                        n.status = ST_RUNNING;
                    } else {
                        n.status = n.enabled ? ST_IDLE : ST_PAUSED;
                        n.waitReason = n.enabled ? WR_NONE : WR_PAUSED;
                    }
                    continue;
                }
                n.localEuCap = computeNodeBatteryCap(n);
                if (n.localEu > n.localEuCap) n.localEu = n.localEuCap;
                if (n.localEu < 0.0) n.localEu = 0.0;
                preNodeCap += n.localEuCap;
                preNodeBuf += n.localEu;
                if (!n.enabled) { n.status = ST_PAUSED; n.waitReason = WR_PAUSED; continue; }
                CraftingCPU.Step step = cpuSteps[j] = n.cpu ? processor.activeFor(n) : null;
                if (n.cpu && step == null) { n.status = ST_IDLE; n.waitReason = WR_WAIT_AE; n.recipeReason = "AE 待命"; continue; }
                if (!n.cpu && (n.recipeIdx < 0 || n.recipeIdx >= recipes.length)) { n.status = ST_IDLE; n.waitReason = WR_NO_RECIPE; n.recipeReason = "未选配方"; continue; }
                if (!n.cpu && !n.oreAuto && evalConditionStop(n)) {
                    n.status = ST_TARGET;
                    n.waitReason = WR_COND_STOP;
                    n.bottleneckItem = n.condType == 2 ? -1 : n.condItem;
                    n.recipeReason = "条件停机";
                    continue;
                }
                RecipeDef r = work[j] = n.cpu ? step.r : n.oreAuto ? autoOre(n,m,dt)
                    : (n.fuelAuto && m.generator && !n.fuelOrder.isEmpty() ? pickAutoFuel(n, m) : recipes[n.recipeIdx]);
                if (r == null) {
                    n.status = ST_IDLE;
                    n.waitReason = (n.oreAuto || (n.fuelAuto && m.generator)) ? WR_PULL_BLOCK : WR_NO_RECIPE;
                    n.recipeReason = n.oreAuto ? "矿物轮换无可用原料" : ((n.fuelAuto && m.generator) ? "允许燃料均不足/达保留线" : "配方不可用");
                    continue;
                }
                if (!n.cpu && !n.oreAuto && n.banRecipes.contains(r.id)) {
                    n.status = ST_IDLE;
                    n.waitReason = WR_NO_RECIPE;
                    n.recipeReason = "当前配方已被禁用";
                    continue;
                }
                n.recipeReason = n.cpu ? (step.routeReason != null && !step.routeReason.isEmpty() ? step.routeReason : "AE 分配")
                    : (n.oreAuto ? "矿物轮换" : ((n.fuelAuto && m.generator && !n.fuelOrder.isEmpty()) ? "自动燃料切换" : (n.prefRecipes.contains(r.id) ? "首选配方" : "手动选择")));
                if (r.coilReq > coilTier) {
                    n.status = ST_LOW_COIL; n.waitReason = WR_LOW_COIL; continue;
                }
                int effTier = effectiveTier(n);
                if (!supports(m, effTier, r)) { n.status = ST_LOW_VOLT; n.waitReason = WR_LOW_VOLT; continue; }
                if (n.orderItem >= 0 && (n.batchOrder ? n.target <= 0 : stock[n.orderItem] >= n.target - 1e-9)) {
                    n.status = ST_TARGET;
                    n.waitReason = WR_TARGET;
                    continue;
                }
                int oc = effTier < 2 ? 0 : Math.min(6, Math.max(0, effTier - Math.max(2, r.tier)));
                double speedOC = Math.pow(m.perfectOC ? 4.0 : 2.0, oc);
                double euOC = Math.pow(4.0, oc);
                int activeMode = m.isMulti ? n.mode : 0;
                double mPar = r.eu < 0 || r.steam < 0 ? 1.0 : modeParallelMult(activeMode) * (m.isMulti ? hatchParallelMult(n.hatchTier) : 1.0);
                double mSpd = r.eu < 0 || r.steam < 0 ? 1.0 : modeSpeedMult(activeMode) * (m.isMulti ? hatchSpeedMult(n.hatchTier) : 1.0);
                double mEu = r.eu < 0 || r.steam < 0 ? 1.0 : modeEnergyMult(activeMode);
                if (m.isMulti && n.maintenance < 600 && r.eu >= 0 && r.steam >= 0) {
                    mSpd *= 0.85d;
                    mEu *= 1.10d;
                }
                double drillMult = "ore_drill".equals(m.id) ? oreDrillTierMult(effTier) : 1.0;
                double parallel = m.parallelBase * drillMult * (n.parallelCores * 2.0 + 1.0) * n.stackCount * mPar;
                double ratio = n.parallelLimit>0 ? Math.min(1,n.parallelLimit/parallel) : 1;
                parallel *= ratio;
                double seconds = r.eu < 0 || r.steam < 0 ? r.dur : Math.min(r.dur,Math.sqrt(2*r.dur));
                double aeBoost = (n.cpu && r.eu >= 0 && r.steam >= 0) ? (getAeParallelMult() / 8.0) : 1.0;
                double cps = m.speedMult * mSpd * parallel * aeBoost * speedOC * n.wallshareSpeed * getSpecialMult(m,r) / seconds;
                n.status = ST_RUNNING;
                if (r.steam < 0) {
                    for (int k=0;k<r.outItems.length;k++) if (r.outItems[k]==steamItem) n.ratedOutput=cps*r.outQtys[k];
                    // Boiler output enters the tank exactly once, through the recipe.
                    double actual = limitBatch(n, r, cps * dt, stock, stock, false) / dt;
                    produce(n, r, actual, dt);
                    for (int k = 0; k < r.outItems.length; k++)
                        if (r.outItems[k] == steamItem) n.steamFlow = actual * r.outQtys[k] * effectiveChance(r, k, n.mode);
                    steamSupplySum += n.steamFlow;
                    n.cyclesPerSec = actual;
                    n.progress = (n.progress + actual * dt) % 1;
                    continue;
                }
                rates[j] = cps;
                if (r.eu < 0) {
                    n.ratedOutput = generation[j] = -r.eu * parallel * Math.pow(2, Math.min(oc,4));
                } else if (r.steam > 0 && n.voltageTier < 2) {
                    steamNeed[j] = r.steam * Math.sqrt(parallel) * m.energyDiscount * mEu;
                } else if (r.eu > 0) {
                    euNeed[j] = ("water_plant".equals(m.id) && r.id.startsWith("r_water_g") ? .7 : 1)
                        * ratio * r.eu * euOC * (n.parallelCores * .65 + 1) * n.stackCount * m.energyDiscount * mEu * n.wallshareEnergy;
                }
            }
            // Reserve inputs and output space in deterministic priority order.
            // Job inputs and locked cache are already outside stock. Incoming outputs
            // reserve space in limitBatch, never subtract them from usable inputs.
            double[] available = stock.clone();
            double[] occupied = stock.clone();
            available[steamItem] = Double.POSITIVE_INFINITY;
            boolean[] materialSteam = new boolean[size];
            for (int oj = 0; oj < size; oj++) {
                int j = order[oj];
                if (rates[j] <= 0) continue;
                PlacedNode n = nodes.get(j);
                RecipeDef r = work[j];
                double reqRounds = rates[j] * dt;
                double fraction = n.cpu
                    ? (reqRounds > 0 ? processor.reserve(n, reqRounds) / reqRounds : 0.0)
                    : limitBatch(n, r, reqRounds, available, occupied, true) / reqRounds;
                if (n.cpu && fraction <= 0.0) { n.status = ST_IDLE; n.waitReason = WR_WAIT_AE; }
                rates[j] *= fraction;
                generation[j] *= fraction;
                euNeed[j] *= fraction;
                steamNeed[j] *= fraction;
                for (int k = 0; !n.cpu && k < r.inItems.length; k++) if (r.inItems[k] == steamItem) {
                    materialSteam[j] = true;
                    steamNeed[j] = rates[j] * r.inQtys[k];
                }
                steamDemandSum += steamNeed[j];
                euDemandSum += euNeed[j];
            }
            double baseGridCap = currentTier >= 2
                ? Math.max(1000.0d, tierVoltages[Math.min(currentTier, tierVoltages.length - 1)] * 400.0d * (1.0d + astralArray * 2.0d))
                : 0.0d;
            euStorageCap = preStorCap + baseGridCap;
            euStorCount = storCount;
            if (euStorage > euStorageCap) euStorage = euStorageCap;
            if (euStorage < 0.0) euStorage = 0.0;
            euNodeCap = preNodeCap;
            // Free battery headroom so generators keep running to fill battery buffers / LSCs!
            double freeHeadroomEu = Math.max(0.0, (euStorageCap - euStorage) + (preNodeCap - preNodeBuf));
            double chargeHeadroomRate = ticksStep > 0 ? freeHeadroomEu / ticksStep : 0.0;

            // Co-production runs first, then dispatchable generators, then steam turbines.
            // Scale fuel, products and actual EU together before charging any battery.
            double turbineCapacity = 0, fixedCapacity = 0, flexibleCapacity = 0;
            for (int j = 0; j < size; j++) {
                if (generation[j] <= 0) continue;
                if (materialSteam[j]) turbineCapacity += generation[j];
                else if (followsLoad(nodes.get(j), work[j])) flexibleCapacity += generation[j];
                else fixedCapacity += generation[j];
            }
            euCapacity = turbineCapacity + fixedCapacity + flexibleCapacity;
            double needed = Math.max(0, euDemandSum + chargeHeadroomRate - fixedCapacity);
            double flexLoad = flexibleCapacity > 0 ? Math.min(1, needed / flexibleCapacity) : 0;
            double turbineLoad = turbineCapacity > 0 ? Math.min(1, Math.max(0, needed - flexibleCapacity) / turbineCapacity) : 0;
            for (int j = 0; j < size; j++) {
                if (generation[j] <= 0) continue;
                PlacedNode n = nodes.get(j);
                double load = materialSteam[j] ? turbineLoad : followsLoad(n, work[j]) ? flexLoad : 1;
                steamDemandSum -= steamNeed[j] * (1 - load);
                steamNeed[j] *= load;
                rates[j] *= load;
                generation[j] *= load;
                if (load == 0) n.status = ST_IDLE;
            }
            steamDemand = Math.max(0,steamDemandSum);
            steamSupply = Math.min(stock[steamItem] / dt, Math.max(steamSupplySum, steamDemand));
            steamScale = steamDemand <= 0 ? 1 : Math.min(1, steamSupply / steamDemand);
            for (int j = 0; j < size; j++)
                euSupplySum += generation[j] * (steamNeed[j] > 0 ? steamScale : 1);
            euDemand = euDemandSum;
            euSupply = euSupplySum;
            euNet = euSupply - euDemand;
            double refVolt = currentTier >= 2 ? Math.max(1.0, tierVoltages[Math.min(currentTier, tierVoltages.length - 1)]) : 32.0;
            euAmpsSupply = euSupply / refVolt;
            euAmpsDemand = euDemand / refVolt;

            // Three-tier battery model:
            //   1) Generators charge local node buffers, surplus enters public storage (Battery Buffer / LSC / Mega Cap)
            //   2) Consumers draw from local node buffers first on deficit, then public storage
            //   3) Only when both local + public storage are exhausted does euScale drop below 1.0
            double deltaEu = euNet * ticksStep;
            if (deltaEu >= 0.0) {
                euScale = 1.0;
                double rem = deltaEu;
                // First top up generators' & consumers' local node battery buffers
                if (rem > 0.0 && preNodeCap > preNodeBuf) {
                    double nodeNeed = preNodeCap - preNodeBuf;
                    double toNodes = Math.min(rem, nodeNeed);
                    double fillFrac = nodeNeed > 0 ? toNodes / nodeNeed : 0.0;
                    for (int j = 0; j < size; j++) {
                        PlacedNode n = nodes.get(j);
                        if (n.localEuCap > n.localEu) {
                            n.localEu = Math.min(n.localEuCap, n.localEu + (n.localEuCap - n.localEu) * fillFrac);
                        }
                    }
                    rem -= toNodes;
                }
                // Remainder flows into public Battery Buffers / LSC / Mega Capacitor
                if (rem > 0.0 && euStorageCap > euStorage) {
                    euStorage = Math.min(euStorageCap, euStorage + rem);
                }
            } else {
                double deficitEu = -deltaEu;
                double drawn = 0.0;
                // 1) Draw from each consuming node's local battery buffer first
                double availNodeDraw = 0.0;
                for (int j = 0; j < size; j++) {
                    if (euNeed[j] > 0) availNodeDraw += nodes.get(j).localEu;
                }
                if (availNodeDraw > 0.0 && deficitEu > 0.0) {
                    double take = Math.min(deficitEu, availNodeDraw);
                    double frac = take / availNodeDraw;
                    for (int j = 0; j < size; j++) {
                        if (euNeed[j] > 0 && nodes.get(j).localEu > 0) {
                            nodes.get(j).localEu = Math.max(0.0, nodes.get(j).localEu * (1.0 - frac));
                        }
                    }
                    drawn += take;
                    deficitEu -= take;
                }
                // 2) Draw from public Battery Buffers / LSC / Mega Capacitor
                if (deficitEu > 0.0 && euStorage > 0.0) {
                    double take = Math.min(deficitEu, euStorage);
                    euStorage = Math.max(0.0, euStorage - take);
                    drawn += take;
                    deficitEu -= take;
                }
                // 3) Emergency draw from remaining generators' / idle nodes' local buffers
                if (deficitEu > 0.0) {
                    double otherBuf = 0.0;
                    for (int j = 0; j < size; j++) otherBuf += nodes.get(j).localEu;
                    if (otherBuf > 0.0) {
                        double take = Math.min(deficitEu, otherBuf);
                        double frac = take / otherBuf;
                        for (int j = 0; j < size; j++) {
                            if (nodes.get(j).localEu > 0) nodes.get(j).localEu = Math.max(0.0, nodes.get(j).localEu * (1.0 - frac));
                        }
                        drawn += take;
                        deficitEu -= take;
                    }
                }
                double effectiveSup = euSupply + (ticksStep > 0 ? drawn / ticksStep : 0.0);
                euScale = euDemand <= 0 ? 1.0 : Math.min(1.0, effectiveSup / euDemand);
            }

            // Recompute final aggregate telemetry
            euNodeBuf = 0.0;
            for (int j = 0; j < size; j++) euNodeBuf += nodes.get(j).localEu;
            euBuffer = euStorage + euNodeBuf;
            euBufferCap = euStorageCap + euNodeCap;
            if (Math.abs(euNet) < 0.05) {
                euEtaSec = -1.0;
            } else if (euNet > 0) {
                double rem = Math.max(0.0, euBufferCap - euBuffer);
                euEtaSec = rem > 0 ? rem / (euNet * 20.0) : 0.0;
            } else {
                euEtaSec = euBuffer > 0 ? euBuffer / (-euNet * 20.0) : 0.0;
            }


            for (int oj = 0; oj < size; oj++) {
                int j = order[oj];
                if (rates[j] <= 0) continue;
                PlacedNode n = nodes.get(j);
                RecipeDef r = work[j];
                double grid = steamNeed[j] > 0 ? steamScale : 1;
                if (euNeed[j] > 0) grid = Math.min(grid, euScale);
                double actual = grid * rates[j];
                if (n.status == ST_TARGET && grid < 1) { n.status = ST_LOW_POWER; n.waitReason = WR_LOW_POWER; }
                if (actual > 0 && n.cpu) processor.run(n, actual, dt);
                else if (actual > 0) produce(n, r, actual, dt);
                n.steamFlow = -steamNeed[j] * grid;
                if (!materialSteam[j] && steamNeed[j] > 0) {
                    stock[steamItem] = Math.max(0, stock[steamItem] + n.steamFlow * dt);
                    tempCons[steamItem] -= n.steamFlow;
                }
                n.cyclesPerSec = actual;
                n.euFlow = (generation[j] - euNeed[j]) * grid;
                n.progress = (n.progress + actual * dt) % 1;
                // Gentle multiblock wear only during online-sized ticks (~0.015/s => ~5%/hr)
                if (actual > 0 && machines[n.machineIdx].isMulti && dt <= 10.0) {
                    n.maintenance = Math.max(0, n.maintenance - (Math.random() < dt * 0.015 ? 1 : 0));
                }
                if (n.status == ST_RUNNING && ((steamNeed[j] > 0 && steamScale < .999)
                        || (euNeed[j] > 0 && euScale < .999))) { n.status = ST_LOW_POWER; n.waitReason = WR_LOW_POWER; }
            }
            pullPendingIntoCache();
            tryFinalizePendingBuilds();
            for (int j = 0; j < numItems; j++) {
                prodRate[j] = tempProd[j]; consRate[j] = tempCons[j];
                netRate[j] = tempProd[j] - tempCons[j];
                if (totalAvail(j) > .5 && itemTier[j] > currentTier) currentTier = itemTier[j];
            }
            Integer gate = itemMap.get("stargate");
            if (gate != null && totalAvail(gate) >= 1.0) stargateBuilt = true;
            lastTickMicros = (System.nanoTime() - start) / 1000.0;
        }
    }

    private void applyRecipe(RecipeDef r, double actual, double dt, int mode) {
        for (int k = 0; k < r.inItems.length; k++) {
            int item = r.inItems[k];
            double rate = r.inQtys[k] * actual;
            stock[item] = Math.max(0.0,stock[item] - rate * dt);
            tempCons[item] += rate;
        }
        for (int k = 0; k < r.outItems.length; k++) {
            int item = r.outItems[k];
            double rate = r.outQtys[k] * effectiveChance(r, k, mode) * actual, amount = rate * dt;
            stock[item] += Math.min(Math.max(0,getStorageCap(item)-stock[item]-processor.reserved(item)),amount);
            totalProduced[item] += amount;
            tempProd[item] += rate;
        }
    }

    public void simulateOffline(double d) {
        double dMin = Math.min(86400.0d, Math.max(0.0d, d));
        if (paused || dMin < 5.0d) {
            return;
        }
        double[] prodBefore = this.totalProduced.clone();
        double[] stockBefore = this.stock.clone();
        int doneBefore = processor.doneSeqValue();
        double d2 = 0.0d;
        for (double d3 : this.totalProduced) d2 += d3;
        int iMin = Math.min(600, Math.max(20, (int) Math.ceil(dMin / 5.0d)));
        double d4 = dMin / iMin;
        int powerOutSteps = 0, shortSteps = 0, fullSteps = 0;
        for (int i = 0; i < iMin; i++) {
            tick(d4);
            boolean pOut = false, sh = false, fl = false;
            for (PlacedNode n : nodes) {
                if (!n.enabled) continue;
                if (n.status == ST_LOW_POWER || n.waitReason == WR_LOW_POWER) pOut = true;
                else if (n.status == ST_NO_INPUT || n.waitReason == WR_NO_INPUT) sh = true;
                else if (n.status == ST_OUTPUT_FULL || n.waitReason == WR_OUTPUT_FULL) fl = true;
            }
            if (pOut) powerOutSteps++;
            if (sh) shortSteps++;
            if (fl) fullSteps++;
        }
        double d5 = 0.0d;
        for (double d6 : this.totalProduced) d5 += d6;
        int jobsDone = Math.max(0, processor.doneSeqValue() - doneBefore);
        // Top 6 gains & Top 6 net consumptions
        List<int[]> gains = new ArrayList<>();
        List<double[]> gainVals = new ArrayList<>();
        List<double[]> lossVals = new ArrayList<>();
        for (int i = 0; i < numItems; i++) {
            double gp = totalProduced[i] - prodBefore[i];
            if (gp > 0.5) gainVals.add(new double[]{i, gp});
            double dl = stockBefore[i] - stock[i];
            if (dl > 0.5) lossVals.add(new double[]{i, dl});
        }
        gainVals.sort((a, b) -> Double.compare(b[1], a[1]));
        lossVals.sort((a, b) -> Double.compare(b[1], a[1]));
        StringJoiner gj = new StringJoiner(",", "[", "]");
        for (int i = 0; i < Math.min(8, gainVals.size()); i++)
            gj.add("[" + (int) gainVals.get(i)[0] + "," + round2(gainVals.get(i)[1]) + "]");
        StringJoiner lj = new StringJoiner(",", "[", "]");
        for (int i = 0; i < Math.min(8, lossVals.size()); i++)
            lj.add("[" + (int) lossVals.get(i)[0] + "," + round2(lossVals.get(i)[1]) + "]");
        this.lastOfflineSeconds = dMin;
        this.lastOfflineItemsGained = (int) Math.min(2.147483647E9d, Math.max(0.0d, d5 - d2));
        this.lastOfflineDetailJson = "{\"sec\":" + (long) dMin + ",\"jobsDone\":" + jobsDone +
            ",\"powerOutSec\":" + Math.round(powerOutSteps * d4) +
            ",\"shortSec\":" + Math.round(shortSteps * d4) +
            ",\"fullSec\":" + Math.round(fullSteps * d4) +
            ",\"gains\":" + gj + ",\"losses\":" + lj + "}";
    }

    /** F03: 只读校验存档 JSON 的完整性与兼容性，绝不修改当前引擎状态 */
    public String previewSaveInfo(String jsonStr) {
        try {
            Map<String, Object> root = MiniJson.asMap(MiniJson.parse(jsonStr));
            if (!(root.get("nd") instanceof List) || !(root.get("st") instanceof Map) || !(root.get("tp") instanceof Map))
                return "{\"ok\":false,\"msg\":\"缺少核心存档字段 (nd/st/tp)\"}";
            if (!(root.get("v") instanceof Number))
                return "{\"ok\":false,\"msg\":\"缺少存档版本号\"}";
            int v = MiniJson.asInt(root.get("v"), -1);
            if (v < 1 || v > 6) return "{\"ok\":false,\"msg\":\"不支持的存档版本: v" + v + "\"}";
            Set<Integer> ids = new HashSet<>();
            int unknownMach = 0;
            List<Object> nds = MiniJson.asList(root.get("nd"));
            for (Object o : nds) {
                Map<String, Object> row = MiniJson.asMap(o);
                int id = MiniJson.asInt(row.get("id"), -1);
                if (id <= 0 || !ids.add(id)) return "{\"ok\":false,\"msg\":\"存在无效或重复机器 ID\"}";
                if (!machineMap.containsKey(row.get("m"))) unknownMach++;
            }
            if (unknownMach > 0) return "{\"ok\":false,\"msg\":\"包含 " + unknownMach + " 台未知机器型号\"}";
            Map<String, Object> tp = MiniJson.asMap(root.get("tp"));
            int tier = Math.max(0, Math.min(tierCodes.length - 1, MiniJson.asInt(tp.get("tier"), 0)));
            long playSec = Math.max(0L, (long) MiniJson.asDouble(tp.get("play"), 0));
            String migrate = v < 6 ? "旧版本 v" + v + " 将自动迁移（保留地块、坐标、配方、库存与任务进度，新增策略默认关闭）" : "版本匹配，无需迁移";
            return "{\"ok\":true,\"version\":" + v + ",\"nodes\":" + nds.size() +
                ",\"tier\":" + tier + ",\"tierCode\":\"" + MiniJson.escape(tierCodes[tier]) + "\"" +
                ",\"playSec\":" + playSec + ",\"migrate\":\"" + MiniJson.escape(migrate) + "\"}";
        } catch (Exception ex) {
            return "{\"ok\":false,\"msg\":\"存档格式损坏或非有效 JSON\"}";
        }
    }

    // An advanced model pays for its own tier, independent of player progress.
    private String tierCompId(String prefix, int tier, String maxSuffix) {
        String[] codes = {"lv", "lv", "lv", "mv", "hv", "ev", "iv", "luv", "zpm", "uv", "uhv", "uev"};
        int idx = Math.max(2, Math.min(codes.length - 1, tier));
        String cand = prefix + "_" + codes[idx];
        if (itemMap.containsKey(cand)) return cand;
        String fallback = prefix + "_" + maxSuffix;
        return itemMap.containsKey(fallback) ? fallback : null;
    }

    public static double oreDrillTierMult(int tier) {
        switch (tier) {
            case 2: return 2.0;
            case 3: return 4.0;
            case 4: return 6.0;
            case 5: return 8.0;
            case 6: return 12.0;
            case 7: return 16.0;
            case 8: return 24.0;
            case 9: return 32.0;
            default: return tier >= 10 ? 48.0 : 1.0;
        }
    }

    public static String machineDisplayName(MachineDef m, int tier) {
        if (m == null) return "";
        if (!"ore_drill".equals(m.id)) return m.name;
        switch (tier) {
            case 0: return "原始虚空采矿机 (Steam)";
            case 1: return "基础虚空采矿机 (ULV)";
            case 2: return "基础虚空采矿机 (LV)";
            case 3: return "进阶虚空采矿机 (MV)";
            case 4: return "进阶虚空采矿机 (HV)";
            case 5: return "高级虚空采矿机 (EV)";
            case 6: return "精英虚空采矿机 (IV)";
            case 7: return "终极虚空采矿机 (LuV)";
            case 8: return "超凡虚空采矿机 (ZPM)";
            case 9: return "极致虚空采矿机 (UV)";
            default: return "神话虚空采矿机 (UHV)";
        }
    }

    private Map<String, Double> upgradeCostMap(MachineDef m, int tier) {
        Map<String, Double> map = new java.util.LinkedHashMap<>();
        if (tier <= m.minTier) return map;
        if ("ore_drill".equals(m.id)) {
            if (tier == 1) {
                if (itemMap.containsKey("steel")) map.put("steel", 8.0);
                if (itemMap.containsKey("bronze_gear")) map.put("bronze_gear", 4.0);
                return map;
            }
            String circId = tierCircuitId(tier);
            if (itemMap.containsKey(circId)) map.put(circId, 2.0);
            String hull = tierCompId("hull", tier, "uev");
            if (hull != null) map.put(hull, 1.0);
            String motor = tierCompId("motor", tier, "uhv");
            if (motor != null) map.put(motor, 2.0);
            String piston = tierCompId("piston", tier, "uev");
            if (piston != null) map.put(piston, 2.0);
            if (tier == 3 || tier == 4) {
                if (itemMap.containsKey("diamond")) map.put("diamond", 2.0);
            } else if (tier == 5) {
                if (itemMap.containsKey("diamond")) map.put("diamond", 4.0);
            } else if (tier >= 6) {
                String sensor = tierCompId("sensor", tier, "uev");
                if (sensor != null) map.put(sensor, 1.0);
                if (itemMap.containsKey("lapotron_crystal")) map.put("lapotron_crystal", 1.0);
                if (tier >= 7) {
                    String fg = tierCompId("field_gen", tier, "uev");
                    if (fg != null) map.put(fg, 1.0);
                }
            }
            return map;
        }
        String circId = tierCircuitId(tier);
        if (itemMap.containsKey(circId)) map.put(circId, 2.0);
        if (!m.isMulti && !m.steamOnly && tier >= 2) {
            String hull = tierCompId("hull", tier, "uev");
            if (hull != null) map.put(hull, 1.0);
            String motor = tierCompId("motor", tier, "uhv");
            if (motor != null) {
                double mc = ("bender".equals(m.id) || "wiremill".equals(m.id) || "centrifuge".equals(m.id) || "electrolyzer".equals(m.id)) ? 2.0 : 1.0;
                if (!"electric_furnace".equals(m.id) && !"alloy_smelter".equals(m.id)) map.put(motor, mc);
            }
            if ("macerator".equals(m.id) || "lathe".equals(m.id)) {
                String p = tierCompId("piston", tier, "uev");
                if (p != null) map.put(p, 1.0);
            } else if ("bender".equals(m.id)) {
                String p = tierCompId("piston", tier, "uev");
                if (p != null) map.put(p, 2.0);
            } else if ("distillery".equals(m.id) || "washer".equals(m.id) || "chem_reactor".equals(m.id)) {
                String p = tierCompId("pump", tier, "uev");
                if (p != null) map.put(p, 1.0);
            } else if ("assembler".equals(m.id) || "circuit_assembler".equals(m.id)) {
                String arm = tierCompId("robot_arm", tier, "uev");
                String conv = tierCompId("conveyor", tier, "uev");
                if (arm != null) map.put(arm, 2.0);
                if (conv != null) map.put(conv, 2.0);
            }
        } else if (m.isMulti && tier >= 2) {
            if (tier >= 11) {
                String w = powerPort(m, wirelessHatchIdForTier(tier));
                if (itemMap.containsKey(w)) map.put(w, 1.0);
            } else {
                String eh = powerPort(m, energyHatchIdForTier(tier));
                if (itemMap.containsKey(eh)) map.put(eh, 1.0);
                if (tier >= 7) {
                    String lz = powerPort(m, laserHatchIdForTier(tier));
                    if (itemMap.containsKey(lz)) map.put(lz, 1.0);
                } else if (tier >= 5 && itemMap.containsKey("p2p_eu")) {
                    map.put("p2p_eu", 1.0);
                }
            }
        }
        return map;
    }

    private boolean canAffordMachine(MachineDef m, int tier, int count) {
        Map<String, Double> extra = upgradeCostMap(m, tier);
        for (Map.Entry<String, Double> e : extra.entrySet()) {
            Integer idx = itemMap.get(e.getKey());
            if(idx==null)return false;
            double total=e.getValue();
            for(int k=0;k<m.costItems.length;k++)
                if(m.costItems[k]==idx)total+=m.costQtys[k];
            if(totalAvail(idx)+1e-6<total*count)return false;
        }
        return canAfford(m.costItems, m.costQtys, count);
    }

    private boolean buy(MachineDef m, int tier, int count) {
        if (!canAffordMachine(m, tier, count)) return false;
        Map<String, Double> extra = upgradeCostMap(m, tier);
        for (Map.Entry<String, Double> e : extra.entrySet()) {
            Integer idx = itemMap.get(e.getKey());
            if (idx != null) spendWithCache(idx, e.getValue() * count);
        }
        spend(m.costItems, m.costQtys, count);
        return true;
    }

    private void refund(PlacedNode n, int sign) {
        MachineDef m = machines[n.machineIdx];
        for (int k = 0; k < m.costItems.length; k++)
            stock[m.costItems[k]] += sign * m.costQtys[k] * (n.stackCount - n.legacyCount);
        for (Map.Entry<Integer,Double> old : m.legacyCost.entrySet())
            stock[old.getKey()] += sign * old.getValue() * n.legacyCount;
        if (n.paidVariants > 0) {
            Map<String, Double> extra = upgradeCostMap(m, n.voltageTier);
            for (Map.Entry<String, Double> e : extra.entrySet()) {
                Integer idx = itemMap.get(e.getKey());
                if (idx != null) stock[idx] += sign * e.getValue() * n.paidVariants;
            }
        }
        refundHatch(n, sign);
        refundDualHatch(n, n.stackCount * sign);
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
            int tier = machineDef.steamOnly ? machineDef.minTier : i4;
            if (tier < machineDef.minTier || tier > machineDef.maxTier) return err("该型号电压无效");
            if (str2 != null && !str2.isEmpty()) {
                Integer idx = recipeMap.get(str2);
                if (idx == null || !compatible(machineDef, idx) || !supports(machineDef,tier,recipes[idx]))
                    return err("配方与型号不匹配");
            }
            int held = getMachineStock(machineDef.id, tier);
            boolean fromStock = held > 0;
            if (fromStock) {
                addMachineStock(machineDef.id, tier, -1);
            } else {
                if (!buy(machineDef, tier, 1)) return err("建造材料不足");
            }
            PlacedNode placedNodePlaceNodeInternal = placeNodeInternal(i, i2, i3, str, str2, tier);
            placedNodePlaceNodeInternal.paidVariants = tier > machineDef.minTier ? 1 : 0;
            recomputeWallsharing();
            String msg = fromStock
                ? "已从机器库存部署 " + machineDef.name + " (#" + placedNodePlaceNodeInternal.id + ")" + (held > 1 ? "，剩余 ×" + (held - 1) : "")
                : "已部署 " + machineDef.name + " (#" + placedNodePlaceNodeInternal.id + ")";
            return ok(msg, placedNodePlaceNodeInternal.id);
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
            if (processor.busy(findNode(i))) return err("请先完成或取消相关 ME 订单");
            PlacedNode placedNodeFindNode = findNode(i);
            if (placedNodeFindNode == null) {
                return err("机器不存在");
            }
            MachineDef machineDef = this.machines[placedNodeFindNode.machineIdx];
            if(!canReturn(placedNodeFindNode,placedNodeFindNode.stackCount))return err("机器库存空间不足，未拆除");
            int normalCount = Math.max(0, placedNodeFindNode.stackCount - placedNodeFindNode.legacyCount);
            int returnedMachines = 0;
            if (normalCount > 0) {
                if (placedNodeFindNode.voltageTier > machineDef.minTier) {
                    int paid = Math.max(0, Math.min(normalCount, placedNodeFindNode.paidVariants));
                    int unpaid = normalCount - paid;
                    if (paid > 0) {
                        addMachineStock(machineDef.id, placedNodeFindNode.voltageTier, paid);
                        returnedMachines += paid;
                    }
                    if (unpaid > 0) {
                        addMachineStock(machineDef.id, machineDef.minTier, unpaid);
                        returnedMachines += unpaid;
                    }
                } else {
                    addMachineStock(machineDef.id, placedNodeFindNode.voltageTier, normalCount);
                    returnedMachines += normalCount;
                }
            }
            // Refund legacy cost differences and hatch upgrades directly to ME
            for (Map.Entry<Integer, Double> old : machineDef.legacyCost.entrySet())
                stock[old.getKey()] += old.getValue() * placedNodeFindNode.legacyCount;
            refundHatch(placedNodeFindNode, 1);
            refundDualHatch(placedNodeFindNode, placedNodeFindNode.stackCount);
            refundNodeBattery(placedNodeFindNode);
            Integer num = this.itemMap.get("parallel_core");
            if (num != null && placedNodeFindNode.parallelCores > 0) {
                double[] dArr2 = this.stock;
                int iIntValue = num.intValue();
                dArr2[iIntValue] = dArr2[iIntValue] + placedNodeFindNode.parallelCores;
            }
            this.nodes.remove(placedNodeFindNode);
            recomputeWallsharing();
            String msg = returnedMachines > 0
                ? "已回收 " + machineDef.name + " ×" + returnedMachines + " 至机器库存"
                : "已拆除 " + machineDef.name + "（100% 返还建材）";
            return ok(msg, returnedMachines);
        }
    }

    public String setRecipe(int i, String str) {
        synchronized (this.lock) {
            if (processor.busy(findNode(i))) return err("请先完成或取消相关 ME 订单");
            PlacedNode placedNodeFindNode = findNode(i);
            if (placedNodeFindNode == null) {
                return err("机器不存在");
            }
            Integer num = this.recipeMap.get(str);
            if (num == null) {
                return err("未知配方");
            }
            if (!compatible(machines[placedNodeFindNode.machineIdx], num)
                    || !supports(machines[placedNodeFindNode.machineIdx],effectiveTier(placedNodeFindNode),recipes[num]))
                return err("配方不适用于当前型号");
            if (placedNodeFindNode.recipeIdx != num) {
                placedNodeFindNode.batchOrder = false;
                placedNodeFindNode.orderItem = -1;
                placedNodeFindNode.target = 0;
                placedNodeFindNode.progress = 0;
            }
            if (placedNodeFindNode.oreAuto) {
                for (int inIt : this.recipes[num.intValue()].inItems) {
                    placedNodeFindNode.pullBlock.remove(itemIds[inIt]);
                }
            }
            placedNodeFindNode.oreAuto=false;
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
            if (num != null && totalAvail(num.intValue()) + 1e-6 >= 1.0d) {
                spendWithCache(num.intValue(), 1.0d);
                placedNodeFindNode.parallelCores++;
                return ok("已安装并行控制核心 (" + placedNodeFindNode.parallelCores + "/16)", placedNodeFindNode.id);
            }
            return err("需要 1 个 GTNL 并行控制核心");
        }
    }

    public String craftMachine(String mId, int tier, int count) {
        synchronized (this.lock) {
            Integer idx = this.machineMap.get(mId);
            if (idx == null) return err("未知机器");
            MachineDef m = this.machines[idx];
            int t = m.steamOnly ? m.minTier : tier;
            if (t < m.minTier || t > m.maxTier) return err("该型号电压无效");
            if (count < 1 || count > 64) return err("单次制造数量需在 1–64 之间");
            if(getMachineStock(m.id,t)+count>MACHINE_CAP)return err("该型号库存上限 9999，请先部署或拆解");
            if (!buy(m, t, count)) return err("材料不足，无法制造 " + count + " 台 " + m.name);
            addMachineStock(m.id, t, count);
            int total = getMachineStock(m.id, t);
            String tCode = (this.tierCodes != null && t >= 0 && t < this.tierCodes.length) ? this.tierCodes[t] : "";
            return ok("已制造 " + tCode + " " + m.name + " ×" + count + "（库存 ×" + total + "）", total);
        }
    }

    public String salvageMachine(String mId, int tier, int count) {
        synchronized (this.lock) {
            Integer idx = this.machineMap.get(mId);
            if (idx == null) return err("未知机器");
            MachineDef m = this.machines[idx];
            int t = m.steamOnly ? m.minTier : tier;
            int held = getMachineStock(m.id, t);
            if (held <= 0) return err("机器库存为空");
            if(count<1 || count>held)return err("库存数量已变化，请重新选择");
            int n=count;
            for (int k = 0; k < m.costItems.length; k++) {
                stock[m.costItems[k]] += m.costQtys[k] * n;
            }
            if (t > m.minTier) {
                Map<String, Double> extra = upgradeCostMap(m, t);
                for (Map.Entry<String, Double> e : extra.entrySet()) {
                    Integer itemIdx = itemMap.get(e.getKey());
                    if (itemIdx != null) stock[itemIdx] += e.getValue() * n;
                }
            }
            addMachineStock(m.id, t, -n);
            return ok("已拆解 " + m.name + " ×" + n + "（100% 返还建材至 ME）", getMachineStock(m.id, t));
        }
    }

    public String addStackCopy(int i) {
        return addStackCopy(i, 1);
    }

    public String unstackNode(int nodeId, int count) {
        synchronized (this.lock) {
            PlacedNode n = findNode(nodeId);
            if (n == null) return err("机器不存在");
            if (n.stackCount <= 1) return err("当前仅剩 1 台，如需回收整格请使用拆除回收");
            if(count<1 || count>=n.stackCount)return err("堆叠数量已变化，请重新选择");
            if(!canReturn(n,count))return err("机器库存空间不足，未拆出");
            int take=count;
            MachineDef m = this.machines[n.machineIdx];
            int normalAvail = Math.max(0, n.stackCount - n.legacyCount);
            int takeNormal = Math.min(take, normalAvail);
            int takeLegacy = take - takeNormal;
            int returned = 0;

            if (takeNormal > 0) {
                if (n.voltageTier > m.minTier) {
                    int paidAvail = Math.max(0, Math.min(normalAvail, n.paidVariants));
                    int takePaid = Math.min(takeNormal, paidAvail);
                    int takeUnpaid = takeNormal - takePaid;
                    if (takePaid > 0) {
                        addMachineStock(m.id, n.voltageTier, takePaid);
                        n.paidVariants -= takePaid;
                        returned += takePaid;
                    }
                    if (takeUnpaid > 0) {
                        addMachineStock(m.id, m.minTier, takeUnpaid);
                        returned += takeUnpaid;
                    }
                } else {
                    addMachineStock(m.id, n.voltageTier, takeNormal);
                    returned += takeNormal;
                }
            }
            if (takeLegacy > 0) {
                for (Map.Entry<Integer, Double> old : m.legacyCost.entrySet()) {
                    stock[old.getKey()] += old.getValue() * takeLegacy;
                }
                n.legacyCount -= takeLegacy;
            }
            refundDualHatch(n, take);
            n.stackCount -= take;
            String msg = returned > 0
                ? "已拆出 " + m.name + " ×" + returned + " 至机器库存（当前堆叠 ×" + n.stackCount + "）"
                : "已拆出旧版 " + m.name + " ×" + take + " 并返还建材（当前堆叠 ×" + n.stackCount + "）";
            return ok(msg, n.stackCount);
        }
    }

    public String addStackCopy(int i, int count) {
        synchronized (this.lock) {
            PlacedNode placedNodeFindNode = findNode(i);
            if (placedNodeFindNode == null) {
                return err("机器不存在");
            }
            int avail = 64 - placedNodeFindNode.stackCount;
            if (avail <= 0) {
                return err("单格堆叠上限 64 台");
            }
            if (count < 1 || count > avail) {
                return err("本次最多可堆叠 " + avail + " 台（上限 ×64）");
            }
            MachineDef machineDef = this.machines[placedNodeFindNode.machineIdx];
            int held = getMachineStock(machineDef.id, placedNodeFindNode.voltageTier);
            int fromStock = Math.min(count, held);
            int needBuy = count - fromStock;
            if (placedNodeFindNode.dualHatch == 2) {
                Integer hIdx = itemMap.get(powerPort(machineDef, energyHatchIdForTier(placedNodeFindNode.voltageTier)));
                // The base/upgrade cost can require the very same port as the retrofit.
                String port = powerPort(machineDef, energyHatchIdForTier(placedNodeFindNode.voltageTier));
                double perMachine = upgradeCostMap(machineDef, placedNodeFindNode.voltageTier).getOrDefault(port, 0.0);
                for (int k=0; k<machineDef.costItems.length; k++)
                    if (hIdx!=null && machineDef.costItems[k]==hIdx) perMachine+=machineDef.costQtys[k];
                if (hIdx == null || totalAvail(hIdx) + 1e-6 < count + needBuy*perMachine) {
                    return err("该机器已开启双仓升压，扩容需额外 " + count + " 个同级" + (machineDef.generator ? "动力仓" : "能源仓"));
                }
            }
            if (needBuy > 0 && !buy(machineDef, placedNodeFindNode.voltageTier, needBuy)) {
                return err("材料不足，无法补货堆叠 " + needBuy + " 台");
            }
            if (placedNodeFindNode.dualHatch == 2) {
                Integer hIdx = itemMap.get(powerPort(machineDef, energyHatchIdForTier(placedNodeFindNode.voltageTier)));
                if (hIdx != null) spendWithCache(hIdx, count);
            }
            if (fromStock > 0) addMachineStock(machineDef.id, placedNodeFindNode.voltageTier, -fromStock);
            if (placedNodeFindNode.voltageTier > machineDef.minTier) placedNodeFindNode.paidVariants += count;
            placedNodeFindNode.stackCount += count;
            String detail = fromStock > 0 && needBuy > 0
                ? "（库存 ×" + fromStock + " + 现造 ×" + needBuy + "）"
                : (fromStock > 0 ? "（消耗库存 ×" + fromStock + "）" : "");
            return ok("机组扩容 +" + count + " → ×" + placedNodeFindNode.stackCount + detail, placedNodeFindNode.id);
        }
    }

    public String replaceMachine(int i, String str) {
        int i2;
        synchronized (this.lock) {
            if (processor.busy(findNode(i))) return err("请先完成或取消相关 ME 订单");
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
            PlacedNode n = placedNodeFindNode;
            refund(n, 1);
            if (!buy(machineDef2, machineDef2.minTier, n.stackCount)) {
                refund(n, -1);
                return err("整组结构替换材料不足");
            }
            refundNodeBattery(n);
            n.machineIdx = num;
            if (this.machinePlaced != null && num >= 0 && num < this.machinePlaced.length) {
                this.machinePlaced[num] = true;
            }
            n.x = i3;
            n.y = i2;
            n.voltageTier = machineDef2.minTier;
            n.oreAuto=false;n.oreStage="";n.oreActive=-1;n.oreKeep=0;n.pullBlock.clear();
            n.continuousRods = false;
            n.parallelLimit = n.paidVariants = n.legacyCount = n.mode = n.hatchTier = 0;
            n.dualHatch = (machineDef2.isMulti && !isStorageMachine(machineDef2) && n.voltageTier >= 2 && n.voltageTier < 11 && hasBuiltinDualHatch(machineDef2, n.voltageTier)) ? 1 : 0;
            n.maintenance = 1000;
            if (!compatible(machineDef2, n.recipeIdx) || !supports(machineDef2,effectiveTier(n),recipes[n.recipeIdx])) {
                n.recipeIdx = defaultRecipe(machineDef2, effectiveTier(n));
                n.batchOrder = false;
                n.orderItem = -1;
                n.target = 0;
                n.progress = 0;
            }
            recomputeWallsharing();
            return ok("结构替换完成: " + machineDef.name + " → " + machineDef2.name, placedNodeFindNode.id);
        }
    }

    private String sanitizeRegionsJson(String raw) {
        if (raw == null || raw.isEmpty() || raw.length() > 32768) return "[]";
        try {
            List<Object> arr = MiniJson.asList(MiniJson.parse(raw));
            StringJoiner out = new StringJoiner(",", "[", "]");
            int cnt = 0;
            for (Object o : arr) {
                if (cnt >= 64) break;
                Map<String, Object> m = MiniJson.asMap(o);
                int z = MiniJson.asInt(m.get("z"), -1);
                int x = MiniJson.asInt(m.get("x"), -1);
                int y = MiniJson.asInt(m.get("y"), -1);
                int w = MiniJson.asInt(m.get("w"), 0);
                int h = MiniJson.asInt(m.get("h"), 0);
                String name = MiniJson.asStr(m.get("name"), "").trim();
                if (name.length() > 24) name = name.substring(0, 24);
                if (z < 0 || z >= 4 || w <= 0 || h <= 0 || x < 0 || y < 0 || x >= MAX_GRID || y >= MAX_GRID || name.isEmpty()) continue;
                w = Math.min(w, MAX_GRID - x);
                h = Math.min(h, MAX_GRID - y);
                String color = MiniJson.asStr(m.get("color"), "#ffea00");
                if (!color.matches("^#[0-9a-fA-F]{6}$")) color = "#ffea00";
                out.add("{\"z\":" + z + ",\"x\":" + x + ",\"y\":" + y + ",\"w\":" + w + ",\"h\":" + h
                    + ",\"name\":\"" + MiniJson.escape(name) + "\",\"color\":\"" + color + "\"}");
                cnt++;
            }
            return out.toString();
        } catch (Exception ignored) {
            return "[]";
        }
    }

    private String setRegions(String raw) {
        if (raw == null || raw.length() > 32768) return err("区域列表过大");
        zoneRegions = sanitizeRegionsJson(raw);
        return ok("已保存命名区域", 0);
    }

    private List<PlacedNode> parseNodeIdList(String csv) {
        List<PlacedNode> list = new ArrayList<>();
        Set<Integer> seen = new HashSet<>();
        if (csv == null || csv.trim().isEmpty()) return list;
        for (String tok : csv.split(",")) {
            tok = tok.trim();
            if (tok.isEmpty()) continue;
            try {
                int nid = Integer.parseInt(tok);
                if (!seen.add(nid)) continue;
                PlacedNode n = findNode(nid);
                if (n != null) list.add(n);
            } catch (NumberFormatException ignored) {}
        }
        return list;
    }

    private String batchMove(String payload) {
        // payload: "dx,dy|id1,id2,..."
        String[] parts = (payload == null ? "" : payload).split("\\|", 2);
        if (parts.length != 2) return err("移动参数无效");
        String[] dxy = parts[0].split(",");
        if (dxy.length != 2) return err("偏移无效");
        int dx, dy;
        try {
            dx = Integer.parseInt(dxy[0].trim());
            dy = Integer.parseInt(dxy[1].trim());
        } catch (NumberFormatException e) { return err("偏移无效"); }
        List<PlacedNode> sel = parseNodeIdList(parts[1]);
        if (sel.isEmpty()) return err("未选中机器");
        Set<Integer> selIds = new HashSet<>();
        for (PlacedNode n : sel) selIds.add(n.id);
        int z0 = sel.get(0).zone;
        for (PlacedNode n : sel) {
            if (n.zone != z0) return err("仅支持同车间内整批移动");
            MachineDef m = machines[n.machineIdx];
            int nx = n.x + dx, ny = n.y + dy;
            if (nx < 0 || ny < 0 || nx + m.w > zoneSize[n.zone] || ny + m.h > zoneSize[n.zone]) {
                return err("整批移动取消：#" + n.id + " 将越界");
            }
            for (PlacedNode other : nodes) {
                if (other.zone != n.zone || selIds.contains(other.id)) continue;
                MachineDef om = machines[other.machineIdx];
                if (nx < other.x + om.w && nx + m.w > other.x && ny < other.y + om.h && ny + m.h > other.y) {
                    return err("整批移动取消：#" + n.id + " 与 #" + other.id + " 碰撞");
                }
            }
        }
        for (PlacedNode n : sel) { n.x += dx; n.y += dy; }
        recomputeWallsharing();
        return ok("已整批移动 " + sel.size() + " 台机器", sel.size());
    }

    private String batchRemove(String csv) {
        List<PlacedNode> sel = parseNodeIdList(csv);
        if (sel.isEmpty()) return err("未选中机器");
        Map<String, Integer> pendingStock = new HashMap<>(machineStock);
        for (PlacedNode n : sel) {
            if (processor.busy(n)) return err("整批拆除取消：#" + n.id + " 有进行中的 ME 订单");
            MachineDef m = machines[n.machineIdx];
            int normal = Math.max(0, n.stackCount - n.legacyCount);
            if (normal > 0) {
                if (n.voltageTier > m.minTier) {
                    int paid = Math.max(0, Math.min(normal, n.paidVariants));
                    int unpaid = normal - paid;
                    if (paid > 0) {
                        String k = machKey(m.id, n.voltageTier);
                        int next = pendingStock.getOrDefault(k, 0) + paid;
                        if (next > MACHINE_CAP) return err("整批拆除取消：机器库存已满");
                        pendingStock.put(k, next);
                    }
                    if (unpaid > 0) {
                        String k = machKey(m.id, m.minTier);
                        int next = pendingStock.getOrDefault(k, 0) + unpaid;
                        if (next > MACHINE_CAP) return err("整批拆除取消：机器库存已满");
                        pendingStock.put(k, next);
                    }
                } else {
                    String k = machKey(m.id, n.voltageTier);
                    int next = pendingStock.getOrDefault(k, 0) + normal;
                    if (next > MACHINE_CAP) return err("整批拆除取消：机器库存已满");
                    pendingStock.put(k, next);
                }
            }
        }
        for (PlacedNode n : sel) removeNode(n.id);
        return ok("已整批拆除 " + sel.size() + " 组机器（已全额返还）", sel.size());
    }

    private boolean isBoilerOnly(MachineDef m) {
        if (m.allowedRecipes == null || m.allowedRecipes.length == 0) return false;
        for (int ri : m.allowedRecipes) {
            RecipeDef r = recipes[ri];
            if (r.eu >= 0 && r.steam >= 0) return false;
        }
        return true;
    }

    private String batchAe(String csv, boolean link) {
        List<PlacedNode> sel = parseNodeIdList(csv);
        if (sel.isEmpty()) return err("未选中机器");
        int changed = 0, skipped = 0;
        for (PlacedNode n : sel) {
            MachineDef m = machines[n.machineIdx];
            if (m.generator || isStorageMachine(m) || processor.busy(n) || (link && (n.orderItem >= 0 || n.oreAuto))) { skipped++; continue; }
            if (n.cpu != link) { n.cpu = link; changed++; }
        }
        return ok((link ? "已接入 AE " : "已断开 AE ") + changed + " 台" + (skipped > 0 ? "（跳过不兼容/忙碌 " + skipped + " 台）" : ""), changed);
    }

    private String stringSetToJson(Set<String> set) {
        StringJoiner j = new StringJoiner(",", "[", "]");
        for (String s : set) j.add("\"" + MiniJson.escape(s) + "\"");
        return j.toString();
    }

    private String waitReasonLabel(PlacedNode n) {
        switch (n.waitReason) {
            case WR_NO_INPUT: return "无料";
            case WR_PULL_BLOCK: return "拉取受限";
            case WR_OUTPUT_FULL: return "输出堵塞";
            case WR_NO_RECIPE: return "配方不可用";
            case WR_COND_STOP: return "条件停机";
            case WR_LOW_POWER: return "缺电/缺蒸汽";
            case WR_LOW_COIL: return "线圈不足";
            case WR_LOW_VOLT: return "电压不足";
            case WR_WAIT_AE: return "等待 AE 任务";
            case WR_TARGET: return "已达目标";
            case WR_PAUSED: return "手动暂停";
            default: return n.status == ST_RUNNING ? "运行中" : "待命";
        }
    }

    /** A06/A07/M02/M03/M05 按需返回单台机器高级设置与诊断，避免拖慢 6400 台主快照 */
    private String nodeAdvJson(PlacedNode n) {
        if (n == null) return err("机器不存在");
        MachineDef m = machines[n.machineIdx];
        int eff = effectiveTier(n);
        Set<String> loopRecs = new HashSet<>();
        Set<String> unreachableRecs = new HashSet<>();
        for (int idx : m.allowedRecipes) {
            RecipeDef r = recipes[idx];
            if (r.eu < 0 || r.steam < 0) continue;
            // 检测自循环（输入与输出重合且净产 <= 0）
            for (int k = 0; k < r.inItems.length; k++) {
                int inId = r.inItems[k];
                for (int ok = 0; ok < r.outItems.length; ok++) {
                    if (r.outItems[ok] == inId && r.outQtys[ok] * effectiveChance(r, ok, n.mode) >= r.inQtys[k] - 1e-9) {
                        loopRecs.add(r.id);
                    }
                }
            }
            if (r.coilReq > coilTier || !supports(m, eff, r) || n.banRecipes.contains(r.id)) {
                unreachableRecs.add(r.id);
            }
        }
        String waitDetail = waitReasonLabel(n);
        if (n.waitReason == WR_PULL_BLOCK && n.bottleneckItem >= 0 && n.bottleneckItem < itemIds.length) {
            String bid = itemIds[n.bottleneckItem];
            if (!n.pullAllow.isEmpty() && !n.pullAllow.contains(bid)) waitDetail += "（不在白名单）";
            else if (n.pullBlock.contains(bid)) waitDetail += "（在黑名单）";
            else if (n.minInputKeep.containsKey(bid)) waitDetail += "（低于最低保留）";
        } else if (n.waitReason == WR_COND_STOP) {
            waitDetail += n.condType == 2 ? "（本机电池阈值）" : "（库存阈值）";
        }
        String curRecId = (n.cpu && processor.activeRecipe(n) >= 0) ? recipes[processor.activeRecipe(n)].id
            : (n.oreAuto && n.oreActive >= 0 ? recipes[n.oreActive].id : (n.recipeIdx >= 0 ? recipes[n.recipeIdx].id : ""));
        String condItemId = (n.condItem >= 0 && n.condItem < itemIds.length) ? itemIds[n.condItem] : "";
        return "{\"ok\":true,\"id\":" + n.id +
            ",\"mId\":\"" + MiniJson.escape(m.id) + "\"" +
            ",\"curRec\":\"" + MiniJson.escape(curRecId) + "\"" +
            ",\"recipeReason\":\"" + MiniJson.escape(n.recipeReason == null ? "" : n.recipeReason) + "\"" +
            ",\"waitReason\":" + n.waitReason +
            ",\"waitLabel\":\"" + MiniJson.escape(waitDetail) + "\"" +
            ",\"bottleneck\":\"" + (n.bottleneckItem >= 0 && n.bottleneckItem < itemIds.length ? MiniJson.escape(itemIds[n.bottleneckItem]) : "") + "\"" +
            ",\"pullAllow\":" + stringSetToJson(n.pullAllow) +
            ",\"pullBlock\":" + stringSetToJson(n.pullBlock) +
            ",\"minKeep\":" + mapToJson(n.minInputKeep) +
            ",\"prefRec\":" + stringSetToJson(n.prefRecipes) +
            ",\"banRec\":" + stringSetToJson(n.banRecipes) +
            ",\"routePolicy\":" + n.routePolicy +
            ",\"condType\":" + n.condType +
            ",\"condItem\":\"" + MiniJson.escape(condItemId) + "\"" +
            ",\"condStart\":" + round2(n.condStart) +
            ",\"condStop\":" + round2(n.condStop) +
            ",\"condHold\":" + n.condHold +
            ",\"loopRecs\":" + stringSetToJson(loopRecs) +
            ",\"unreachableRecs\":" + stringSetToJson(unreachableRecs) +
            ",\"isGen\":" + m.generator +
            ",\"fuelAuto\":" + n.fuelAuto +
            ",\"fuelOrder\":" + stringSetToJson(new java.util.LinkedHashSet<>(n.fuelOrder)) +
            ",\"fuelKeep\":" + mapToJson(n.fuelKeep) +
            "}";
    }

    private String setNodeAdv(PlacedNode n, String json) {
        if (n == null) return err("机器不存在");
        try {
            Map<String, Object> cfg = MiniJson.asMap(MiniJson.parse(json));
            MachineDef m = machines[n.machineIdx];
            Set<String> validRecs = new HashSet<>();
            for (int ri : m.allowedRecipes) validRecs.add(recipes[ri].id);
            if (cfg.containsKey("pullAllow")) {
                Set<String> next = new java.util.LinkedHashSet<>();
                for (Object o : MiniJson.asList(cfg.get("pullAllow"))) {
                    String s = String.valueOf(o).trim();
                    if (!s.isEmpty() && itemMap.containsKey(s)) next.add(s);
                }
                n.pullAllow.clear();
                n.pullAllow.addAll(next);
            }
            if (cfg.containsKey("pullBlock")) {
                Set<String> next = new java.util.LinkedHashSet<>();
                for (Object o : MiniJson.asList(cfg.get("pullBlock"))) {
                    String s = String.valueOf(o).trim();
                    if (!s.isEmpty() && itemMap.containsKey(s)) next.add(s);
                }
                n.pullBlock.clear();
                n.pullBlock.addAll(next);
            }
            if (cfg.containsKey("minKeep") && cfg.get("minKeep") instanceof Map) {
                Map<String, Double> next = new LinkedHashMap<>();
                for (Map.Entry<String, Object> e : MiniJson.asMap(cfg.get("minKeep")).entrySet()) {
                    double v = MiniJson.asDouble(e.getValue(), 0);
                    if (itemMap.containsKey(e.getKey()) && Double.isFinite(v) && v > 0) {
                        next.put(e.getKey(), Math.min(1e12, v));
                    }
                }
                n.minInputKeep.clear();
                n.minInputKeep.putAll(next);
            }
            if (cfg.containsKey("prefRec")) {
                Set<String> next = new java.util.LinkedHashSet<>();
                for (Object o : MiniJson.asList(cfg.get("prefRec"))) {
                    String s = String.valueOf(o).trim();
                    if (validRecs.contains(s)) next.add(s);
                }
                n.prefRecipes.clear();
                n.prefRecipes.addAll(next);
            }
            if (cfg.containsKey("banRec")) {
                Set<String> next = new java.util.LinkedHashSet<>();
                for (Object o : MiniJson.asList(cfg.get("banRec"))) {
                    String s = String.valueOf(o).trim();
                    if (validRecs.contains(s)) next.add(s);
                }
                n.banRecipes.clear();
                n.banRecipes.addAll(next);
                n.prefRecipes.removeAll(n.banRecipes);
            }
            if (cfg.containsKey("routePolicy")) {
                int rp = MiniJson.asInt(cfg.get("routePolicy"), 0);
                n.routePolicy = (rp >= 0 && rp <= 3) ? rp : 0;
            }
            if (cfg.containsKey("condType")) {
                int ct = MiniJson.asInt(cfg.get("condType"), 0);
                n.condType = (ct >= 0 && ct <= 3) ? ct : 0;
                if (n.condType == 0) {
                    n.condItem = -1;
                    n.condStart = 0;
                    n.condStop = 0;
                    n.condHold = false;
                } else {
                    String ciStr = MiniJson.asStr(cfg.get("condItem"), "");
                    Integer ci = itemMap.get(ciStr);
                    if (n.condType == 3 && ci == null && n.recipeIdx >= 0 && recipes[n.recipeIdx].outItems.length > 0) {
                        ci = recipes[n.recipeIdx].outItems[0];
                    }
                    n.condItem = (n.condType == 2) ? -1 : (ci != null ? ci : -1);
                    n.condStart = Math.max(0, Math.min(n.condType == 2 ? 100.0 : 1e12, MiniJson.asDouble(cfg.get("condStart"), 0)));
                    n.condStop = Math.max(0, Math.min(n.condType == 2 ? 100.0 : 1e12, MiniJson.asDouble(cfg.get("condStop"), 0)));
                    n.condHold = false;
                }
            }
            if (m.generator && cfg.containsKey("fuelAuto")) {
                n.fuelAuto = MiniJson.asBool(cfg.get("fuelAuto"), false);
            }
            if (m.generator && cfg.containsKey("fuelOrder")) {
                List<String> next = new ArrayList<>();
                Set<String> seen = new HashSet<>();
                for (Object o : MiniJson.asList(cfg.get("fuelOrder"))) {
                    String s = String.valueOf(o).trim();
                    if (validRecs.contains(s) && recipes[recipeMap.get(s)].eu < 0 && seen.add(s)) next.add(s);
                }
                n.fuelOrder.clear();
                n.fuelOrder.addAll(next);
            }
            if (m.generator && cfg.containsKey("fuelKeep") && cfg.get("fuelKeep") instanceof Map) {
                Map<String, Double> next = new LinkedHashMap<>();
                for (Map.Entry<String, Object> e : MiniJson.asMap(cfg.get("fuelKeep")).entrySet()) {
                    double v = MiniJson.asDouble(e.getValue(), 0);
                    if (itemMap.containsKey(e.getKey()) && Double.isFinite(v) && v > 0)
                        next.put(e.getKey(), Math.min(1e12, v));
                }
                n.fuelKeep.clear();
                n.fuelKeep.putAll(next);
            }
            return ok("已保存机器高级设置", n.id);
        } catch (Exception ex) {
            return err("高级设置格式无效");
        }
    }

    /** A07: 同型号设备批量接入/断开 ME 或批量设置样板锁，预览不兼容设备及原因 */
    private String batchModelAe(String json) {
        try {
            Map<String, Object> cfg = MiniJson.asMap(MiniJson.parse(json));
            int srcId = MiniJson.asInt(cfg.get("nodeId"), -1);
            PlacedNode src = findNode(srcId);
            if (src == null) return err("源机器不存在");
            String op = MiniJson.asStr(cfg.get("op"), "link");
            boolean preview = MiniJson.asBool(cfg.get("preview"), true);
            MachineDef m = machines[src.machineIdx];
            int total = 0, compatible = 0, changed = 0;
            StringJoiner incompat = new StringJoiner(",", "[", "]");
            for (PlacedNode n : nodes) {
                if (n.machineIdx != src.machineIdx) continue;
                total++;
                String reason = "";
                if ("link".equals(op) || "unlink".equals(op)) {
                    boolean want = "link".equals(op);
                    if (m.generator || isStorageMachine(m) || isBoilerOnly(m)) reason = "发电/锅炉/储能不支持接入 ME";
                    else if (processor.busy(n)) reason = "正在执行 ME 订单";
                    else if (want && n.orderItem >= 0) reason = "有独立库存订单";
                    else if (want && n.oreAuto) reason = "开启了矿物轮换";
                    else if (want) {
                        boolean usable = false;
                        for (int ri : m.allowedRecipes) {
                            RecipeDef r = recipes[ri];
                            if (r.eu >= 0 && r.steam >= 0 && supports(m, effectiveTier(n), r)) { usable = true; break; }
                        }
                        if (!usable) reason = "当前电压无可用加工配方";
                    }
                    if (reason.isEmpty()) {
                        compatible++;
                        if (n.cpu != want) {
                            if (!preview) n.cpu = want;
                            changed++;
                        }
                    }
                } else if ("lock".equals(op) || "unlock".equals(op)) {
                    boolean want = "lock".equals(op);
                    if (!n.cpu) reason = "未接入 ME";
                    else if (want && n.recipeIdx < 0) reason = "未选定手选样板配方";
                    else if (want && n.banRecipes.contains(recipes[n.recipeIdx].id)) reason = "当前手选配方已被禁用";
                    if (reason.isEmpty()) {
                        compatible++;
                        if (n.patternLock != want) {
                            if (!preview) n.patternLock = want;
                            changed++;
                        }
                    }
                } else {
                    return err("未知批量操作");
                }
                if (!reason.isEmpty()) {
                    incompat.add("{\"id\":" + n.id + ",\"zone\":" + n.zone + ",\"reason\":\"" + MiniJson.escape(reason) + "\"}");
                }
            }
            String opName = "link".equals(op) ? "接入 ME" : ("unlink".equals(op) ? "断开 ME" : ("lock".equals(op) ? "锁定样板" : "解锁样板"));
            return "{\"ok\":true,\"preview\":" + preview + ",\"op\":\"" + op + "\",\"total\":" + total +
                ",\"compatible\":" + compatible + ",\"changed\":" + changed + ",\"incompat\":" + incompat +
                ",\"msg\":\"" + (preview ? "预览完成：" : "已执行：") + opName + " " + changed + " 台（兼容 " + compatible + "/" + total + "）\"}";
        } catch (Exception ex) {
            return err("批量 AE 请求无效");
        }
    }

    /** M02: 将源机器拉取白/黑名单与最低库存批量应用到同型号设备，先预览冲突 */
    private String batchModelAdv(String json, boolean apply) {
        try {
            Map<String, Object> cfg = MiniJson.asMap(MiniJson.parse(json));
            PlacedNode src = findNode(MiniJson.asInt(cfg.get("nodeId"), -1));
            if (src == null) return err("源机器不存在");
            int affected = 0;
            StringJoiner conflicts = new StringJoiner(",", "[", "]");
            for (PlacedNode n : nodes) {
                if (n.machineIdx != src.machineIdx || n.id == src.id) continue;
                affected++;
                List<String> reasons = new ArrayList<>();
                if (!n.pullAllow.isEmpty() && !n.pullAllow.equals(src.pullAllow)) reasons.add("已有不同白名单");
                if (!n.pullBlock.isEmpty() && !n.pullBlock.equals(src.pullBlock)) reasons.add("已有不同黑名单");
                if (!n.minInputKeep.isEmpty() && !n.minInputKeep.equals(src.minInputKeep)) reasons.add("已有不同最低库存");
                if (!src.pullAllow.isEmpty() && n.recipeIdx >= 0) {
                    boolean matches = false;
                    for (int ri : recipes[n.recipeIdx].inItems) if (src.pullAllow.contains(itemIds[ri])) matches = true;
                    if (!matches && recipes[n.recipeIdx].inItems.length > 0) reasons.add("与当前配方原料无交集");
                }
                if (!reasons.isEmpty()) {
                    conflicts.add("{\"id\":" + n.id + ",\"zone\":" + n.zone + ",\"reason\":\"" + MiniJson.escape(String.join("；", reasons)) + "\"}");
                }
                if (apply) {
                    n.pullAllow.clear(); n.pullAllow.addAll(src.pullAllow);
                    n.pullBlock.clear(); n.pullBlock.addAll(src.pullBlock);
                    n.minInputKeep.clear(); n.minInputKeep.putAll(src.minInputKeep);
                }
            }
            return "{\"ok\":true,\"applied\":" + apply + ",\"affected\":" + affected + ",\"conflicts\":" + conflicts +
                ",\"msg\":\"" + (apply ? "已应用拉取策略至 " + affected + " 台同型号设备" : "预览：" + affected + " 台同型号设备") + "\"}";
        } catch (Exception ex) {
            return err("拉取策略批量参数无效");
        }
    }

    /** M04: 按勾选项复制机器设置，逐项跳过不兼容项并解释原因 */
    private String copyNodeSettings(String json, boolean apply) {
        try {
            Map<String, Object> cfg = MiniJson.asMap(MiniJson.parse(json));
            PlacedNode src = findNode(MiniJson.asInt(cfg.get("srcId"), -1));
            if (src == null) return err("源机器不存在");
            List<Object> tList = MiniJson.asList(cfg.get("targets"));
            Map<String, Object> flags = MiniJson.asMap(cfg.get("flags"));
            boolean fRec = MiniJson.asBool(flags.get("recipe"), false);
            boolean fCir = MiniJson.asBool(flags.get("circuit"), false);
            boolean fMode = MiniJson.asBool(flags.get("mode"), false);
            boolean fLim = MiniJson.asBool(flags.get("limit"), false);
            boolean fCpu = MiniJson.asBool(flags.get("cpu"), false);
            boolean fPri = MiniJson.asBool(flags.get("priority"), false);
            boolean fLists = MiniJson.asBool(flags.get("lists"), false);
            boolean fOrder = MiniJson.asBool(flags.get("order"), false);
            boolean fAdv = MiniJson.asBool(flags.get("adv"), false);
            int targetCount = 0, copiedNodes = 0, skippedItems = 0;
            StringJoiner skips = new StringJoiner(",", "[", "]");
            Set<Integer> seen = new java.util.LinkedHashSet<>();
            for (Object o : tList) {
                int tid = MiniJson.asInt(o, -1);
                if (tid == src.id || !seen.add(tid)) continue;
                PlacedNode dst = findNode(tid);
                if (dst == null) continue;
                targetCount++;
                MachineDef dm = machines[dst.machineIdx];
                boolean anyOk = false;
                if (fRec || fCir) {
                    if (processor.busy(dst)) {
                        skips.add("{\"id\":" + dst.id + ",\"field\":\"配方/电路\",\"reason\":\"正在执行 ME 订单\"}"); skippedItems++;
                    } else if (dst.oreAuto) {
                        skips.add("{\"id\":" + dst.id + ",\"field\":\"配方/电路\",\"reason\":\"开启了矿物轮换\"}"); skippedItems++;
                    } else if (src.recipeIdx < 0) {
                        skips.add("{\"id\":" + dst.id + ",\"field\":\"配方/电路\",\"reason\":\"源机器未选配方\"}"); skippedItems++;
                    } else {
                        RecipeDef sr = recipes[src.recipeIdx];
                        if (fRec) {
                            if (!compatible(dm, src.recipeIdx)) {
                                skips.add("{\"id\":" + dst.id + ",\"field\":\"配方\",\"reason\":\"机型不兼容\"}"); skippedItems++;
                            } else if (!supports(dm, effectiveTier(dst), sr)) {
                                skips.add("{\"id\":" + dst.id + ",\"field\":\"配方\",\"reason\":\"目标电压不足\"}"); skippedItems++;
                            } else {
                                if (apply) dst.recipeIdx = src.recipeIdx;
                                anyOk = true;
                            }
                        } else if (fCir) {
                            // 仅匹配电路：找同机型、输入输出相近或同电路号配方
                            int matchIdx = -1;
                            for (int ri : dm.allowedRecipes) {
                                if (recipes[ri].circuit == sr.circuit && supports(dm, effectiveTier(dst), recipes[ri])) {
                                    if (ri == src.recipeIdx) { matchIdx = ri; break; }
                                    if (matchIdx < 0) matchIdx = ri;
                                }
                            }
                            if (matchIdx < 0) {
                                skips.add("{\"id\":" + dst.id + ",\"field\":\"电路\",\"reason\":\"无匹配电路配方\"}"); skippedItems++;
                            } else {
                                if (apply) dst.recipeIdx = matchIdx;
                                anyOk = true;
                            }
                        }
                    }
                }
                if (fMode) {
                    if (!dm.isMulti) {
                        skips.add("{\"id\":" + dst.id + ",\"field\":\"工作模式\",\"reason\":\"仅多方块支持\"}"); skippedItems++;
                    } else if ("fission_reactor".equals(dm.id) != "fission_reactor".equals(machines[src.machineIdx].id)) {
                        skips.add("{\"id\":" + dst.id + ",\"field\":\"工作模式\",\"reason\":\"裂变堆模式与其他多方块不互通\"}"); skippedItems++;
                    } else if (processor.busy(dst)) {
                        skips.add("{\"id\":" + dst.id + ",\"field\":\"工作模式\",\"reason\":\"正在执行 ME 订单\"}"); skippedItems++;
                    } else {
                        if (apply) {
                            if ("fission_reactor".equals(dm.id)) dst.continuousRods = src.continuousRods;
                            else dst.mode = src.mode;
                        }
                        anyOk = true;
                    }
                }
                if (fLim) {
                    if (!dm.isMulti) {
                        skips.add("{\"id\":" + dst.id + ",\"field\":\"并行上限\",\"reason\":\"仅多方块支持\"}"); skippedItems++;
                    } else {
                        if (apply) dst.parallelLimit = src.parallelLimit;
                        anyOk = true;
                    }
                }
                if (fCpu) {
                    if (dm.generator || isStorageMachine(dm) || isBoilerOnly(dm)) {
                        skips.add("{\"id\":" + dst.id + ",\"field\":\"AE 接入\",\"reason\":\"发电/锅炉/储能不支持\"}"); skippedItems++;
                    } else if (processor.busy(dst)) {
                        skips.add("{\"id\":" + dst.id + ",\"field\":\"AE 接入\",\"reason\":\"正在执行 ME 订单\"}"); skippedItems++;
                    } else if (src.cpu && (dst.orderItem >= 0 || dst.oreAuto)) {
                        skips.add("{\"id\":" + dst.id + ",\"field\":\"AE 接入\",\"reason\":\"有独立订单或矿物轮换\"}"); skippedItems++;
                    } else {
                        if (apply) { dst.cpu = src.cpu; dst.patternLock = src.cpu && src.patternLock && dst.recipeIdx >= 0; }
                        anyOk = true;
                    }
                }
                if (fPri) { if (apply) dst.priority = src.priority; anyOk = true; }
                if (fLists) {
                    if (apply) {
                        dst.pullAllow.clear(); dst.pullAllow.addAll(src.pullAllow);
                        dst.pullBlock.clear(); dst.pullBlock.addAll(src.pullBlock);
                        dst.minInputKeep.clear(); dst.minInputKeep.putAll(src.minInputKeep);
                    }
                    anyOk = true;
                }
                if (fOrder) {
                    if (dst.cpu || dst.oreAuto) {
                        skips.add("{\"id\":" + dst.id + ",\"field\":\"库存目标\",\"reason\":\"ME 模式或矿物轮换不支持\"}"); skippedItems++;
                    } else if (src.orderItem < 0) {
                        if (apply) { dst.orderItem = -1; dst.target = 0; dst.batchOrder = false; }
                        anyOk = true;
                    } else {
                        int effRec = (apply && fRec) ? dst.recipeIdx : (fRec && compatible(dm, src.recipeIdx) ? src.recipeIdx : dst.recipeIdx);
                        boolean hasOut = false;
                        if (effRec >= 0) {
                            for (int oi : recipes[effRec].outItems) if (oi == src.orderItem) hasOut = true;
                        }
                        if (!hasOut) {
                            skips.add("{\"id\":" + dst.id + ",\"field\":\"库存目标\",\"reason\":\"目标配方不产出该物品\"}"); skippedItems++;
                        } else {
                            if (apply) { dst.orderItem = src.orderItem; dst.target = src.target; dst.batchOrder = src.batchOrder; }
                            anyOk = true;
                        }
                    }
                }
                if (fAdv) {
                    if (apply) {
                        dst.prefRecipes.clear();
                        dst.banRecipes.clear();
                        for (int ri : dm.allowedRecipes) {
                            String rid = recipes[ri].id;
                            if (src.prefRecipes.contains(rid)) dst.prefRecipes.add(rid);
                            if (src.banRecipes.contains(rid)) dst.banRecipes.add(rid);
                        }
                        dst.routePolicy = src.routePolicy;
                        dst.condType = src.condType;
                        dst.condItem = src.condItem;
                        dst.condStart = src.condStart;
                        dst.condStop = src.condStop;
                        dst.condHold = false;
                    }
                    anyOk = true;
                }
                if (anyOk) copiedNodes++;
            }
            return "{\"ok\":true,\"applied\":" + apply + ",\"targets\":" + targetCount + ",\"copied\":" + copiedNodes +
                ",\"skippedItems\":" + skippedItems + ",\"skips\":" + skips +
                ",\"msg\":\"" + (apply ? "已复制设置至 " + copiedNodes + "/" + targetCount + " 台" : "预览：可更新 " + copiedNodes + "/" + targetCount + " 台") +
                (skippedItems > 0 ? "（跳过 " + skippedItems + " 项不兼容设置）" : "") + "\"}";
        } catch (Exception ex) {
            return err("复制设置参数无效");
        }
    }

    private String mapToJson(Map<String, Double> map) {
        StringJoiner j = new StringJoiner(",", "{", "}");
        for (Map.Entry<String, Double> e : map.entrySet()) {
            if (e.getValue() > 1e-9) j.add("\"" + MiniJson.escape(e.getKey()) + "\":" + (Math.round(e.getValue() * 100.0) / 100.0));
        }
        return j.toString();
    }

    private String batchUpgrade(String csv, int modeVal) {
        // modeVal == -99: preview +1 tier each; modeVal == -1: apply +1 tier each; modeVal >= 0: apply to target tier
        boolean preview = (modeVal == -99 || modeVal <= -2);
        int fixedTarget = modeVal >= 0 ? modeVal : -1;
        List<PlacedNode> sel = parseNodeIdList(csv);
        if (sel.isEmpty()) return err("未选中机器");
        Map<String, Double> totalCost = new LinkedHashMap<>();
        Map<String, Double> totalRefund = new LinkedHashMap<>();
        List<PlacedNode> targets = new ArrayList<>();
        List<Integer> targetTiers = new ArrayList<>();
        int skipped = 0;
        for (PlacedNode n : sel) {
            MachineDef m = machines[n.machineIdx];
            if (m.steamOnly || isStorageMachine(m)) { skipped++; continue; }
            int to = fixedTarget >= 0 ? fixedTarget : n.voltageTier + 1;
            if (to <= n.voltageTier || to > m.maxTier) { skipped++; continue; }
            if (n.voltageTier < m.minTier) { skipped++; continue; }
            for (int t = n.voltageTier + 1; t <= to; t++) {
                Map<String, Double> stepCost = upgradeCostMap(m, t);
                for (Map.Entry<String, Double> e : stepCost.entrySet()) {
                    totalCost.merge(e.getKey(), e.getValue() * n.stackCount, Double::sum);
                }
            }
            if (n.dualHatch == 2) {
                String oldPort = powerPort(m, energyHatchIdForTier(n.voltageTier));
                totalRefund.merge(oldPort, (double) n.stackCount, Double::sum);
            }
            if (n.batLvl > 0) {
                int bCnt = BAT_TOTAL_REFUND[Math.min(4, n.batLvl)];
                if (bCnt > 0) totalRefund.merge(batteryItemForTier(n.voltageTier), (double) bCnt, Double::sum);
            }
            targets.add(n);
            targetTiers.add(to);
        }
        Map<String, Double> miss = new LinkedHashMap<>();
        for (Map.Entry<String, Double> e : totalCost.entrySet()) {
            Integer idx = itemMap.get(e.getKey());
            double have = idx == null ? 0.0 : totalAvail(idx);
            if (have + 1e-6 < e.getValue()) miss.put(e.getKey(), e.getValue() - have);
        }
        if (preview) {
            return "{\"ok\":true,\"preview\":true,\"count\":" + targets.size() + ",\"skipped\":" + skipped
                + ",\"canAfford\":" + (miss.isEmpty() && !targets.isEmpty())
                + ",\"cost\":" + mapToJson(totalCost)
                + ",\"refund\":" + mapToJson(totalRefund)
                + ",\"miss\":" + mapToJson(miss) + "}";
        }
        if (targets.isEmpty()) return err("没有可升压的选中机器");
        if (!miss.isEmpty()) {
            return "{\"ok\":false,\"msg\":\"材料不足，整批升压已取消（未扣料）\",\"miss\":" + mapToJson(miss) + "}";
        }
        for (Map.Entry<String, Double> e : totalCost.entrySet()) {
            Integer idx = itemMap.get(e.getKey());
            if (idx != null) spendWithCache(idx, e.getValue());
        }
        for (int i = 0; i < targets.size(); i++) {
            PlacedNode n = targets.get(i);
            MachineDef m = machines[n.machineIdx];
            int to = targetTiers.get(i);
            refundDualHatch(n, n.stackCount);
            refundNodeBattery(n);
            n.voltageTier = to;
            n.dualHatch = (m.isMulti && !isStorageMachine(m) && to >= 2 && to < 11 && hasBuiltinDualHatch(m, to)) ? 1 : 0;
            n.paidVariants = Math.max(n.paidVariants, 0);
        }
        recomputeWallsharing();
        return ok("已整批升压 " + targets.size() + " 组机器" + (skipped > 0 ? "（跳过 " + skipped + " 组）" : ""), targets.size());
    }

    private String applyBlueprint(String json, boolean confirm) {
        try {
            Map<String, Object> bp = MiniJson.asMap(MiniJson.parse(json));
            int z = MiniJson.asInt(bp.get("z"), -1);
            int ox = MiniJson.asInt(bp.get("x"), -1);
            int oy = MiniJson.asInt(bp.get("y"), -1);
            List<Object> items = MiniJson.asList(bp.get("items"));
            if (z < 0 || z >= 4 || ox < 0 || oy < 0 || items.isEmpty() || items.size() > 256) {
                return err("蓝图参数无效");
            }
            Map<String, Double> totalCost = new LinkedHashMap<>();
            Map<String, Integer> stockTemp = new HashMap<>(machineStock);
            List<int[]> rects = new ArrayList<>();
            List<String> mIds = new ArrayList<>();
            List<String> rIds = new ArrayList<>();
            List<Integer> vTiers = new ArrayList<>();
            List<Integer> limits = new ArrayList<>();
            List<Integer> modes = new ArrayList<>();
            int collides = 0;
            for (Object o : items) {
                Map<String, Object> it = MiniJson.asMap(o);
                String mId = MiniJson.asStr(it.get("m"), "");
                Integer mIdx = machineMap.get(mId);
                if (mIdx == null) return err("蓝图含未知机器: " + mId);
                MachineDef m = machines[mIdx];
                int vt = m.steamOnly ? m.minTier : MiniJson.asInt(it.get("vt"), m.minTier);
                if (vt < m.minTier || vt > m.maxTier) return err("蓝图电压越界: " + m.name);
                int nx = ox + MiniJson.asInt(it.get("dx"), 0);
                int ny = oy + MiniJson.asInt(it.get("dy"), 0);
                if (!isRectFree(z, nx, ny, m.w, m.h, -1)) collides++;
                for (int[] er : rects) {
                    if (nx < er[0] + er[2] && nx + m.w > er[0] && ny < er[1] + er[3] && ny + m.h > er[1]) { collides++; break; }
                }
                rects.add(new int[]{nx, ny, m.w, m.h});
                String k = machKey(m.id, vt);
                int held = stockTemp.getOrDefault(k, 0);
                if (held > 0) {
                    stockTemp.put(k, held - 1);
                } else {
                    for (int idx = 0; idx < m.costItems.length; idx++) {
                        totalCost.merge(itemIds[m.costItems[idx]], m.costQtys[idx], Double::sum);
                    }
                    for (int t = m.minTier + 1; t <= vt; t++) {
                        for (Map.Entry<String, Double> ce : upgradeCostMap(m, t).entrySet()) {
                            totalCost.merge(ce.getKey(), ce.getValue(), Double::sum);
                        }
                    }
                }
                mIds.add(m.id);
                rIds.add(MiniJson.asStr(it.get("r"), ""));
                vTiers.add(vt);
                limits.add(Math.max(0, MiniJson.asInt(it.get("limit"), 0)));
                modes.add(Math.max(0, MiniJson.asInt(it.get("mode"), 0)));
            }
            Map<String, Double> miss = new LinkedHashMap<>();
            for (Map.Entry<String, Double> e : totalCost.entrySet()) {
                Integer idx = itemMap.get(e.getKey());
                double have = idx == null ? 0.0 : totalAvail(idx);
                if (have + 1e-6 < e.getValue()) miss.put(e.getKey(), e.getValue() - have);
            }
            if (!confirm) {
                return "{\"ok\":true,\"preview\":true,\"count\":" + items.size() + ",\"collides\":" + collides
                    + ",\"canPlace\":" + (collides == 0 && miss.isEmpty())
                    + ",\"cost\":" + mapToJson(totalCost)
                    + ",\"miss\":" + mapToJson(miss) + "}";
            }
            if (collides > 0) return err("蓝图放置取消：存在 " + collides + " 处碰撞或越界");
            if (!miss.isEmpty()) return "{\"ok\":false,\"msg\":\"材料不足，蓝图整批放置已取消（未扣料）\",\"miss\":" + mapToJson(miss) + "}";
            for (Map.Entry<String, Double> e : totalCost.entrySet()) {
                Integer idx = itemMap.get(e.getKey());
                if (idx != null) spendWithCache(idx, e.getValue());
            }
            for (int i = 0; i < mIds.size(); i++) {
                String mId = mIds.get(i);
                int vt = vTiers.get(i);
                MachineDef m = machines[machineMap.get(mId)];
                if (getMachineStock(mId, vt) > 0) addMachineStock(mId, vt, -1);
                String rId = rIds.get(i);
                Integer rIdx = recipeMap.get(rId);
                if (rIdx == null || !compatible(m, rIdx) || !supports(m, vt, recipes[rIdx])) rId = "";
                int[] rc = rects.get(i);
                PlacedNode pn = placeNodeInternal(z, rc[0], rc[1], mId, rId, vt);
                pn.parallelLimit = limits.get(i);
                pn.mode = modes.get(i);
                pn.paidVariants = vt > m.minTier ? 1 : 0;
            }
            recomputeWallsharing();
            return ok("已整批部署蓝图（" + mIds.size() + " 台）", mIds.size());
        } catch (Exception e) {
            return err("蓝图解析失败: " + e.getMessage());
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
            if (this.zoneSize[i] >= MAX_GRID) {
                return err("该车间已扩至最大 40×40");
            }
            Integer num = this.itemMap.get("steel");
            double d = (this.zoneSize[i] - DEFAULT_GRID + 1) * 24.0d;
            if (totalAvail(num.intValue()) + 1e-6 < d) {
                return err("扩建车间需要 " + ((int) d) + " 钢锭");
            }
            spendWithCache(num.intValue(), d);
            int[] iArr = this.zoneSize;
            int i2 = Math.min(MAX_GRID, iArr[i] + 2);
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
                    return ok("工业高炉线圈已升级",++coilTier);
                }
                case "water": {
                    if(index<0||index>=8) return err("无效水线级别");
                    if(waterTuned[index]) return err("该级净化单元已调谐");
                    int grade=index+1;
                    Integer it=itemMap.get("water_g"+grade);
                    if(it==null||totalAvail(it)+1e-6<400) return err("需先产出 400 mB 该级超纯水方可完成调谐");
                    spendWithCache(it, 400); waterTuned[index]=true;
                    return ok("超纯水 G"+grade+" 调谐完成，产出 x3",index);
                }
                case "bee": {
                    if(beeTier>=5) return err("育蜂基因已达顶级");
                    int honey=itemMap.get("honey"),frame=itemMap.get("frenzy_frame");
                    double h=Math.pow(2.0,beeTier)*16.0,f=beeTier>=1?beeTier*2:0;
                    if(totalAvail(honey)+1e-6<h||(f>0&&totalAvail(frame)+1e-6<f)) return err("需要 "+(int)h+" 蜂蜜"+(f>0?" + "+(int)f+" 狂热蜂框":""));
                    spendWithCache(honey, h);
                    if(f>0)spendWithCache(frame, f);
                    beeTier++;
                    return ok("养蜂基因升至 Lv."+beeTier+"（全蜂房 ×"+(beeTier+1)+"）",beeTier);
                }
                case "crop": {
                    if(cropGene>=31) return err("作物基因已满 31/31/31");
                    int oil=itemMap.get("seed_oil");double cost=(cropGene*.4+1.0)*200.0;
                    if(totalAvail(oil)+1e-6<cost) return err("杂交选育需要 "+(int)cost+" mB 种子油");
                    spendWithCache(oil, cost); cropGene=Math.min(31,cropGene+5);
                    return ok("CropsNH 基因培育至 "+cropGene+"/"+cropGene+"/"+cropGene,cropGene);
                }
                case "godforge": {
                    if(godforgeLvl>=5) return err("诸神之锻炉升级树已全部点亮 (END)");
                    int shard=itemMap.get("graviton_shard");double cost=Math.pow(2.0,godforgeLvl)*16.0;
                    if(totalAvail(shard)+1e-6<cost) return err("需要 "+(int)cost+" 引力子碎片");
                    spendWithCache(shard, cost);++godforgeLvl;
                    return ok("诸神之锻炉升级点亮 Lv."+godforgeLvl+(godforgeLvl==5?" [END 达成!]":""),godforgeLvl);
                }
                case "eoh_comp": case "eoh_dil": case "eoh_stab": {
                    int level=key.equals("eoh_comp")?eohComp:key.equals("eoh_dil")?eohDil:eohStab;
                    if(level>=9) return err("该力场发生器已满 9 级");
                    int spacetime=itemMap.get("spacetime");double cost=level*300;
                    if(totalAvail(spacetime)+1e-6<cost) return err("需要 "+(int)cost+" mB 时空流体");
                    spendWithCache(spacetime, cost);
                    if(key.equals("eoh_comp"))eohComp++; else if(key.equals("eoh_dil"))eohDil++;else eohStab++;
                    return ok("鸿蒙之眼升级至 "+eohComp+"/"+eohDil+"/"+eohStab,level+1);
                }
                case "astral": {
                    if(astralArray>=8) return err("星辰阵列已达上限");
                    int uni=itemMap.get("universium");double cost=(astralArray+1)*300;
                    if(totalAvail(uni)+1e-6<cost) return err("安装星辰阵列需要 "+(int)cost+" mB 宇宙素");
                    spendWithCache(uni, cost);++astralArray;
                    return ok("星辰阵列已扩建至 x"+astralArray,astralArray);
                }
                case "storage": {
                    int step = Math.max(1, (int) Math.round(Math.log(Math.max(1.0, storageBonusMult)) / Math.log(4.0)) + 1);
                    int cellIdx = itemMap.get("ae_storage_cell");
                    int cableIdx = itemMap.get("ae_fluix_cable");
                    int steelIdx = itemMap.get("steel");
                    double cellNeed = Math.min(64.0, step * 2.0);
                    double cableNeed = Math.min(128.0, step * 4.0);
                    double steelNeed = Math.min(256.0, step * 16.0);
                    if (totalAvail(cellIdx) + 1e-6 < cellNeed || totalAvail(cableIdx) + 1e-6 < cableNeed || totalAvail(steelIdx) + 1e-6 < steelNeed) {
                        return err("扩容 ME 磁盘需要 " + (int) cellNeed + " ME存储组件 + " + (int) cableNeed + " ME玻璃线缆 + " + (int) steelNeed + " 钢");
                    }
                    spendWithCache(cellIdx, cellNeed);
                    spendWithCache(cableIdx, cableNeed);
                    spendWithCache(steelIdx, steelNeed);
                    storageBonusMult *= 4.0;
                    return ok("ME 仓储容量已扩容 x4", 0);
                }
                case "ae_cpu": {
                    if (aeCpuLvl >= CraftingCPU.CPU_TIERS.length - 1) return err("AE2 合成 CPU 已达上限（64 核 / UEV）");
                    int next = aeCpuLvl + 1;
                    Map<String, Double> cost = aeCpuCost(next);
                    for (Map.Entry<String, Double> e : cost.entrySet()) {
                        Integer idx = itemMap.get(e.getKey());
                        if (idx == null || totalAvail(idx) + 1e-6 < e.getValue()) return err("CPU 升级材料不足");
                    }
                    for (Map.Entry<String, Double> e : cost.entrySet()) {
                        Integer idx = itemMap.get(e.getKey());
                        if (idx != null) spendWithCache(idx, e.getValue());
                    }
                    aeCpuLvl = next;
                    return ok("AE2 合成 CPU 已升级至 " + getUnlockedCpus() + " 核", aeCpuLvl);
                }
                case "ae_parallel": {
                    if (aeParLvl >= 11) return err("AE2 并行处理已达上限（16384x / UEV）");
                    int next = aeParLvl + 1;
                    Map<String, Double> cost = aeParallelCost(next);
                    for (Map.Entry<String, Double> e : cost.entrySet()) {
                        Integer idx = itemMap.get(e.getKey());
                        if (idx == null || totalAvail(idx) + 1e-6 < e.getValue()) return err("并行升级材料不足");
                    }
                    for (Map.Entry<String, Double> e : cost.entrySet()) {
                        Integer idx = itemMap.get(e.getKey());
                        if (idx != null) spendWithCache(idx, e.getValue());
                    }
                    aeParLvl = next;
                    return ok("AE2 并行处理已升级至 " + getAeParallelMult() + "x", aeParLvl);
                }
                case "ae_cache": {
                    if (aeCacheLvl >= AE_CACHE_CAPS.length - 1) return err("AE2 合成缓存已达上限（16G / UIV）");
                    int next = aeCacheLvl + 1;
                    Map<String, Double> cost = aeCacheCost(next);
                    for (Map.Entry<String, Double> e : cost.entrySet()) {
                        Integer idx = itemMap.get(e.getKey());
                        if (idx == null || totalAvail(idx) + 1e-6 < e.getValue()) return err("缓存升级材料不足");
                    }
                    for (Map.Entry<String, Double> e : cost.entrySet()) {
                        Integer idx = itemMap.get(e.getKey());
                        if (idx != null) spendWithCache(idx, e.getValue());
                    }
                    aeCacheLvl = next;
                    return ok("AE2 合成缓存已升级至 " + AE_CACHE_LABELS[next] + " (" + (long) AE_CACHE_CAPS[next] + " B)", aeCacheLvl);
                }
                default:return err("未知升级项");
            }
        }
    }

    
    private boolean matchesMachineOrUpgrade(int idx, int target) {
        if (idx == target) return true;
        for (int i = 0; i < 6 && idx >= 0 && idx < machines.length; i++) {
            int previous = machines[idx].replacesIdx;
            if (previous == target) return true;
            if (previous < 0 || previous == idx) break;
            idx = previous;
        }
        return false;
    }

    private boolean hasMachineOrUpgrade(int target) {
        for (PlacedNode n : nodes) {
            if (matchesMachineOrUpgrade(n.machineIdx, target)) return true;
        }
        if (this.machinePlaced != null) {
            for (int i = 0; i < this.machinePlaced.length; i++) {
                if (this.machinePlaced[i] && matchesMachineOrUpgrade(i, target)) return true;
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
            return "工业高炉线圈等级不足";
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
            return "诸神之锻炉等级不足";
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

    PlacedNode findNode(int i) {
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
            sb.append(",\"euCap\":");
            sb.append(round2(this.euCapacity));
            sb.append(",\"euDem\":");
            sb.append(round2(this.euDemand));
            sb.append(",\"euNet\":");
            sb.append(round2(this.euNet));
            sb.append(",\"euScale\":");
            sb.append(round3(this.euScale));
            sb.append(",\"euBuf\":");
            sb.append(round2(this.euBuffer));
            sb.append(",\"euBufCap\":");
            sb.append(round2(this.euBufferCap));
            sb.append(",\"euGridBuf\":");
            sb.append(round2(this.euStorage));
            sb.append(",\"euGridCap\":");
            sb.append(round2(this.euStorageCap));
            sb.append(",\"euNodeBuf\":");
            sb.append(round2(this.euNodeBuf));
            sb.append(",\"euNodeCap\":");
            sb.append(round2(this.euNodeCap));
            sb.append(",\"euStorCount\":").append(this.euStorCount);
            sb.append(",\"euEtaSec\":").append(round2(this.euEtaSec));
            sb.append(",\"euAmpsSup\":");
            sb.append(round2(this.euAmpsSupply));
            sb.append(",\"euAmpsDem\":");
            sb.append(round2(this.euAmpsDemand));
            sb.append(",\"numCpus\":").append(getUnlockedCpus());
            sb.append(",\"regions\":").append(zoneRegions);
            sb.append(",\"aeCpuLvl\":").append(this.aeCpuLvl);
            sb.append(",\"aeParLvl\":").append(this.aeParLvl);
            sb.append(",\"aeParMult\":").append(getAeParallelMult());
            sb.append(",\"aeCacheLvl\":").append(this.aeCacheLvl);
            sb.append(",\"aeCacheCap\":").append(round2(getAeCacheCap()));
            sb.append(",\"aeCacheUsed\":").append(Math.round(getAeCacheUsed() * 1000.0d) / 1000.0d);
            sb.append(",\"aeCache\":[");
            boolean firstCacheSnap = true;
            if (this.aeCache != null) {
                for (int ci = 0; ci < this.numItems; ci++) {
                    if (this.aeCache[ci] > 0.01d) {
                        if (!firstCacheSnap) sb.append(',');
                        sb.append('[').append(ci).append(',').append(round2(this.aeCache[ci])).append(']');
                        firstCacheSnap = false;
                    }
                }
            }
            sb.append(']');
            sb.append(",\"aeDone\":").append(processor.doneEventsJson());
            sb.append(",\"pbDone\":").append(pendingEventsJson());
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
            if (this.lastOfflineDetailJson != null && !this.lastOfflineDetailJson.isEmpty()) {
                sb.append(",\"offDetail\":").append(this.lastOfflineDetailJson);
            }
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
                if (this.stock[i4] > 1.0E-4d || (this.aeCache != null && this.aeCache[i4] > 1.0E-4d) || this.totalProduced[i4] > 1.0E-4d || Math.abs(this.netRate[i4]) > 1.0E-5d || this.prodRate[i4] > 1.0E-5d || this.consRate[i4] > 1.0E-5d || this.voidOverflow[i4]) {
                    if (!z) {
                        sb.append(',');
                    }
                    sb.append('[');
                    sb.append(i4);
                    sb.append(',');
                    sb.append(this.stock[i4]);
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
                sb.append(',').append(placedNode.orderItem).append(',').append(placedNode.target);
                sb.append(',').append(round2(placedNode.steamFlow));
                sb.append(',').append(placedNode.batchOrder ? 1 : 0);
                sb.append(',').append(placedNode.cpu ? 1 : 0);
                sb.append(',').append(placedNode.parallelLimit);
                sb.append(',').append(placedNode.continuousRods ? 1 : placedNode.mode);
                sb.append(',').append(placedNode.priority);
                sb.append(',').append(placedNode.maintenance);
                sb.append(',').append(placedNode.hatchTier);
                sb.append(',').append(placedNode.patternLock ? 1 : 0);
                sb.append(',').append(placedNode.oreAuto?placedNode.oreActive:processor.activeRecipe(placedNode));
                sb.append(',').append(placedNode.oreAuto?1:0);
                sb.append(",\"").append(MiniJson.escape(String.join(",",placedNode.pullBlock))).append('"');
                sb.append(",\"").append(MiniJson.escape(placedNode.oreStage)).append('"').append(',').append(placedNode.oreKeep);
                sb.append(',').append(round2(placedNode.localEu));
                sb.append(',').append(round2(placedNode.localEuCap));
                sb.append(',').append(placedNode.batLvl);
                sb.append(',').append(placedNode.dualHatch).append(',').append(round3(placedNode.ratedOutput));
                sb.append(',').append(placedNode.waitReason).append(',').append(nodeAdvMask(placedNode));
                sb.append(']');
            }
            sb.append("],\"machStock\":{");
            boolean firstMs = true;
            for (Map.Entry<String, Integer> ms : this.machineStock.entrySet()) {
                if (ms.getValue() <= 0) continue;
                if (!firstMs) sb.append(',');
                sb.append('\"').append(ms.getKey()).append("\":").append(ms.getValue());
                firstMs = false;
            }
            sb.append("},\"mBuilt\":[");
            boolean firstMb = true;
            if (this.machinePlaced != null) {
                for (int mi = 0; mi < this.machinePlaced.length; mi++) {
                    if (!this.machinePlaced[mi]) continue;
                    if (!firstMb) sb.append(',');
                    sb.append(mi);
                    firstMb = false;
                }
            }
            sb.append("],\"pendingBuilds\":\"");
            sb.append(MiniJson.escape(pendingBuilds)).append("\",\"requests\":").append(processor.rulesJson()).append(",\"jobs\":").append(processor.json(false)).append('}');
            string = sb.toString();
        }
        return string;
    }

    public void clearOfflineNotice() {
        synchronized (this.lock) {
            this.lastOfflineSeconds = 0.0d;
            this.lastOfflineItemsGained = 0;
            this.lastOfflineDetailJson = "";
        }
    }

    public String exportSaveJson() {
        String string;
        synchronized (this.lock) {
            this.lastSaveEpochMs = System.currentTimeMillis();
            StringBuilder sb = new StringBuilder(8192);
            sb.append("{\"v\":6,\"paused\":").append(paused).append(",\"euBuf\":").append(round2(euBuffer)).append(",\"euGrid\":").append(round2(euStorage)).append(",\"ts\":");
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
            sb.append(",\"aeCpu\":").append(this.aeCpuLvl);
            sb.append(",\"aePar\":").append(this.aeParLvl);
            sb.append(",\"aeCacheLvl\":").append(this.aeCacheLvl);
            sb.append(",\"aeCache\":{");
            boolean firstCacheSave = true;
            if (this.aeCache != null) {
                for (int ci = 0; ci < this.numItems; ci++) {
                    if (this.aeCache[ci] > 1e-4d) {
                        if (!firstCacheSave) sb.append(',');
                        sb.append('\"').append(itemIds[ci]).append("\":").append(round2(this.aeCache[ci]));
                        firstCacheSave = false;
                    }
                }
            }
            sb.append('}');
            sb.append(",\"ms\":{");
            boolean firstMsSave = true;
            for (Map.Entry<String, Integer> ms : this.machineStock.entrySet()) {
                if (ms.getValue() <= 0) continue;
                if (!firstMsSave) sb.append(',');
                sb.append('\"').append(ms.getKey()).append("\":").append(ms.getValue());
                firstMsSave = false;
            }
            sb.append('}');
            sb.append(",\"mpIds\":[");
            boolean firstMpSave = true;
            if (this.machinePlaced != null) {
                for (int mi = 0; mi < this.machinePlaced.length; mi++) {
                    if (!this.machinePlaced[mi]) continue;
                    if (!firstMpSave) sb.append(',');
                    sb.append('\"').append(this.machines[mi].id).append('\"');
                    firstMpSave = false;
                }
            }
            sb.append(']');
            sb.append(",\"tut\":");
            sb.append(this.tutorialDone);
            sb.append(",\"nextId\":");
            sb.append(this.nextNodeId);
            sb.append(",\"gridBase\":").append(DEFAULT_GRID);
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
                if (this.stock[i3] > 0) {
                    if (!z3) {
                        sb.append(',');
                    }
                    sb.append('\"');
                    sb.append(this.itemIds[i3]);
                    sb.append("\":");
                    sb.append(this.stock[i3]);
                    z3 = false;
                }
            }
            sb.append("},\"tp\":{");
            boolean z4 = true;
            for (int i4 = 0; i4 < this.numItems; i4++) {
                if (this.totalProduced[i4] > 0) {
                    if (!z4) {
                        sb.append(',');
                    }
                    sb.append('\"');
                    sb.append(this.itemIds[i4]);
                    sb.append("\":");
                    sb.append(this.totalProduced[i4]);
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
                sb.append(",\"cpu\":").append(placedNode.cpu);
                sb.append(",\"limit\":").append(placedNode.parallelLimit);
                sb.append(",\"mode\":").append(placedNode.mode);
                if ("fission_reactor".equals(machines[placedNode.machineIdx].id))
                    sb.append(",\"continuousRods\":").append(placedNode.continuousRods);
                sb.append(",\"pri\":").append(placedNode.priority);
                sb.append(",\"mnt\":").append(placedNode.maintenance);
                sb.append(",\"hatch\":").append(placedNode.hatchTier);
                sb.append(",\"plock\":").append(placedNode.patternLock);
                if (placedNode.batLvl > 0) sb.append(",\"blv\":").append(placedNode.batLvl);
                if (placedNode.localEu > 0.5) sb.append(",\"leb\":").append(round2(placedNode.localEu));
                if (placedNode.dualHatch > 0) sb.append(",\"dh\":").append(placedNode.dualHatch);
                sb.append(",\"oreAuto\":").append(placedNode.oreAuto);
                sb.append(",\"oreStage\":\"").append(MiniJson.escape(placedNode.oreStage)).append('"');
                sb.append(",\"oreKeep\":").append(placedNode.oreKeep);
                sb.append(",\"oreCursor\":").append(placedNode.oreCursor);
                sb.append(",\"pullBlock\":\"").append(MiniJson.escape(String.join(",",placedNode.pullBlock))).append('"');
                if (!placedNode.pullAllow.isEmpty())
                    sb.append(",\"pAllow\":\"").append(MiniJson.escape(String.join(",", placedNode.pullAllow))).append('"');
                if (!placedNode.minInputKeep.isEmpty())
                    sb.append(",\"minKeep\":").append(mapToJson(placedNode.minInputKeep));
                if (!placedNode.prefRecipes.isEmpty())
                    sb.append(",\"prefRec\":\"").append(MiniJson.escape(String.join(",", placedNode.prefRecipes))).append('"');
                if (!placedNode.banRecipes.isEmpty())
                    sb.append(",\"banRec\":\"").append(MiniJson.escape(String.join(",", placedNode.banRecipes))).append('"');
                if (placedNode.routePolicy != 0)
                    sb.append(",\"rPol\":").append(placedNode.routePolicy);
                if (placedNode.condType != 0) {
                    sb.append(",\"condT\":").append(placedNode.condType);
                    if (placedNode.condItem >= 0 && placedNode.condItem < itemIds.length)
                        sb.append(",\"condI\":\"").append(MiniJson.escape(itemIds[placedNode.condItem])).append('"');
                    sb.append(",\"condOn\":").append(round2(placedNode.condStart));
                    sb.append(",\"condOff\":").append(round2(placedNode.condStop));
                    sb.append(",\"condH\":").append(placedNode.condHold);
                }
                if (placedNode.fuelAuto) sb.append(",\"fAuto\":true");
                if (!placedNode.fuelOrder.isEmpty())
                    sb.append(",\"fOrder\":\"").append(MiniJson.escape(String.join(",", placedNode.fuelOrder))).append('"');
                if (!placedNode.fuelKeep.isEmpty())
                    sb.append(",\"fKeep\":").append(mapToJson(placedNode.fuelKeep));
                sb.append(",\"paid\":").append(placedNode.paidVariants);
                sb.append(",\"legacy\":").append(placedNode.legacyCount);
                sb.append(",\"batch\":").append(placedNode.batchOrder);
                if (placedNode.orderItem >= 0) {
                    sb.append(",\"order\":\"").append(itemIds[placedNode.orderItem]).append('"');
                    sb.append(",\"target\":").append(placedNode.target);
                }
                sb.append('}');
            }
            sb.append("],\"pendingBuilds\":\"").append(MiniJson.escape(pendingBuilds)).append("\",\"regions\":\"").append(MiniJson.escape(zoneRegions)).append("\",\"requests\":").append(processor.rulesJson()).append(",\"jobs\":").append(processor.json(true)).append('}');
            string = sb.toString();
        }
        return string;
    }

    public boolean importSaveJson(String str, boolean z) {
        try {
            Map<String, Object> mapAsMap = MiniJson.asMap(MiniJson.parse(str));
            if (mapAsMap.get("nd") instanceof List && mapAsMap.get("st") instanceof Map) {
                int version = MiniJson.asInt(mapAsMap.get("v"), 1);
                if (version < 1 || version > 6) return false;
                if (!(mapAsMap.get("v") instanceof Number) || !(mapAsMap.get("tp") instanceof Map)) return false;
                java.util.Set<Integer> ids = new java.util.HashSet<>();
                for (Object obj : MiniJson.asList(mapAsMap.get("nd"))) {
                    Map<String,Object> row = MiniJson.asMap(obj);
                    int id = MiniJson.asInt(row.get("id"), -1);
                    if (id <= 0 || id >= Integer.MAX_VALUE-1 || !ids.add(id) || !machineMap.containsKey(row.get("m"))) return false;
                }
                synchronized (this.lock) {
                    paused = MiniJson.asBool(mapAsMap.get("paused"),false);
                    stargateBuilt = false;
                    lastOfflineSeconds = lastOfflineItemsGained = 0;
                    euDemand = euSupply = steamDemand = steamSupply = 0;
                    euBuffer = Math.max(0.0d, MiniJson.asDouble(mapAsMap.get("euBuf"), 0.0d));
                    euStorage = Math.max(0.0d, MiniJson.asDouble(mapAsMap.get("euGrid"), euBuffer));
                    euBufferCap = euStorageCap = euNodeBuf = euNodeCap = euAmpsSupply = euAmpsDemand = euCapacity = euNet = 0;
                    euStorCount = 0;
                    euEtaSec = -1.0d;
                    euScale = steamScale = 1;
                    Arrays.fill(zoneSize, DEFAULT_GRID);
                    Arrays.fill(waterTuned,false);
                    Arrays.fill(prodRate,0);
                    Arrays.fill(consRate,0);
                    Arrays.fill(netRate,0);
                    Arrays.fill(this.stock, 0.0d);
                    Arrays.fill(this.totalProduced, 0.0d);
                    Arrays.fill(this.voidOverflow, false);
                    Arrays.fill(this.questClaimed, false);
                    if (this.machinePlaced != null) Arrays.fill(this.machinePlaced, false);
                    this.nodes.clear();
                    this.playSeconds = Math.max(0,MiniJson.asDouble(mapAsMap.get("play"), 0.0d));
                    this.currentTier = Math.max(0, Math.min(15,MiniJson.asInt(mapAsMap.get("tier"), 0)));
                    this.coilTier = Math.max(0, Math.min(this.coils.length - 1, MiniJson.asInt(mapAsMap.get("coil"), 0)));
                    this.beeTier = Math.max(0,Math.min(5,MiniJson.asInt(mapAsMap.get("bee"), 0)));
                    this.cropGene = Math.max(1, Math.min(31, MiniJson.asInt(mapAsMap.get("crop"), 1)));
                    this.godforgeLvl = Math.max(0,Math.min(5,MiniJson.asInt(mapAsMap.get("gf"), 0)));
                    eohComp = eohDil = eohStab = 1;
                    astralArray = 0;
                    List<Object> listAsList = MiniJson.asList(mapAsMap.get("eoh"));
                    if (listAsList.size() >= 4) {
                        this.eohComp = Math.max(1, MiniJson.asInt(listAsList.get(0), 1));
                        this.eohDil = Math.max(1, MiniJson.asInt(listAsList.get(1), 1));
                        this.eohStab = Math.max(1, MiniJson.asInt(listAsList.get(2), 1));
                        this.astralArray = Math.max(0, MiniJson.asInt(listAsList.get(3), 0));
                    }
                    eohComp = Math.min(eohComp,9);
                    eohDil = Math.min(eohDil,9);
                    eohStab = Math.min(eohStab,9);
                    astralArray = Math.min(astralArray,8);
                    this.storageBonusMult = Math.min(1e100, Math.max(1.0d, MiniJson.asDouble(mapAsMap.get("stor"), 1.0d)));
                    this.aeCpuLvl = Math.max(0, Math.min(CraftingCPU.CPU_TIERS.length - 1, MiniJson.asInt(mapAsMap.get("aeCpu"), 0)));
                    this.aeParLvl = Math.max(0, Math.min(11, MiniJson.asInt(mapAsMap.get("aePar"), 0)));
                    this.aeCacheLvl = Math.max(0, Math.min(AE_CACHE_CAPS.length - 1, MiniJson.asInt(mapAsMap.get("aeCacheLvl"), 0)));
                    if (this.aeCache != null) Arrays.fill(this.aeCache, 0.0d);
                    Object rawCache = mapAsMap.get("aeCache");
                    if (rawCache instanceof Map && this.aeCache != null) {
                        for (Map.Entry<String, Object> ce : MiniJson.asMap(rawCache).entrySet()) {
                            Integer idx = itemMap.get(ce.getKey());
                            double q = MiniJson.asDouble(ce.getValue(), 0.0d);
                            if (idx != null && Double.isFinite(q) && q > 0.0d) this.aeCache[idx] = q;
                        }
                    }
                    pendingBuilds=MiniJson.asStr(mapAsMap.get("pendingBuilds"),"[]");
                    zoneRegions=sanitizeRegionsJson(MiniJson.asStr(mapAsMap.get("regions"),"[]"));
                    pendingNeedKey = "";
                    rebuildPendingNeed();
                    this.machineStock.clear();
                    Object rawMs = mapAsMap.get("ms");
                    if (rawMs instanceof Map) {
                        for (Map.Entry<String, Object> msEntry : MiniJson.asMap(rawMs).entrySet()) {
                            String k = msEntry.getKey();
                            int bar = k.indexOf('|');
                            if (bar <= 0) continue;
                            String mId = k.substring(0, bar);
                            Integer mIdxObj = this.machineMap.get(mId);
                            if (mIdxObj == null) continue;
                            try {
                                int t = Integer.parseInt(k.substring(bar + 1));
                                MachineDef md = this.machines[mIdxObj];
                                int cnt = Math.min(MACHINE_CAP, MiniJson.asInt(msEntry.getValue(), 0));
                                if (cnt > 0 && t >= md.minTier && t <= md.maxTier) {
                                    this.machineStock.put(machKey(mId, t), cnt);
                                }
                            } catch (NumberFormatException ignored) {}
                        }
                    }
                    this.tutorialDone = MiniJson.asBool(mapAsMap.get("tut"), this.playSeconds > 60.0d);
                    this.nextNodeId = Math.max(1, MiniJson.asInt(mapAsMap.get("nextId"), 1));
                    if (this.nextNodeId >= Integer.MAX_VALUE-1) this.nextNodeId = 1;
                    // Older saves started at 12. Keep the paid expansion steps on each workshop.
                    int oldBase = MiniJson.asInt(mapAsMap.get("gridBase"), 12) == 12 ? 12 : DEFAULT_GRID;
                    List<Object> listAsList2 = MiniJson.asList(mapAsMap.get("zSz"));
                    for (int i = 0; i < Math.min(4, listAsList2.size()); i++) {
                        int dim = MiniJson.asInt(listAsList2.get(i), oldBase);
                        int extra = Math.max(0, Math.min(oldBase == 12 ? 20 : MAX_GRID, dim) - oldBase);
                        this.zoneSize[i] = Math.min(MAX_GRID, DEFAULT_GRID + extra);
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
                    stargateBuilt = totalAvail(itemMap.get("stargate")) >= 1;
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
                            placedNode.id = MiniJson.asInt(obj, i4);
                            placedNode.zone = Math.max(0, Math.min(3, MiniJson.asInt(mapAsMap2.get("z"), 0)));
                            placedNode.x = MiniJson.asInt(mapAsMap2.get("x"), 0);
                            placedNode.y = MiniJson.asInt(mapAsMap2.get("y"), 0);
                            placedNode.machineIdx = num5.intValue();
                            Integer num6 = this.recipeMap.get(MiniJson.asStr(mapAsMap2.get("r"), ""));
                            MachineDef m = machines[num5];
                            int vt = MiniJson.asInt(mapAsMap2.get("vt"), m.minTier);
                            placedNode.voltageTier = m.steamOnly ? m.minTier : Math.max(m.minTier, Math.min(m.maxTier,vt));
                            if (version < 3 && m.id.equals("ore_drill") && num6 != null && recipes[num6].steam > 0)
                                placedNode.voltageTier = 0;
                            int dh = MiniJson.asInt(mapAsMap2.get("dh"), -1);
                            if (dh >= 0 && dh <= 2 && m.isMulti && !isStorageMachine(m) && placedNode.voltageTier >= 2 && placedNode.voltageTier < 11) {
                                placedNode.dualHatch = dh;
                            } else if (dh < 0 && m.isMulti && !isStorageMachine(m) && placedNode.voltageTier >= 2 && placedNode.voltageTier < 11
                                    && placedNode.voltageTier == m.minTier && hasBuiltinDualHatch(m, placedNode.voltageTier)) {
                                // 旧存档中的 EBF 等内置双仓多方块自动启用双仓升压
                                placedNode.dualHatch = 1;
                            } else {
                                placedNode.dualHatch = 0;
                            }
                            boolean valid = num6 != null && compatible(m,num6) && supports(m,effectiveTier(placedNode),recipes[num6]);
                            placedNode.recipeIdx = valid ? num6 : defaultRecipe(m,effectiveTier(placedNode));
                            placedNode.parallelCores = Math.max(0, Math.min(16,MiniJson.asInt(mapAsMap2.get("pc"), 0)));
                            placedNode.stackCount = Math.min(64, Math.max(1, MiniJson.asInt(mapAsMap2.get("sc"), 1)));
                            placedNode.paidVariants = Math.max(0,Math.min(placedNode.stackCount, MiniJson.asInt(mapAsMap2.get("paid"),0)));
                            placedNode.legacyCount = m.legacyCost.isEmpty() ? 0 : Math.min(placedNode.stackCount,
                                Math.max(0, MiniJson.asInt(mapAsMap2.get("legacy"), version < 3 ? placedNode.stackCount : 0)));
                            // Incompatible legacy recipes must never silently start another line.
                            placedNode.enabled = valid && MiniJson.asBool(mapAsMap2.get("en"), true);
                            this.nodes.add(placedNode);
                            if (this.machinePlaced != null) this.machinePlaced[placedNode.machineIdx] = true;
                            if (valid && mapAsMap2.containsKey("order")) {
                                Integer item = itemMap.get(mapAsMap2.get("order"));
                                double target = MiniJson.asDouble(mapAsMap2.get("target"),-1);
                                boolean batch = MiniJson.asBool(mapAsMap2.get("batch"),false);
                                if (item != null && Double.isFinite(target) && target >= (batch ? 0 : 1)
                                        && target <= getStorageCap(item)) {
                                    for (int out : recipes[num6].outItems) if (out == item) {
                                        placedNode.orderItem = item;
                                        placedNode.target = target;
                                        placedNode.batchOrder = batch;
                                    }
                                }
                            }
                            int cap=MiniJson.asInt(mapAsMap2.get("limit"),0);
                            placedNode.parallelLimit=m.isMulti && (cap==1||cap==4||cap==16)?cap:0;
                            int mVal=MiniJson.asInt(mapAsMap2.get("mode"),0);
                            // Legacy processing modes (e.g. turbo=1) must not opt into fuel burn.
                            boolean fission = "fission_reactor".equals(m.id);
                            placedNode.continuousRods = fission && MiniJson.asBool(mapAsMap2.get("continuousRods"),false);
                            placedNode.mode = !fission && m.isMulti && mVal>=0 && mVal<=3 ? mVal : 0;
                            int pr=MiniJson.asInt(mapAsMap2.get("pri"),1);
                            placedNode.priority=pr>=0 && pr<=2?pr:1;
                            int mnt=MiniJson.asInt(mapAsMap2.get("mnt"),1000);
                            placedNode.maintenance=m.isMulti?Math.max(0,Math.min(1000,mnt)):1000;
                            int ht=MiniJson.asInt(mapAsMap2.get("hatch"),0);
                            placedNode.hatchTier=m.isMulti?Math.max(0,Math.min(2,ht)):0;
                            placedNode.patternLock=MiniJson.asBool(mapAsMap2.get("plock"),false);
                            placedNode.batLvl = Math.max(0, Math.min(4, MiniJson.asInt(mapAsMap2.get("blv"), 0)));
                            placedNode.localEu = Math.max(0.0d, MiniJson.asDouble(mapAsMap2.get("leb"), 0.0d));
                            placedNode.localEuCap = computeNodeBatteryCap(placedNode);
                            if (placedNode.localEu > placedNode.localEuCap) placedNode.localEu = placedNode.localEuCap;
                            placedNode.cpu = placedNode.orderItem<0 && MiniJson.asBool(mapAsMap2.get("cpu"),false);
                            placedNode.oreStage=MiniJson.asStr(mapAsMap2.get("oreStage"),"");
                            boolean oreAllowed=false;
                            for(int ri:m.allowedRecipes)if(!recipes[ri].oreFeed.isEmpty() && recipes[ri].oreStage.equals(placedNode.oreStage) && supports(m,effectiveTier(placedNode),recipes[ri]))oreAllowed=true;
                            if(!oreAllowed)placedNode.oreStage="";
                            placedNode.oreAuto=oreAllowed&&!placedNode.cpu&&placedNode.orderItem<0&&MiniJson.asBool(mapAsMap2.get("oreAuto"),false);
                            placedNode.oreKeep=Math.max(0,Math.min(100000000,MiniJson.asInt(mapAsMap2.get("oreKeep"),0)));
                            placedNode.oreCursor=Math.floorMod(MiniJson.asInt(mapAsMap2.get("oreCursor"),0),numItems);
                            for(String feed:MiniJson.asStr(mapAsMap2.get("pullBlock"),"").split(","))
                                if(itemMap.containsKey(feed))placedNode.pullBlock.add(feed);
                            for(String feed:MiniJson.asStr(mapAsMap2.get("pAllow"),"").split(","))
                                if(!feed.isEmpty() && itemMap.containsKey(feed))placedNode.pullAllow.add(feed);
                            if (mapAsMap2.get("minKeep") instanceof Map) {
                                for (Map.Entry<String, Object> ke : MiniJson.asMap(mapAsMap2.get("minKeep")).entrySet()) {
                                    double kv = MiniJson.asDouble(ke.getValue(), 0);
                                    if (itemMap.containsKey(ke.getKey()) && Double.isFinite(kv) && kv > 0)
                                        placedNode.minInputKeep.put(ke.getKey(), Math.min(1e12, kv));
                                }
                            }
                            for(String rid:MiniJson.asStr(mapAsMap2.get("prefRec"),"").split(","))
                                if(!rid.isEmpty() && recipeMap.containsKey(rid))placedNode.prefRecipes.add(rid);
                            for(String rid:MiniJson.asStr(mapAsMap2.get("banRec"),"").split(","))
                                if(!rid.isEmpty() && recipeMap.containsKey(rid))placedNode.banRecipes.add(rid);
                            int rPol = MiniJson.asInt(mapAsMap2.get("rPol"), 0);
                            placedNode.routePolicy = (rPol >= 0 && rPol <= 3) ? rPol : 0;
                            int cType = MiniJson.asInt(mapAsMap2.get("condT"), 0);
                            if (cType >= 1 && cType <= 3) {
                                placedNode.condType = cType;
                                Integer ci = itemMap.get(MiniJson.asStr(mapAsMap2.get("condI"), ""));
                                placedNode.condItem = ci != null ? ci : -1;
                                placedNode.condStart = Math.max(0, MiniJson.asDouble(mapAsMap2.get("condOn"), 0));
                                placedNode.condStop = Math.max(0, MiniJson.asDouble(mapAsMap2.get("condOff"), 0));
                                placedNode.condHold = MiniJson.asBool(mapAsMap2.get("condH"), false);
                            }
                            placedNode.fuelAuto = m.generator && MiniJson.asBool(mapAsMap2.get("fAuto"), false);
                            for (String rid : MiniJson.asStr(mapAsMap2.get("fOrder"), "").split(",")) {
                                if (!rid.isEmpty() && recipeMap.containsKey(rid) && compatible(m, recipeMap.get(rid)))
                                    placedNode.fuelOrder.add(rid);
                            }
                            if (mapAsMap2.get("fKeep") instanceof Map) {
                                for (Map.Entry<String, Object> fe : MiniJson.asMap(mapAsMap2.get("fKeep")).entrySet()) {
                                    double fv = MiniJson.asDouble(fe.getValue(), 0);
                                    if (itemMap.containsKey(fe.getKey()) && Double.isFinite(fv) && fv > 0)
                                        placedNode.fuelKeep.put(fe.getKey(), Math.min(1e12, fv));
                                }
                            }
                            if (placedNode.id >= this.nextNodeId) {
                                this.nextNodeId = placedNode.id + 1;
                            }
                        }
                    }
                    if (mapAsMap.get("mpIds") instanceof List && this.machinePlaced != null) {
                        for (Object mpObj : MiniJson.asList(mapAsMap.get("mpIds"))) {
                            Integer mi = this.machineMap.get(MiniJson.asStr(mpObj, ""));
                            if (mi != null) this.machinePlaced[mi] = true;
                        }
                    }
                    // 兼容旧存档：当前场上已放置机器与已领取任务的 reqMach 永久计入已放置记录
                    if (this.machinePlaced != null) {
                        for (int qi = 0; qi < this.questClaimed.length; qi++) {
                            if (!this.questClaimed[qi] || this.quests[qi].reqMachIndices == null) continue;
                            for (int rmi : this.quests[qi].reqMachIndices) {
                                if (rmi >= 0 && rmi < this.machinePlaced.length) this.machinePlaced[rmi] = true;
                            }
                        }
                    }
                    processor.restore(mapAsMap.get("jobs"));
                    processor.restoreRules(mapAsMap.get("requests"));
                    recomputeWallsharing();
                    long jAsLong = MiniJson.asLong(mapAsMap.get("ts"), System.currentTimeMillis());
                    if (z && !paused) {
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
