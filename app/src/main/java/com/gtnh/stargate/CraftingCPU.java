package com.gtnh.stargate;

import java.util.*;
import com.gtnh.stargate.SimulationEngine.PlacedNode;
import com.gtnh.stargate.SimulationEngine.RecipeDef;

/** One FIFO processor. All calls occur under SimulationEngine.lock. */
final class CraftingCPU {
    private final SimulationEngine s;
    private final List<Job> queue = new ArrayList<>();
    private int next = 1;
    // Expected deliveries stay constant as a job converts held stock into outputs.
    private double[] incoming=new double[0];
    double reserved(int item){return incoming.length==0?0:incoming[item];}
    private double[] delivery(Job j){
        double[] out=j.buffer.clone();
        for(Step t:j.steps){
            for(int k=0;k<t.r.inItems.length;k++)out[t.r.inItems[k]]-=t.left*t.r.inQtys[k];
            for(int k=0;k<t.r.outItems.length;k++)out[t.r.outItems[k]]+=t.left*t.r.outQtys[k]*SimulationEngine.effectiveChance(t.r,k,t.node.mode);
        }
        return out;
    }
    private void reserve(Job j){
        if(incoming.length==0)incoming=new double[s.numItems];
        double[] out=delivery(j);
        for(int i=0;i<out.length;i++)incoming[i]+=Math.max(0,out[i]);
    }
    private static final double EPS = 1e-8;
    CraftingCPU(SimulationEngine engine) { s = engine; }

    static final class Step {
        final PlacedNode node;
        final RecipeDef r;
        double left;
        Step(PlacedNode n, RecipeDef recipe, double count) { node=n; r=recipe; left=count; }
    }
    private class Job {
        int id, item, done;
        double amount;
        double[] buffer = new double[s.numItems];
        Deque<Step> steps = new ArrayDeque<>();
    }

