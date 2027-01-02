package com.gtnh.stargate;

import java.util.*;
import com.gtnh.stargate.SimulationEngine.MachineDef;
import com.gtnh.stargate.SimulationEngine.PlacedNode;
import com.gtnh.stargate.SimulationEngine.RecipeDef;

/**
 * Multi-CPU concurrent AE2 crafting scheduler (4 -> 16 upgradeable cores).
 * Supports duplicate same-recipe machine load-balancing, intra-job parallel branches,
 * smooth progress tracking, and completion event notifications.
 * All calls occur under SimulationEngine.lock.
 */
final class CraftingCPU {
    static final int NUM_CPUS = 4;
    static final int MAX_CPUS = 64;
    static final int MAX_JOBS_PER_CPU = 16;
    static final int[] CPU_TIERS = {4, 6, 8, 12, 16, 24, 32, 48, 64};
    private static final double EPS = 1e-8;
    private static final int MAX_DONE_EVENTS = 6;

    private final SimulationEngine s;
    @SuppressWarnings("unchecked")
    private final List<Job>[] queues = new List[MAX_CPUS];
    private final double[][] incoming = new double[MAX_CPUS][];
    private final int[] nextIds = new int[MAX_CPUS];

    // Per-tick scheduling state for cooperative multi-machine execution
    private final IdentityHashMap<PlacedNode, Assignment> tickAssignments = new IdentityHashMap<>();
    private final IdentityHashMap<Job, Integer> tickWorkers = new IdentityHashMap<>();
    private final IdentityHashMap<Job, Integer> tickJobCaps = new IdentityHashMap<>();
    private final IdentityHashMap<Step, Integer> tickStepWorkers = new IdentityHashMap<>();
    private final IdentityHashMap<Job, Integer> lastWorkers = new IdentityHashMap<>();
    // Per-tick work & shared-input reservation so collaborating nodes never double-bill EU
    private final IdentityHashMap<Step, Double> reserveStepLeft = new IdentityHashMap<>();
    private final IdentityHashMap<Job, double[]> reserveJobBuf = new IdentityHashMap<>();
    private final IdentityHashMap<PlacedNode, Double> reservedRounds = new IdentityHashMap<>();

    // Recent completion ring buffer so even sub-poll instant crafts notify the HUD
    private final Deque<DoneEvent> recentDone = new ArrayDeque<>();
    private int nextDoneSeq = 1;

    CraftingCPU(SimulationEngine engine) {
        s = engine;
        for (int c = 0; c < MAX_CPUS; c++) {
            queues[c] = new ArrayList<>();
            incoming[c] = new double[0];
            nextIds[c] = 1;
        }
    }

    private int activeCpus() {
        return Math.max(1, Math.min(MAX_CPUS, s.getUnlockedCpus()));
    }

    private int clampCpu(int cpu) {
        int maxIdx = activeCpus() - 1;
        return cpu < 0 ? 0 : Math.min(maxIdx, cpu);
    }

    int pickBestCpu() {
        int n = activeCpus();
        int best = 0;
        for (int c = 1; c < n; c++) {
            if (queues[c].size() < queues[best].size()) best = c;
        }
        return best;
    }

    double reserved(int item) {
        double sum = 0.0;
        for (int c = 0; c < MAX_CPUS; c++) {
            if (incoming[c].length > item) sum += incoming[c][item];
        }
        return sum;
    }

    private double[] delivery(Job j) {
        double[] out = j.buffer.clone();
        for (Step t : j.steps) {
            for (int k = 0; k < t.r.inItems.length; k++) out[t.r.inItems[k]] -= t.left * t.r.inQtys[k];
            for (int k = 0; k < t.r.outItems.length; k++) {
                out[t.r.outItems[k]] += t.left * t.r.outQtys[k] * SimulationEngine.effectiveChance(t.r, k, t.node.mode);
            }
        }
        return out;
    }

    private void rebuildIncoming(int cpu) {
        double[] arr = new double[s.numItems];
        for (Job j : queues[cpu]) {
            double[] out = delivery(j);
            for (int i = 0; i < out.length; i++) arr[i] += Math.max(0, out[i]);
        }
        incoming[cpu] = arr;
    }

    static final class Step {
        final PlacedNode node;
        final RecipeDef r;
        double left;
        double initialLeft;
        Step(PlacedNode n, RecipeDef recipe, double count) {
            node = n;
            r = recipe;
            left = count;
            initialLeft = Math.max(count, EPS);
        }
    }

    private static final class Assignment {
        final Job job;
        final Step step;
        Assignment(Job j, Step t) { job = j; step = t; }
    }

    private static final class DoneEvent {
        final int seq, cpu, id, item;
        final double qty;
        final long ts;
        DoneEvent(int seq, int cpu, int id, int item, double qty, long ts) {
            this.seq = seq;
            this.cpu = cpu;
            this.id = id;
            this.item = item;
            this.qty = qty;
            this.ts = ts;
        }
    }

