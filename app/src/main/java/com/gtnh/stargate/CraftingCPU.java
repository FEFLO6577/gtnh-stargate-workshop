package com.gtnh.stargate;

import java.util.*;
import com.gtnh.stargate.SimulationEngine.PlacedNode;
import com.gtnh.stargate.SimulationEngine.RecipeDef;

/** Four independent concurrent FIFO crafting CPUs. All calls occur under SimulationEngine.lock. */
final class CraftingCPU {
    static final int NUM_CPUS = 4;
    static final int MAX_JOBS_PER_CPU = 16;
    private static final double EPS = 1e-8;

    private final SimulationEngine s;
    @SuppressWarnings("unchecked")
    private final List<Job>[] queues = new List[NUM_CPUS];
    private final double[][] incoming = new double[NUM_CPUS][];
    private final int[] nextIds = new int[NUM_CPUS];

    CraftingCPU(SimulationEngine engine) {
        s = engine;
        for (int c = 0; c < NUM_CPUS; c++) {
            queues[c] = new ArrayList<>();
            incoming[c] = new double[0];
            nextIds[c] = 1;
        }
    }

    private int clampCpu(int cpu) {
        return cpu < 0 ? 0 : Math.min(NUM_CPUS - 1, cpu);
    }

    double reserved(int item) {
        double sum = 0.0;
        for (int c = 0; c < NUM_CPUS; c++) {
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
        Step(PlacedNode n, RecipeDef recipe, double count) { node = n; r = recipe; left = count; }
    }

    private class Job {
        int cpu, id, item, done;
        double amount;
        double[] buffer = new double[s.numItems];
        Deque<Step> steps = new ArrayDeque<>();
    }

    private class Plan {
        final Job job = new Job();
        double[] available, extras = new double[s.numItems], missing = new double[s.numItems];
        final boolean[] visiting = new boolean[s.numItems];
        int budget = 3000;
        boolean loop;

        Plan() { available = s.stock.clone(); }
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
            // Prefer selected pattern; respect patternLock when enabled.
            List<Step> choices = new ArrayList<>();
            Set<Integer> seen = new HashSet<>();
            for (int pass = 0; pass < 2; pass++) {
                for (PlacedNode n : s.nodes) {
                    if (!n.cpu || !n.enabled) continue;
                    if (pass == 1 && n.patternLock) continue;
                    for (int idx : s.machines[n.machineIdx].allowedRecipes) {
                        if ((idx == n.recipeIdx) != (pass == 0) || seen.contains(idx)) continue;
                        RecipeDef r = s.recipes[idx];
                        if (r.eu < 0 || r.steam < 0 || r.coilReq > s.coilTier ||
                            !s.supports(s.machines[n.machineIdx], n.voltageTier, r)) continue;
                        for (int k = 0; k < r.outItems.length; k++) {
                            if (r.outItems[k] == item && r.outQtys[k] > 0 && r.outChances[k] >= 1.0 - 1e-9) {
                                seen.add(idx);
                                choices.add(new Step(n, r, Math.max(1, Math.ceil(qty / r.outQtys[k] - 1e-10))));
                            }
                        }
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
        int cpu = clampCpu(cpuRaw);
        Integer idx = s.itemMap.get(item);
        if (idx == null || count < 1 || count > 100000000 || count > s.getStorageCap(idx)) {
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
        String missing = pairs(p.missing);
        boolean ok = missing.equals("[]") && !j.steps.isEmpty();
        double[] outputs = delivery(j);
        if (ok) {
            for (int i = 0; i < s.numItems; i++) {
                if (outputs[i] > EPS && s.stock[i] - j.buffer[i] + reserved(i) + outputs[i] > s.getStorageCap(i) + EPS) {
                    return error("成品或副产物仓位不足，请清理库存、减少数量或扩容");
                }
            }
        }
        if (submit && ok) {
            j.id = nextIds[cpu]++;
            for (int i = 0; i < s.numItems; i++) s.stock[i] = Math.max(0, s.stock[i] - j.buffer[i]);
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
        int cpu = clampCpu(cpuRaw);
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
                merged.put(id, (int) Math.min(100000000L, sum));
            }
        } catch (Exception ex) {
            return error("缺料清单格式无效");
        }
        if (merged.isEmpty()) return error("没有需要补齐的缺料");

        double[] pool = s.stock.clone();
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
            if (count > 100000000 || count > s.getStorageCap(idx)) {
                itemsJson.add("{\"id\":\"" + MiniJson.escape(itemId) + "\",\"qty\":" + count +
                    ",\"ok\":false,\"loop\":false,\"steps\":0,\"missing\":[],\"msg\":\"超出单次下单或 ME 容量\"}");
                continue;
            }
            if (slotsUsed >= MAX_JOBS_PER_CPU) {
                itemsJson.add("{\"id\":\"" + MiniJson.escape(itemId) + "\",\"qty\":" + count +
                    ",\"ok\":false,\"loop\":false,\"steps\":0,\"missing\":[],\"msg\":\"CPU #" + (cpu + 1) + " 队列已满\"}");
                continue;
            }
            Plan p = new Plan(pool);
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
            String missing = pairs(p.missing);
            boolean craftable = missing.equals("[]") && !j.steps.isEmpty();
            String msg = "";
            double[] outputs = delivery(j);
            if (!craftable) {
                msg = p.loop ? "检测到循环依赖" : (j.steps.isEmpty() && missing.equals("[]") ? "未接入可用 ME 机器" : "缺上游原料或未接入对应机器");
            } else {
                for (int i = 0; i < s.numItems; i++) {
                    if (outputs[i] > EPS && pool[i] - j.buffer[i] + reserved(i) + extraReserved[i] + outputs[i] > s.getStorageCap(i) + EPS) {
                        craftable = false;
                        msg = "成品或副产物仓位不足";
                        break;
                    }
                }
            }
            if (craftable) {
                for (int i = 0; i < s.numItems; i++) {
                    pool[i] = Math.max(0, pool[i] - j.buffer[i]);
                    if (outputs[i] > EPS) extraReserved[i] += outputs[i];
                }
                slotsUsed++;
                okCount++;
                if (submit) {
                    j.id = nextIds[cpu]++;
                    for (int i = 0; i < s.numItems; i++) s.stock[i] = Math.max(0, s.stock[i] - j.buffer[i]);
                    queues[cpu].add(j);
                    submitted++;
                    msg = "已加入 CPU #" + (cpu + 1);
                } else {
                    msg = "可自动合成";
                }
            }
            itemsJson.add("{\"id\":\"" + MiniJson.escape(itemId) + "\",\"qty\":" + count +
                ",\"ok\":" + craftable + ",\"loop\":" + p.loop + ",\"steps\":" + j.steps.size() +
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
        for (int c = 0; c < NUM_CPUS; c++) {
            for (Job j : queues[c]) {
                for (Step step : j.steps) if (step.node == n) return true;
            }
        }
        return false;
    }

    /** Returns the active head step assigned to node n (at most one CPU owns n per tick). */
    Step activeFor(PlacedNode n) {
        for (int c = 0; c < NUM_CPUS; c++) {
            if (queues[c].isEmpty()) continue;
            Step head = queues[c].get(0).steps.peekFirst();
            if (head != null && head.node == n) return head;
        }
        return null;
    }

    private void release(Job j) {
        for (int i = 0; i < s.numItems; i++) s.stock[i] += j.buffer[i];
        int cpu = clampCpu(j.cpu);
        if (queues[cpu].remove(j)) rebuildIncoming(cpu);
    }

    String cancel(int id) {
        return cancel(0, id);
    }

    String cancel(int cpuRaw, int id) {
        int cpu = clampCpu(cpuRaw);
        for (Job j : queues[cpu]) {
            if (j.id == id) { release(j); return "{\"ok\":true,\"cpu\":" + cpu + "}"; }
        }
        // Fallback search across all CPUs if caller didn't pass cpu index
        for (int c = 0; c < NUM_CPUS; c++) {
            for (Job j : queues[c]) {
                if (j.id == id) { release(j); return "{\"ok\":true,\"cpu\":" + c + "}"; }
            }
        }
        return error("订单已结束");
    }

    void run(PlacedNode n, double cycles, double dt) {
        for (int c = 0; c < NUM_CPUS; c++) {
            if (queues[c].isEmpty()) continue;
            Job j = queues[c].get(0);
            Step step = j.steps.peekFirst();
            if (step == null || step.node != n) continue;
            RecipeDef r = step.r;
            double count = Math.min(step.left, cycles * dt);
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
            if (step.left < EPS) { j.steps.removeFirst(); j.done++; }
            if (j.steps.isEmpty()) release(j);
            return;
        }
    }

    private String json(Job j, boolean full) {
        StringJoiner steps = new StringJoiner(",", "[", "]");
        for (Step t : j.steps) {
            steps.add("[" + t.node.id + ",\"" + MiniJson.escape(t.r.id) + "\"," + t.left + "]");
            if (!full) break;
        }
        return "{\"cpu\":" + j.cpu + ",\"id\":" + j.id + ",\"item\":" + j.item + ",\"qty\":" + j.amount +
            ",\"done\":" + j.done + ",\"remaining\":" + j.steps.size() + ",\"steps\":" + steps +
            (full ? ",\"held\":" + pairs(j.buffer) : "") + "}";
    }

    String json(boolean full) {
        StringJoiner jobs = new StringJoiner(",", "[", "]");
        for (int c = 0; c < NUM_CPUS; c++) {
            for (Job j : queues[c]) jobs.add(json(j, full));
        }
        return jobs.toString();
    }

    void reset() {
        for (int c = 0; c < NUM_CPUS; c++) {
            queues[c].clear();
            incoming[c] = new double[0];
            nextIds[c] = 1;
        }
    }

    void restore(Object data) {
        reset();
        for (Object o : MiniJson.asList(data)) {
            Map<String, Object> row = MiniJson.asMap(o);
            int cpu = clampCpu(MiniJson.asInt(row.get("cpu"), 0));
            Job j = new Job();
            j.cpu = cpu;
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
                if (r.eu < 0 || r.steam < 0 || !s.supports(s.machines[n.machineIdx], n.voltageTier, r)) {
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
                queues[cpu].add(j);
                rebuildIncoming(cpu);
            } else {
                release(j);
            }
        }
    }
}