    private class Plan {
        final Job job=new Job();
        double[] available=s.stock.clone(), extras=new double[s.numItems], missing=new double[s.numItems];
        final boolean[] visiting=new boolean[s.numItems];
        int budget=3000;
        boolean loop;
        void need(int item, double qty, boolean root) {
            if (!root) {
                double take=Math.min(qty,extras[item]);
                extras[item]-=take; qty-=take;
                take=Math.min(qty,available[item]);
                available[item]-=take; qty-=take;
                job.buffer[item]+=take;
            }
            if (qty<=EPS) return;
            if (--budget<0 || !Double.isFinite(qty) || qty>1e16) throw new IllegalArgumentException();
            if (visiting[item]) { missing[item]+=qty; loop=true; return; }
            visiting[item]=true;
            // Prefer the selected pattern, then recipes with stocked inputs.
            List<Step> choices=new ArrayList<>();
            Set<Integer> seen=new HashSet<>();
            for(int pass=0;pass<2;pass++) for(PlacedNode n:s.nodes) {
                if (!n.cpu || !n.enabled) continue;
                for(int idx:s.machines[n.machineIdx].allowedRecipes) {
                    if ((idx==n.recipeIdx)!=(pass==0) || seen.contains(idx)) continue;
                    RecipeDef r=s.recipes[idx];
                    if (r.eu<0 || r.steam<0 || r.coilReq>s.coilTier ||
                        !s.supports(s.machines[n.machineIdx],n.voltageTier,r)) continue;
                    for(int k=0;k<r.outItems.length;k++) if (r.outItems[k]==item && r.outQtys[k]>0 && r.outChances[k]>=1.0-1e-9) {
                        seen.add(idx);
                        choices.add(new Step(n,r,Math.max(1,Math.ceil(qty/r.outQtys[k]-1e-10))));
                    }
                }
            }
            if (choices.isEmpty()) missing[item]+=qty;
            for(int x=0;x<choices.size();x++) {
                Step step=choices.get(x);
                RecipeDef r=step.r;
                boolean backup=x+1<choices.size();
                double[] av=available, ex=extras, miss=missing, buf=job.buffer;
                boolean wasLoop=loop;
                int size=job.steps.size();
                if (backup) {
                    available=av.clone(); extras=ex.clone(); missing=miss.clone(); job.buffer=buf.clone();
                }
                for(int k=0;k<r.inItems.length;k++) need(r.inItems[k],r.inQtys[k]*step.left,false);
                if (backup && !Arrays.equals(missing,miss)) {
                    available=av; extras=ex; missing=miss; job.buffer=buf; loop=wasLoop;
                    while(job.steps.size()>size) job.steps.removeLast();
                    continue;
                }
                for(int k=0;k<r.outItems.length;k++) if (r.outChances[k]>=1.0-1e-9) extras[r.outItems[k]]+=r.outQtys[k]*step.left;
                extras[item]=Math.max(0,extras[item]-qty);
                job.steps.addLast(step);
                break;
            }
            visiting[item]=false;
        }
    }
    private String pairs(double[] array) {
        StringJoiner out=new StringJoiner(",","[","]");
        for(int i=0;i<array.length;i++) if(array[i]>EPS) out.add("["+i+","+array[i]+"]");
        return out.toString();
    }
    String request(String item,int count,boolean submit) {
        Integer idx=s.itemMap.get(item);
        if(idx==null || count<1 || count>100000000 || count>s.getStorageCap(idx)) return error("超出单次下单范围或 ME 容量");
        if(queue.size()>=32) return error("队列已满");
        Plan p=new Plan();
        try { p.need(idx,count,true); }
        catch(IllegalArgumentException ex) {return error("递归规模过大，请拆单或增加中间品库存");}
        Job j=p.job;
        j.item=idx; j.amount=count;
        String missing=pairs(p.missing);
        boolean ok=missing.equals("[]") && !j.steps.isEmpty();
        double[] outputs=delivery(j);
        if(ok) for(int i=0;i<s.numItems;i++) {
            if(outputs[i]>EPS && s.stock[i]-j.buffer[i]+reserved(i)+outputs[i]>s.getStorageCap(i)+EPS)
                return error("成品或副产物仓位不足，请清理库存、减少数量或扩容");
        }
        if(submit && ok) {
            reserve(j);
            j.id=next++;
            for(int i=0;i<s.numItems;i++) s.stock[i]=Math.max(0,s.stock[i]-j.buffer[i]);
            queue.add(j);
        }
        return "{\"ok\":"+ok+",\"loop\":"+p.loop+",\"missing\":"+missing+",\"delivery\":"+pairs(outputs)+",\"plan\":"+json(j,true)+"}";
    }
    static String error(String msg){return "{\"ok\":false,\"msg\":\""+msg+"\"}";}
    boolean busy(PlacedNode n) {
        for(Job j:queue) for(Step step:j.steps) if(step.node==n)return true;
        return false;
    }
    Step active(){return queue.isEmpty()?null:queue.get(0).steps.peekFirst();}
    private void release(Job j) {
        for(int i=0;i<s.numItems;i++) s.stock[i]+=j.buffer[i];
        if(queue.remove(j)){
            incoming=new double[0];
            for(Job rest:queue)reserve(rest);
        }
    }
    String cancel(int id) {
        for(Job j:queue) if(j.id==id) {release(j);return "{\"ok\":true}";}
        return error("订单已结束");
    }
    void run(double cycles,double dt) {
        Job j=queue.get(0);
        Step step=active();
        RecipeDef r=step.r;
        double count=Math.min(step.left,cycles*dt);
        for(int k=0;k<r.inItems.length;k++) {
            int i=r.inItems[k];
            j.buffer[i]=Math.max(0,j.buffer[i]-count*r.inQtys[k]);
            s.tempCons[i]+=count*r.inQtys[k]/dt;
        }
        for(int k=0;k<r.outItems.length;k++) {
            int i=r.outItems[k];
            double qty=count*r.outQtys[k]*SimulationEngine.effectiveChance(r,k,step.node.mode);
            j.buffer[i]+=qty;
            s.totalProduced[i]+=qty;
            s.tempProd[i]+=qty/dt;
        }
        step.left-=count;
        if(step.left<EPS){j.steps.removeFirst();j.done++;}
        if(j.steps.isEmpty())release(j);
    }
    private String json(Job j,boolean full) {
        StringJoiner steps=new StringJoiner(",","[","]");
        for(Step t:j.steps) {
            steps.add("["+t.node.id+",\""+MiniJson.escape(t.r.id)+"\","+t.left+"]");
            if(!full) break;
        }
        return "{\"id\":"+j.id+",\"item\":"+j.item+",\"qty\":"+j.amount+",\"done\":"+j.done+
            ",\"remaining\":"+j.steps.size()+",\"steps\":"+steps+(full?",\"held\":"+pairs(j.buffer):"")+"}";
    }
    String json(boolean full) {
        StringJoiner jobs=new StringJoiner(",","[","]");
        for(Job j:queue) jobs.add(json(j,full));
        return jobs.toString();
    }
    void reset(){queue.clear();incoming=new double[0];next=1;}
    void restore(Object data) {
        reset();
        for(Object o:MiniJson.asList(data)) {
            Map<String,Object> row=MiniJson.asMap(o);
            Job j=new Job();
            j.id=MiniJson.asInt(row.get("id"),0);
            j.done=MiniJson.asInt(row.get("done"),0);
            j.amount=MiniJson.asDouble(row.get("qty"),0);
            j.item=MiniJson.asInt(row.get("item"),-1);
            next=Math.max(next,j.id+1);
            for(Object pair:MiniJson.asList(row.get("held"))) {
                List<Object> a=MiniJson.asList(pair);
                if(a.size()!=2)continue;
                int i=MiniJson.asInt(a.get(0),-1);
                if(i>=0 && i<s.numItems)j.buffer[i]=Math.max(0,MiniJson.asDouble(a.get(1),0));
            }
            boolean valid=j.item>=0 && j.item<s.numItems && j.id>0;
            double[] check=j.buffer.clone();
            for(Object seq:MiniJson.asList(row.get("steps"))) {
                List<Object> a=MiniJson.asList(seq);
                if(a.size()!=3){valid=false;break;}
                PlacedNode n=s.findNode(MiniJson.asInt(a.get(0),-1));
                Integer idx=s.recipeMap.get(a.get(1));
                double left=MiniJson.asDouble(a.get(2),0);
                if(n==null || !n.cpu || idx==null || left<=0 || !s.compatible(s.machines[n.machineIdx],idx)){
                    valid=false;break;
                }
                RecipeDef r=s.recipes[idx];
                if(r.eu<0 || r.steam<0 || !s.supports(s.machines[n.machineIdx],n.voltageTier,r)){valid=false;break;}
                for(int k=0;k<r.inItems.length;k++) if((check[r.inItems[k]]-=left*r.inQtys[k]) < -1e-5) valid=false;
                for(int k=0;k<r.outItems.length;k++)check[r.outItems[k]]+=left*r.outQtys[k]*SimulationEngine.effectiveChance(r,k,n.mode);
                j.steps.add(new Step(n,r,left));
            }
            if(valid && !j.steps.isEmpty()){queue.add(j);reserve(j);}else release(j);
        }
    }
}