    private class Job {
        int cpu, id, item, done, workerLimit; // zero for ordinary jobs
        double amount;
        double totalRounds;
        double doneRounds;
        double[] buffer = new double[s.numItems];
        Deque<Step> steps = new ArrayDeque<>();

        void initProgress() {
            double sum = 0.0;
            for (Step st : steps) {
                if (st.initialLeft < st.left) st.initialLeft = st.left;
                sum += st.initialLeft;
            }
            totalRounds = Math.max(totalRounds, sum);
            doneRounds = Math.min(totalRounds, Math.max(0.0, doneRounds));
        }

        double progressRatio() {
            if (totalRounds <= EPS) return steps.isEmpty() ? 1.0 : 0.0;
            return Math.max(0.0, Math.min(1.0, doneRounds / totalRounds));
        }
    }

    private static boolean isDeterministic(RecipeDef r) {
        for (int k = 0; k < r.outChances.length; k++) {
            if (r.outChances[k] < 1.0 - 1e-9) return false;
        }
        return true;
    }

    private static double maxRoundsReady(RecipeDef r, double[] buf) {
        double maxR = Double.POSITIVE_INFINITY;
        for (int k = 0; k < r.inItems.length; k++) {
            double need = r.inQtys[k];
            if (need <= EPS) continue;
            double avail = buf[r.inItems[k]];
            maxR = Math.min(maxR, avail / need);
        }
        return Math.max(0.0, maxR);
    }

    private static double maxRoundsReady(Job j, Step step) {
        return maxRoundsReady(step.r, j.buffer);
    }

    private boolean canRunOn(PlacedNode n, Step step) {
        if (!n.cpu || !n.enabled) return false;
        if (n.patternLock && n.recipeIdx != step.r.idx) return false;
        MachineDef m = s.machines[n.machineIdx];
        if (!s.compatible(m, step.r.idx)) return false;
        if (step.r.coilReq > s.coilTier || !s.supports(m, s.effectiveTier(n), step.r)) return false;
        // Keep chance-byproduct math exact when sharing steps across duplicate machines
        if (!isDeterministic(step.r) && n != step.node && n.mode != step.node.mode) return false;
        return true;
    }

    private double nodePowerScore(PlacedNode n) {
        MachineDef m = s.machines[n.machineIdx];
        int eff = s.effectiveTier(n);
        int oc = eff < 2 ? 0 : Math.min(6, Math.max(0, eff - 2));
        return m.speedMult * m.parallelBase * (1.0 + n.parallelCores * 2.0) * n.stackCount
            * Math.pow(m.perfectOC ? 4.0 : 2.0, oc) * n.wallshareSpeed;
    }

    private int nodeQueueLoad(PlacedNode n) {
        int load = 0;
        for (int c = 0; c < MAX_CPUS; c++) {
            for (Job j : queues[c]) {
                for (Step t : j.steps) if (t.node == n) load++;
            }
        }
        return load;
    }

    private class Plan {
        final Job job = new Job();
        double[] available, extras = new double[s.numItems], missing = new double[s.numItems];
        final boolean[] visiting = new boolean[s.numItems];
        int budget = 8000;
        boolean loop;

        Plan() {
            available = new double[s.numItems];
            for (int i = 0; i < s.numItems; i++) available[i] = s.totalAvail(i);
        }
        Plan(double[] initialStock) { available = initialStock.clone(); }

        void need(int item, double qty, boolean root) {
            if (!root) {
                double take = Math.min(qty, extras[item]);
                extras[item] -= take;
                qty -= take;
                take = Math.min(qty, available[item]);
                available[item] -= take;
                qty -= take;
                job.buffer[item] += take;
            }
            if (qty <= EPS) return;
            if (--budget < 0 || !Double.isFinite(qty) || qty > 1e16) throw new IllegalArgumentException();
            if (visiting[item]) { missing[item] += qty; loop = true; return; }
            visiting[item] = true;

            // Group compatible nodes per recipe and pick the least-busy fastest machine for each recipe!
            Map<Integer, PlacedNode> bestNodeForRec = new LinkedHashMap<>();
            Map<Integer, Boolean> preferredPass = new LinkedHashMap<>();
            for (int pass = 0; pass < 2; pass++) {
                for (PlacedNode n : s.nodes) {
                    if (!n.cpu || !n.enabled) continue;
                    if (pass == 1 && n.patternLock) continue;
                    MachineDef m = s.machines[n.machineIdx];
                    for (int idx : m.allowedRecipes) {
                        if ((idx == n.recipeIdx) != (pass == 0)) continue;
                        RecipeDef r = s.recipes[idx];
                        if (r.eu < 0 || r.steam < 0 || r.coilReq > s.coilTier || !s.supports(m, s.effectiveTier(n), r)) continue;
                        boolean produces = false;
                        for (int k = 0; k < r.outItems.length; k++) {
                            if (r.outItems[k] == item && r.outQtys[k] > 0 && r.outChances[k] >= 1.0 - 1e-9) {
                                produces = true;
                                break;
                            }
                        }
                        if (!produces) continue;
                        PlacedNode prev = bestNodeForRec.get(idx);
                        if (prev == null) {
                            bestNodeForRec.put(idx, n);
                            preferredPass.put(idx, pass == 0);
                        } else if (Boolean.TRUE.equals(preferredPass.get(idx)) == (pass == 0)) {
                            int lNew = nodeQueueLoad(n), lOld = nodeQueueLoad(prev);
                            if (lNew < lOld || (lNew == lOld && nodePowerScore(n) > nodePowerScore(prev))) {
                                bestNodeForRec.put(idx, n);
                            }
                        }
                    }
                }
            }

            List<Step> choices = new ArrayList<>();
            for (Map.Entry<Integer, PlacedNode> e : bestNodeForRec.entrySet()) {
                RecipeDef r = s.recipes[e.getKey()];
                for (int k = 0; k < r.outItems.length; k++) {
                    if (r.outItems[k] == item && r.outQtys[k] > 0 && r.outChances[k] >= 1.0 - 1e-9) {
                        choices.add(new Step(e.getValue(), r, Math.max(1, Math.ceil(qty / r.outQtys[k] - 1e-10))));
                        break;
                    }
                }
            }

            if (choices.isEmpty()) missing[item] += qty;
            for (int x = 0; x < choices.size(); x++) {
                Step step = choices.get(x);
                RecipeDef r = step.r;
                boolean backup = x + 1 < choices.size();
                double[] av = available, ex = extras, miss = missing, buf = job.buffer;
                boolean wasLoop = loop;
                int size = job.steps.size();
                if (backup) {
                    available = av.clone();
                    extras = ex.clone();
                    missing = miss.clone();
                    job.buffer = buf.clone();
                }
                for (int k = 0; k < r.inItems.length; k++) need(r.inItems[k], r.inQtys[k] * step.left, false);
                if (backup && !Arrays.equals(missing, miss)) {
                    available = av;
                    extras = ex;
                    missing = miss;
                    job.buffer = buf;
                    loop = wasLoop;
                    while (job.steps.size() > size) job.steps.removeLast();
                    continue;
                }
                for (int k = 0; k < r.outItems.length; k++) {
                    if (r.outChances[k] >= 1.0 - 1e-9) extras[r.outItems[k]] += r.outQtys[k] * step.left;
                }
                extras[item] = Math.max(0, extras[item] - qty);
                job.steps.addLast(step);
                break;
            }
            visiting[item] = false;
        }
    }

    private String pairs(double[] array) {
        StringJoiner out = new StringJoiner(",", "[", "]");
        for (int i = 0; i < array.length; i++) if (array[i] > EPS) out.add("[" + i + "," + array[i] + "]");
        return out.toString();
    }

    String request(String item, int count, boolean submit) {
        return request(0, item, count, submit);
    }

    String request(int cpuRaw, String item, int count, boolean submit) {
        int cpu = cpuRaw < 0 ? pickBestCpu() : clampCpu(cpuRaw);
        Integer idx = s.itemMap.get(item);
        long maxCount = (idx != null && s.itemFluid[idx]) ? 2000000000L : 100000000L;
        if (idx == null || count < 1 || count > maxCount || count > s.getStorageCap(idx)) {
            return error("超出单次下单范围或 ME 容量");
        }
        if (queues[cpu].size() >= MAX_JOBS_PER_CPU) return error("CPU #" + (cpu + 1) + " 队列已满");
        Plan p = new Plan();
        try { p.need(idx, count, true); }
        catch (IllegalArgumentException ex) { return error("递归规模过大，请拆单或增加中间品库存"); }
        Job j = p.job;
        j.cpu = cpu;
        j.item = idx;
        j.amount = count;
        j.initProgress();
        String missing = pairs(p.missing);
        boolean ok = missing.equals("[]") && !j.steps.isEmpty();
        double[] outputs = delivery(j);
        if (ok) {
            for (int i = 0; i < s.numItems; i++) {
                double stockTake = Math.min(s.stock[i], j.buffer[i]);
                if (outputs[i] > EPS && s.stock[i] - stockTake + reserved(i) + outputs[i] > s.getStorageCap(i) + EPS) {
                    return error("成品或副产物仓位不足，请清理库存、减少数量或扩容");
                }
            }
        }
        if (submit && ok) {
            j.id = nextIds[cpu]++;
            // 优先扣除自由库存，不足部分无缝接力消耗受保护的 AE2 合成缓存前置产物
            for (int i = 0; i < s.numItems; i++) s.consumeFreeFirst(i, j.buffer[i]);
            queues[cpu].add(j);
            rebuildIncoming(cpu);
        }
        return "{\"ok\":" + ok + ",\"cpu\":" + cpu + ",\"loop\":" + p.loop + ",\"missing\":" + missing +
            ",\"delivery\":" + pairs(outputs) + ",\"plan\":" + json(j, true) + "}";
    }

    /**
     * Plans or submits a batch of missing parts sequentially against a shared stock snapshot,
     * preventing double-counting of raw materials across parts in the same machine/upgrade cost.
     */
    String batchRequest(int cpuRaw, String jsonPairs, boolean submit) {
        int cpu = cpuRaw < 0 ? pickBestCpu() : clampCpu(cpuRaw);
        Map<String, Integer> merged = new LinkedHashMap<>();
        try {
            Object parsed = MiniJson.parse(jsonPairs);
            for (Object entry : MiniJson.asList(parsed)) {
                List<Object> a = MiniJson.asList(entry);
                if (a.size() != 2) continue;
                String id = String.valueOf(a.get(0));
                int q = MiniJson.asInt(a.get(1), 0);
                if (q <= 0) continue;
                long sum = (long) merged.getOrDefault(id, 0) + q;
                Integer itIdx = s.itemMap.get(id);
                long maxCap = (itIdx != null && s.itemFluid[itIdx]) ? 2000000000L : 100000000L;
                merged.put(id, (int) Math.min(maxCap, sum));
            }
        } catch (Exception ex) {
            return error("缺料清单格式无效");
        }
        if (merged.isEmpty()) return error("没有需要补齐的缺料");

        double[] poolStock = s.stock.clone();
        double[] poolCache = s.aeCache != null ? s.aeCache.clone() : new double[s.numItems];
        double[] poolTotal = new double[s.numItems];
        for (int i = 0; i < s.numItems; i++) poolTotal[i] = poolStock[i] + poolCache[i];
        double[] extraReserved = new double[s.numItems];
        int slotsUsed = queues[cpu].size();
        int okCount = 0;
        int submitted = 0;
        StringJoiner itemsJson = new StringJoiner(",", "[", "]");

        for (Map.Entry<String, Integer> e : merged.entrySet()) {
            String itemId = e.getKey();
            int count = e.getValue();
            Integer idx = s.itemMap.get(itemId);
            if (idx == null) {
                itemsJson.add("{\"id\":\"" + MiniJson.escape(itemId) + "\",\"qty\":" + count +
                    ",\"ok\":false,\"loop\":false,\"steps\":0,\"missing\":[],\"msg\":\"未知物品\"}");
                continue;
            }
            long maxCount = s.itemFluid[idx] ? 2000000000L : 100000000L;
            if (count > maxCount || count > s.getStorageCap(idx)) {
                itemsJson.add("{\"id\":\"" + MiniJson.escape(itemId) + "\",\"qty\":" + count +
                    ",\"ok\":false,\"loop\":false,\"steps\":0,\"missing\":[],\"msg\":\"超出单次下单或 ME 容量\"}");
                continue;
            }
            if (slotsUsed >= MAX_JOBS_PER_CPU) {
                itemsJson.add("{\"id\":\"" + MiniJson.escape(itemId) + "\",\"qty\":" + count +
                    ",\"ok\":false,\"loop\":false,\"steps\":0,\"missing\":[],\"msg\":\"CPU #" + (cpu + 1) + " 队列已满\"}");
                continue;
            }
            Plan p = new Plan(poolTotal);
            try {
                p.need(idx, count, true);
            } catch (IllegalArgumentException ex) {
                itemsJson.add("{\"id\":\"" + MiniJson.escape(itemId) + "\",\"qty\":" + count +
                    ",\"ok\":false,\"loop\":false,\"steps\":0,\"missing\":[],\"msg\":\"递归规模过大，请拆单\"}");
                continue;
            }
            Job j = p.job;
            j.cpu = cpu;
            j.item = idx;
            j.amount = count;
            j.initProgress();
            String missing = pairs(p.missing);
            boolean craftable = missing.equals("[]") && !j.steps.isEmpty();
            String msg = "";
            double[] outputs = delivery(j);
            if (!craftable) {
                msg = p.loop ? "检测到循环依赖" : (j.steps.isEmpty() && missing.equals("[]") ? "未接入可用 ME 机器" : "缺上游原料或未接入对应机器");
            } else {
                for (int i = 0; i < s.numItems; i++) {
                    double stockTake = Math.min(poolStock[i], j.buffer[i]);
                    if (outputs[i] > EPS && poolStock[i] - stockTake + reserved(i) + extraReserved[i] + outputs[i] > s.getStorageCap(i) + EPS) {
                        craftable = false;
                        msg = "成品或副产物仓位不足";
                        break;
                    }
                }
            }
            if (craftable) {
                for (int i = 0; i < s.numItems; i++) {
                    double take = j.buffer[i];
                    double fromFree = Math.min(poolStock[i], take);
                    poolStock[i] = Math.max(0, poolStock[i] - fromFree);
                    double rem = take - fromFree;
                    if (rem > 0) poolCache[i] = Math.max(0, poolCache[i] - rem);
                    poolTotal[i] = poolStock[i] + poolCache[i];
                    if (outputs[i] > EPS) extraReserved[i] += outputs[i];
                }
                slotsUsed++;
                okCount++;
                if (submit) {
                    j.id = nextIds[cpu]++;
                    for (int i = 0; i < s.numItems; i++) s.consumeFreeFirst(i, j.buffer[i]);
                    queues[cpu].add(j);
                    submitted++;
                    msg = "已加入 CPU #" + (cpu + 1);
                } else {
                    msg = "可自动合成";
                }
            }
            itemsJson.add("{\"id\":\"" + MiniJson.escape(itemId) + "\",\"qty\":" + count +
                ",\"jobId\":" + j.id + ",\"ok\":" + craftable + ",\"loop\":" + p.loop + ",\"steps\":" + j.steps.size() +
                ",\"missing\":" + missing + ",\"msg\":\"" + MiniJson.escape(msg) + "\"}");
        }
        if (submit && submitted > 0) rebuildIncoming(cpu);
        boolean resOk = submit ? submitted > 0 : okCount > 0;
        String summaryMsg = submit
            ? (submitted > 0 ? "已提交 " + submitted + "/" + merged.size() + " 项缺料至 CPU #" + (cpu + 1) : "没有可提交的合成项")
            : (okCount > 0 ? "可合成 " + okCount + "/" + merged.size() + " 项" : "当前缺料暂无可用 ME 样板或上游原料");
        return "{\"ok\":" + resOk + ",\"cpu\":" + cpu + ",\"ready\":" + okCount +
            ",\"submitted\":" + submitted + ",\"total\":" + merged.size() +
            ",\"msg\":\"" + MiniJson.escape(summaryMsg) + "\",\"items\":" + itemsJson + "}";
    }

    static String error(String msg) { return "{\"ok\":false,\"msg\":\"" + msg + "\"}"; }

    boolean busy(PlacedNode n) {
        if (n == null) return false;
        for (int c = 0; c < MAX_CPUS; c++) {
            for (Job j : queues[c]) {
                for (Step step : j.steps) if (step.node == n) return true;
            }
        }
        return false;
    }

    private static final class Rule {
        int target, limit;
        String status="等待检查";
        Rule(int t,int l){target=t;limit=l;}
    }
    private final Map<Integer,Rule> rules=new LinkedHashMap<>();
    private double checkTime;
    private int cursor;

    private Job running(int item){
        for(var q:queues)for(Job job:q)if(job.workerLimit>0 && job.item==item)return job;
        return null;
    }

    String maintain(String id,int target,int limit){
        Integer item=s.itemMap.get(id);
        long maxTarget = (item != null && s.itemFluid[item]) ? 2000000000L : 100000000L;
        if(item==null || target<0 || target>maxTarget || target>s.getStorageCap(item)
                || limit<1 || limit>64)return error("目标超出仓容或并行数不在 1–64");
        Job job=running(item);
        Rule old=rules.get(item);
        if(job!=null && (old==null || old.target!=target))release(job,false);
        else if(job!=null)job.workerLimit=limit;
        if(target==0)rules.remove(item);
        else rules.put(item,new Rule(target,limit));
        checkTime=0;
        return "{\"ok\":true,\"msg\":\""+(target==0?"已停止库存请求":"已设置库存请求")+"\"}";
    }

    String rulesJson(){
        StringJoiner out=new StringJoiner(",","[","]");
        rules.forEach((i,r)->{
            Job job=running(i);
            String state=job!=null?"CPU #"+(job.cpu+1)+" 补货中":s.stock[i]+EPS>=r.target?"已达标":
                s.stock[i]+reserved(i)+EPS>=r.target?"等待在途交付":r.status;
            out.add("{\"item\":\""+MiniJson.escape(s.itemIds[i])+"\",\"target\":"+r.target+
                ",\"limit\":"+r.limit+",\"incoming\":"+reserved(i)+",\"status\":\""+MiniJson.escape(state)+"\"}");
        });
        return out.toString();
    }

    void restoreRules(Object data){
        for(Object o:MiniJson.asList(data)){
            var row=MiniJson.asMap(o);
            int t=MiniJson.asInt(row.get("target"),0),l=MiniJson.asInt(row.get("limit"),0);
            Integer i=s.itemMap.get(MiniJson.asStr(row.get("item"),""));
            long maxTarget = (i != null && s.itemFluid[i]) ? 2000000000L : 100000000L;
            if(i!=null && t>0 && t<=maxTarget && l>=1 && l<=64)rules.put(i,new Rule(t,l));
        }
    }

    private void replenish(double dt){
        if(rules.isEmpty() || (checkTime-=dt)>EPS)return;
        checkTime=.5;
        var items=new ArrayList<>(rules.keySet());
        int attempts=0;
        for(int k=0;k<items.size();k++){
            cursor%=items.size();
            int i=items.get(cursor++);
            Rule rule=rules.get(i);
            if(running(i)!=null)continue;
            int qty=(int)Math.ceil(rule.target-s.stock[i]-reserved(i)-EPS);
            if(qty<=0){rule.status="等待检查";continue;}
            int cpu=pickBestCpu();
            if(!queues[cpu].isEmpty()){rule.status="等待空闲 CPU";cursor--;return;}
            String result=request(cpu,s.itemIds[i],qty,true);
            if(!queues[cpu].isEmpty()){
                queues[cpu].get(0).workerLimit=rule.limit;
                rule.status="等待检查";
            }else{
                var info=MiniJson.asMap(MiniJson.parse(result));
                rule.status=MiniJson.asStr(info.get("msg"),"缺原料或可用样板");
            }
            if(++attempts>=4)return;
        }
    }

    void beginTick(double dt) {
        replenish(dt);
        tickAssignments.clear();
        lastWorkers.clear();
        lastWorkers.putAll(tickWorkers);
        tickWorkers.clear();
        tickJobCaps.clear();
        tickStepWorkers.clear();
        reserveStepLeft.clear();
        reserveJobBuf.clear();
        reservedRounds.clear();
    }

    /**
     * Pre-allocates rounds for node n against shared step.left and job.buffer BEFORE
     * power demand is summed, so collaborating workers never double-bill the final round.
     */
    double reserve(PlacedNode n, double requestedRounds) {
        if (requestedRounds <= EPS) return 0.0;
        Assignment a = tickAssignments.get(n);
        if (a == null) return 0.0;
        Job j = a.job;
        Step step = a.step;
        if (step.left <= EPS || !j.steps.contains(step)) return 0.0;
        double rem = reserveStepLeft.computeIfAbsent(step, st -> st.left);
        if (rem <= EPS) return 0.0;
        double[] avail = reserveJobBuf.computeIfAbsent(j, jb -> jb.buffer.clone());
        RecipeDef r = step.r;
        double ready = maxRoundsReady(r, avail);
        double alloc = Math.min(requestedRounds, Math.min(rem, ready));
        if (alloc <= EPS) return 0.0;
        reserveStepLeft.put(step, rem - alloc);
        for (int k = 0; k < r.inItems.length; k++) {
            int i = r.inItems[k];
            avail[i] = Math.max(0.0, avail[i] - alloc * r.inQtys[k]);
        }
        reservedRounds.put(n, alloc);
        return alloc;
    }

    int activeRecipe(PlacedNode n) {
        Assignment a=tickAssignments.get(n);
        return a==null?-1:s.recipeMap.getOrDefault(a.step.r.id,-1);
    }

    private int effectiveJobCap(Job j) {
        if (j.workerLimit > 0) return j.workerLimit;
        Integer cached = tickJobCaps.get(j);
        if (cached != null) return cached;
        double totalLeft = 0.0;
        for (Step st : j.steps) totalLeft += st.left;
        int cap = Math.max(2, Math.min(32, j.steps.size() * 4 + (int) Math.min(16, Math.ceil(totalLeft / 64.0))));
        tickJobCaps.put(j, cap);
        return cap;
    }

    private static int effectiveStepCap(Step st) {
        return Math.max(1, (int) Math.min(32, Math.ceil(st.left)));
    }

    private Assignment recordAssign(PlacedNode n, Job j, Step t) {
        Assignment a = new Assignment(j, t);
        tickAssignments.put(n, a);
        tickWorkers.put(j, tickWorkers.getOrDefault(j, 0) + 1);
        tickStepWorkers.put(t, tickStepWorkers.getOrDefault(t, 0) + 1);
        return a;
    }

    /**
     * Assigns an active crafting step to ME-connected node n.
     * Enforces per-job and per-step worker caps so tiny jobs never fan out across hundreds of idle machines.
     */
    Step activeFor(PlacedNode n) {
        if (n == null || !n.cpu || !n.enabled) return null;
        int limit = MAX_CPUS;
        // Pass 1: exact owner of head step
        for (int c = 0; c < limit; c++) {
            if (queues[c].isEmpty()) continue;
            Job j = queues[c].get(0);
            if (tickWorkers.getOrDefault(j, 0) >= effectiveJobCap(j)) continue;
            Step head = j.steps.peekFirst();
            if (head != null && head.node == n && head.left > EPS
                    && tickStepWorkers.getOrDefault(head, 0) < effectiveStepCap(head)
                    && maxRoundsReady(j, head) > EPS) {
                return recordAssign(n, j, head).step;
            }
        }
        // Pass 2: exact owner of any ready parallel branch in an active job
        for (int c = 0; c < limit; c++) {
            if (queues[c].isEmpty()) continue;
            Job j = queues[c].get(0);
            if (tickWorkers.getOrDefault(j, 0) >= effectiveJobCap(j)) continue;
            for (Step st : j.steps) {
                if (st.node == n && st.left > EPS
                        && tickStepWorkers.getOrDefault(st, 0) < effectiveStepCap(st)
                        && maxRoundsReady(j, st) >= 1.0 - 1e-6 && canRunOn(n, st)) {
                    return recordAssign(n, j, st).step;
                }
            }
        }
        // Pass 3: idle duplicate machine helps ANY ready step within job/step worker caps
        Job bestJob = null;
        Step bestStep = null;
        int bestScore = Integer.MIN_VALUE;
        for (int c = 0; c < limit; c++) {
            if (queues[c].isEmpty()) continue;
            Job j = queues[c].get(0);
            int workers = tickWorkers.getOrDefault(j, 0);
            if (workers >= effectiveJobCap(j)) continue;
            Step head = j.steps.peekFirst();
            for (Step st : j.steps) {
                if (st.left <= EPS || !canRunOn(n, st)) continue;
                int sw = tickStepWorkers.getOrDefault(st, 0);
                if (sw >= effectiveStepCap(st)) continue;
                double ready = maxRoundsReady(j, st);
                if (ready <= EPS) continue;
                if (st != head && ready < 1.0 - 1e-6) continue;
                int score = (n.recipeIdx == st.r.idx ? 1000 : 0)
                    + (st == head ? 200 : 0)
                    - workers * 20
                    - sw * 10
                    + (st.left > 1.5 ? 10 : 0);
                if (score > bestScore) {
                    bestScore = score;
                    bestJob = j;
                    bestStep = st;
                }
            }
        }
        if (bestStep != null) {
            return recordAssign(n, bestJob, bestStep).step;
        }
        return null;
    }

    private void recordDone(Job j) {
        recentDone.addLast(new DoneEvent(nextDoneSeq++, j.cpu, j.id, j.item, j.amount, System.currentTimeMillis()));
        while (recentDone.size() > MAX_DONE_EVENTS) recentDone.removeFirst();
    }

    private void release(Job j, boolean completed) {
        if (completed) {
            // 仅保护目标成品（手动订单）以及待建任务仍缺的材料；副产物与小数过程碎料直接退回 ME，避免散满 AE 缓存。
            for (int i = 0; i < s.numItems; i++) {
                double q = j.buffer[i];
                if (q <= 1e-9) continue;
                boolean isTarget = (j.workerLimit == 0 && i == j.item);
                double needForPending = s.pendingCacheDeficit(i);
                double toCache = isTarget ? q : Math.min(q, needForPending);
                double cached = toCache > 1e-9 ? s.depositAeCache(i, toCache) : 0.0;
                double leftover = q - cached;
                if (leftover > 1e-9) s.stock[i] += leftover;
            }
        } else {
            for (int i = 0; i < s.numItems; i++) {
                if (j.buffer[i] > 1e-9) s.stock[i] += j.buffer[i];
            }
        }
        int cpu = Math.max(0, Math.min(MAX_CPUS - 1, j.cpu));
        if (queues[cpu].remove(j)) rebuildIncoming(cpu);
        if (completed) {
            recordDone(j);
            // 若本次完单刚好凑齐待建机器/批量造机/堆叠材料，立即由引擎原子合成，不留零件在缓存里。
            s.tryFinalizePendingBuilds();
        }
    }

    String cancel(int id) {
        return cancel(0, id);
    }

    String cancel(int cpuRaw, int id) {
        if(cpuRaw<0 || cpuRaw>=MAX_CPUS)return error("无效 CPU");
        int cpu=cpuRaw;
        for (Job j : queues[cpu]) {
            if (j.id == id) { if(j.workerLimit>0)rules.remove(j.item); release(j, false); return "{\"ok\":true,\"cpu\":" + cpu + "}"; }
        }
        return error("订单已结束");
    }

    void run(PlacedNode n, double cycles, double dt) {
        Assignment a = tickAssignments.get(n);
        if (a == null) return;
        Double alloc = reservedRounds.remove(n);
        if (alloc == null || alloc <= EPS) return;
        Job j = a.job;
        Step step = a.step;
        if (step.left <= EPS || !j.steps.contains(step)) return;
        RecipeDef r = step.r;
        double ready = maxRoundsReady(j, step);
        double count = Math.min(alloc, Math.min(step.left, Math.min(cycles * dt, ready)));
        if (count <= EPS) return;
        for (int k = 0; k < r.inItems.length; k++) {
            int i = r.inItems[k];
            j.buffer[i] = Math.max(0, j.buffer[i] - count * r.inQtys[k]);
            s.tempCons[i] += count * r.inQtys[k] / dt;
        }
        for (int k = 0; k < r.outItems.length; k++) {
            int i = r.outItems[k];
            double qty = count * r.outQtys[k] * SimulationEngine.effectiveChance(r, k, step.node.mode);
            j.buffer[i] += qty;
            s.totalProduced[i] += qty;
            s.tempProd[i] += qty / dt;
        }
        step.left -= count;
        j.doneRounds = Math.min(j.totalRounds, j.doneRounds + count);
        if (step.left < EPS) {
            j.steps.remove(step);
            j.done++;
        }
        if (j.steps.isEmpty()) release(j, true);
    }

    private String json(Job j, boolean full) {
        StringJoiner steps = new StringJoiner(",", "[", "]");
        for (Step t : j.steps) {
            steps.add("[" + t.node.id + ",\"" + MiniJson.escape(t.r.id) + "\"," + t.left + "]");
            if (!full) break;
        }
        int workers = tickWorkers.getOrDefault(j, lastWorkers.getOrDefault(j, 0));
        return "{\"cpu\":" + j.cpu + ",\"id\":" + j.id + ",\"item\":" + j.item + ",\"qty\":" + j.amount +
            ",\"done\":" + j.done + ",\"remaining\":" + j.steps.size() +
            ",\"prog\":" + (Math.round(j.progressRatio() * 1000.0) / 1000.0) +
            ",\"workerLimit\":" + j.workerLimit + ",\"workers\":" + workers +
            ",\"steps\":" + steps +
            (full ? ",\"held\":" + pairs(j.buffer) : "") + "}";
    }

    String json(boolean full) {
        StringJoiner jobs = new StringJoiner(",", "[", "]");
        for (int c = 0; c < MAX_CPUS; c++) {
            for (Job j : queues[c]) jobs.add(json(j, full));
        }
        return jobs.toString();
    }

    String doneEventsJson() {
        StringJoiner arr = new StringJoiner(",", "[", "]");
        for (DoneEvent e : recentDone) {
            arr.add("[" + e.seq + "," + e.cpu + "," + e.id + "," + e.item + "," + e.qty + "," + e.ts + "]");
        }
        return arr.toString();
    }

    void reset() {
        rules.clear();cursor=0;checkTime=0;
        for (int c = 0; c < MAX_CPUS; c++) {
            queues[c].clear();
            incoming[c] = new double[0];
            nextIds[c] = 1;
        }
        tickAssignments.clear();
        tickWorkers.clear();
        tickJobCaps.clear();
        tickStepWorkers.clear();
        lastWorkers.clear();
        reserveStepLeft.clear();
        reserveJobBuf.clear();
        reservedRounds.clear();
        recentDone.clear();
    }

    void restore(Object data) {
        reset();
        for (Object o : MiniJson.asList(data)) {
            Map<String, Object> row = MiniJson.asMap(o);
            int cpu = Math.max(0, Math.min(MAX_CPUS - 1, MiniJson.asInt(row.get("cpu"), 0)));
            Job j = new Job();
            j.cpu = cpu;
            j.workerLimit=Math.max(0,Math.min(64,MiniJson.asInt(row.get("workerLimit"),0)));
            j.id = MiniJson.asInt(row.get("id"), 0);
            j.done = MiniJson.asInt(row.get("done"), 0);
            j.amount = MiniJson.asDouble(row.get("qty"), 0);
            j.item = MiniJson.asInt(row.get("item"), -1);
            nextIds[cpu] = Math.max(nextIds[cpu], j.id + 1);
            for (Object pair : MiniJson.asList(row.get("held"))) {
                List<Object> a = MiniJson.asList(pair);
                if (a.size() != 2) continue;
                int i = MiniJson.asInt(a.get(0), -1);
                if (i >= 0 && i < s.numItems) j.buffer[i] = Math.max(0, MiniJson.asDouble(a.get(1), 0));
            }
            boolean valid = j.item >= 0 && j.item < s.numItems && j.id > 0;
            double[] check = j.buffer.clone();
            for (Object seq : MiniJson.asList(row.get("steps"))) {
                List<Object> a = MiniJson.asList(seq);
                if (a.size() != 3) { valid = false; break; }
                PlacedNode n = s.findNode(MiniJson.asInt(a.get(0), -1));
                Integer idx = s.recipeMap.get(a.get(1));
                double left = MiniJson.asDouble(a.get(2), 0);
                if (n == null || !n.cpu || idx == null || left <= 0 || !s.compatible(s.machines[n.machineIdx], idx)) {
                    valid = false;
                    break;
                }
                RecipeDef r = s.recipes[idx];
                if (r.eu < 0 || r.steam < 0 || !s.supports(s.machines[n.machineIdx], s.effectiveTier(n), r)) {
                    valid = false;
                    break;
                }
                for (int k = 0; k < r.inItems.length; k++) {
                    if ((check[r.inItems[k]] -= left * r.inQtys[k]) < -1e-5) valid = false;
                }
                for (int k = 0; k < r.outItems.length; k++) {
                    check[r.outItems[k]] += left * r.outQtys[k] * SimulationEngine.effectiveChance(r, k, n.mode);
                }
                j.steps.add(new Step(n, r, left));
            }
            if (valid && !j.steps.isEmpty()) {
                j.initProgress();
                queues[cpu].add(j);
                rebuildIncoming(cpu);
            } else {
                release(j, false);
            }
        }
    }
}
