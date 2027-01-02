import com.gtnh.stargate.SimulationEngine;
import com.gtnh.stargate.SimulationEngine.PlacedNode;
import java.nio.file.*;
import java.util.*;

public final class FactoryTest {
    static SimulationEngine s;
    static void check(boolean v,String label){if(!v)throw new AssertionError(label);}
    static void ok(String msg){check(msg.contains("\"ok\":true"),msg);}
    static void fail(String msg){check(msg.contains("\"ok\":false"),msg);}
    static void eq(double a,double b){check(Math.abs(a-b)<1e-6,a+" != "+b);}
    static int id(String k){return s.itemMap.get(k);}
    static void give(String k,double a){s.stock[id(k)]=a;}
    static double get(String k){return s.stock[id(k)];}
    static void clear(){s.resetNewGame();s.nodes.clear();Arrays.fill(s.stock,0);}
    static PlacedNode node(String m,String r){
        var n=new PlacedNode();n.id=s.nodes.size()+1;n.machineIdx=s.machineMap.get(m);
        n.voltageTier=s.machines[n.machineIdx].minTier;
        n.recipeIdx=s.recipeMap.get(r);n.stackCount=1;n.enabled=true;s.nodes.add(n);return n;
    }
    static void reload(){check(s.importSaveJson(s.exportSaveJson(),false),"save round trip");}
    public static void main(String[] args)throws Exception {
        s=new SimulationEngine(Files.readString(Path.of(args[0])));
        for(int i=0;i<300;i++)s.tick(.1);
        check(get("iron")>36 && get("coke")>0 && get("steam")>0,"starter production");
        clear();give("bronze",100);s.currentTier=15;
        ok(s.placeMachine(0,1,1,"steam_furnace","r_smelt_basic",15));
        var furnace=s.nodes.get(0);eq(furnace.voltageTier,0);
        fail(s.setRecipe(furnace.id,"r_gen_star"));
        double bronze=get("bronze");
        fail(s.placeMachine(0,3,1,"steam_furnace","r_gen_star",0));
        eq(bronze,get("bronze"));fail(s.moveNode(furnace.id,-1,0));
        give("steam",12);s.tick(1);eq(s.steamDemand,0);eq(get("steam"),12);
        give("iron_ore",10);give("tin_ore",10);give("copper_ore",10);
        s.tick(1);eq(s.steamScale,.5);eq(get("steam"),0);eq(s.consRate[id("steam")],12);eq(furnace.euFlow,0);
        clear();var a=node("ore_drill","r_mine_basic");var b=node("ore_drill","r_mine_basic");
        var turbine=node("steam_turbine","r_gen_steam");
        give("steam",10);s.tick(1);eq(a.steamFlow,b.steamFlow);check(a.steamFlow<0 && turbine.euFlow>0,"shared steam for machines and grid charging");eq(-a.steamFlow-b.steamFlow+2*turbine.euFlow,10);eq(get("steam"),0);
        clear();node("coal_boiler","r_boil_coal");give("coal",10);give("water",2000);
        for(int i=0;i<12;i++)node("ore_drill","r_mine_basic");
        s.tick(1);eq(s.steamSupply,240);eq(s.consRate[id("steam")],240);eq(get("steam"),0);
        clear();turbine=node("steam_turbine","r_gen_steam");var dist=node("distillery","r_oil_single");
        give("steam",1000);give("oil",1000);
        fail(s.program(dist.id,0,"{\"oil\":100}"));fail(s.program(dist.id,3,"{\"oil\":99}"));
        fail(s.program(dist.id,3,"{\"oil\":100,\"water\":1}"));
        for(int circuit:new int[]{1,2,3,4,24}){
            ok(s.program(dist.id,circuit,"{\"oil\":100}"));eq(s.recipes[dist.recipeIdx].circuit,circuit);
        }
        ok(s.program(dist.id,3,"{\"oil\":100}"));s.tick(1);
        eq(get("sour_naphtha"),40.0/Math.sqrt(6));eq(get("sour_light_fuel"),0);eq(turbine.euFlow,48);eq(get("steam"),904);
        var bend=node("bender","r_plate_copper");
        ok(s.program(bend.id,10,"{\"copper\":1}"));eq(bend.recipeIdx,s.recipeMap.get("r_bend_foil"));
        fail(s.program(bend.id,2,"{\"copper\":1}"));
        clear();a=node("ore_drill","r_pump_water");b=node("ore_drill","r_pump_water");
        ok(s.setOrder(a.id,"water",100,false));ok(s.setOrder(b.id,"water",100,false));s.tick(1);eq(get("water"),100);
        give("water",65);s.tick(.5);eq(get("water"),100);s.tick(1);eq(a.cyclesPerSec,0);
        b.enabled=false;ok(s.setOrder(a.id,"water",500,true));s.tick(.1);reload();
        s.tick(1);eq(get("water"),600);give("water",50);reload();s.tick(1);eq(get("water"),50);
        ok(s.setOrder(a.id,"water",0,false));s.tick(.1);check(get("water")>50,"continuous");
        fail(s.setOrder(a.id,"iron",5,false));fail(s.setOrder(a.id,"water",Double.NaN,true));
        clear();a=node("coke_oven","r_coke_coal");give("coal",100);
        ok(s.setOrder(a.id,"coke",1,true));s.tick(.25);reload();s.tick(1);eq(get("coke"),1);eq(get("coal"),99);
        ok(s.setRecipe(a.id,"r_coke_wood"));eq(s.nodes.get(0).orderItem,-1);
        clear();a=node("coal_boiler","r_boil_coal");a.stackCount=2;
        fail(s.replaceMachine(a.id,"tst_solar_boiler"));eq(get("bronze"),0);
        Arrays.fill(s.stock,1000);ok(s.replaceMachine(a.id,"tst_solar_boiler"));
        eq(a.recipeIdx,s.recipeMap.get("r_boil_solar"));ok(s.removeNode(a.id));eq(s.getMachineStock("tst_solar_boiler",0),2);ok(s.salvageMachine("tst_solar_boiler",0,2));eq(get("steel"),1000);eq(get("bronze"),1012);
        clear();Arrays.fill(s.stock,100);ok(s.placeMachine(0,0,0,"bender","r_plate_iron",3));
        a=s.nodes.get(0);ok(s.addStackCopy(a.id));eq(get("circ_mv"),96);reload();ok(s.removeNode(a.id));eq(s.getMachineStock("bender",3),2);
        reload();ok(s.salvageMachine("bender",3,2));eq(get("circ_mv"),100);
        clear();Arrays.fill(s.stock,1000);
        var ebf=s.machines[s.machineMap.get("ebf")];
        give("hatch_energy",0);
        for(int k=0;k<ebf.costItems.length;k++)if(ebf.costItems[k]==id("hatch_energy"))give("hatch_energy",ebf.costQtys[k]);
        check(get("hatch_energy")>0,"EBF base hatch");
        give("hatch_energy_mv",0);double[] beforeHatch=s.stock.clone();
        fail(s.craftMachine("ebf",ebf.minTier+1,1));check(Arrays.equals(s.stock,beforeHatch),"overlap atomic");
        give("hatch_energy_mv",1);ok(s.craftMachine("ebf",ebf.minTier+1,1));eq(get("hatch_energy"),0);eq(get("hatch_energy_mv"),0);
        clear();Arrays.fill(s.stock,1000);a=node("bender","r_plate_iron");a.stackCount=2;
        s.machineStock.put("bender|2",1);
        Arrays.fill(s.stock,0);
        fail(s.addStackCopy(a.id,2));fail(s.addStackCopy(a.id,63));fail(s.addStackCopy(a.id,0));
        eq(s.getMachineStock("bender",2),1);eq(a.stackCount,2);
        check(Arrays.equals(s.stock,new double[s.stock.length]),"failed mixed stack charged stock");
        Arrays.fill(s.stock,1000);
        ok(s.addStackCopy(a.id,2));eq(s.getMachineStock("bender",2),0);eq(a.stackCount,4);
        ok(s.unstackNode(a.id,2));eq(s.getMachineStock("bender",2),2);
        s.machineStock.put("bender|2",9999);double[] beforeCap=s.stock.clone();
        fail(s.craftMachine("bender",2,1));fail(s.unstackNode(a.id,1));fail(s.removeNode(a.id));
        check(Arrays.equals(s.stock,beforeCap)&&a.stackCount==2,"full machine stock");
        ok(s.salvageMachine("bender",2,1));ok(s.unstackNode(a.id,1));eq(s.getMachineStock("bender",2),9999);
        ok(s.craft("pending","[{\"kind\":\"craft\"}]",0));reload();
        check(s.getSnapshotJson().contains("\\\"craft\\\""),"pending roundtrip");
        clear();a=node("macerator","r_smelt_basic");node("gtnl_steam_circuit","r_circ_lv").voltageTier=4;
        String old=s.exportSaveJson().replace("\"v\":6","\"v\":2").replace(",\"legacy\":0","").replace(",\"mode\":0","").replace(",\"pri\":1","").replace(",\"mnt\":1000","").replace(",\"hatch\":0","").replace(",\"plock\":false","");
        check(s.importSaveJson(old,false),"v2 import");eq(s.nodes.get(1).voltageTier,0);check(!s.nodes.get(0).enabled,"unsafe migrated recipe");
        ok(s.removeNode(a.id));eq(get("steel"),8);eq(get("hull_lv"),0);
        check(!s.importSaveJson("{\"nd\":[]}",false),"incomplete save");eq(get("steel"),8);
        String save=s.exportSaveJson();
        check(!s.importSaveJson(save.substring(0,save.length()-2),false),"truncated save");eq(get("steel"),8);
        s.paused=true;reload();check(s.paused,"pause");
        clear();a=node("steam_compressor","r_plate_iron");give("iron",10);give("steam",10000);
        fail(s.craft("plan","iron_plate",3));fail(s.craft("upgrade","",a.id));
        ok(s.craft("link","",a.id));ok(s.craft("plan","iron_plate",3));eq(get("iron"),10);
        give("iron_plate",s.getStorageCap(id("iron_plate"))-2);
        fail(s.craft("submit","iron_plate",3));give("iron_plate",0);
        ok(s.craft("submit","iron_plate",3));eq(get("iron"),7);
        fail(s.craft("submit","iron_plate",8));fail(s.craft("link","",a.id));
        reload();ok(s.craft("cancel","",1));eq(get("iron"),10);
        ok(s.craft("submit","iron_screw",10));ok(s.craft("submit","iron_plate",2));
        s.tick(.1);reload();
        for(int t=0;t<500;t++)s.tick(.1);
        check(s.totalAvail(id("iron_screw"))>=9.999,"recursive order");eq(s.totalAvail(id("iron_plate")),2);
        clear();a=node("bender","r_plate_iron");a.voltageTier=2;s.currentTier=3;
        fail(s.craft("upgrade","",a.id));
        give("circ_mv",2);fail(s.craft("upgrade","",a.id));
        give("hull_mv",1);give("motor_mv",2);give("piston_mv",2);
        ok(s.craft("upgrade","",a.id));
        eq(a.voltageTier,3);eq(get("circ_mv"),0);eq(get("hull_mv"),0);eq(get("motor_mv"),0);eq(get("piston_mv"),0);
        clear();a=node("coke_oven","r_coke_coal");give("coal",100);
        fail(s.craft("parallel","-1",a.id));ok(s.craft("parallel","1",a.id));
        reload();eq(s.nodes.get(0).parallelLimit,1);
        // v1.6.0: multiblock work modes & chance outputs
        clear();var single=node("steam_furnace","r_smelt_basic");
        fail(s.craft("mode","1",single.id));
        var wash=node("industrial_washer","p16_d20ee2819fe71b");
        fail(s.craft("mode","4",wash.id));fail(s.craft("mode","-1",wash.id));
        ok(s.craft("mode","0",wash.id));
        give("crushed_iron",1000);give("water",1000000);give("antimatter",100000);give("naq_fuel_5",100000);node("gtnl_artificial_star","r_gen_star");
        s.tick(1);double baseRatio=s.totalProduced[id("dust_nickel")]/s.totalProduced[id("washed_iron")];
        check(Math.abs(baseRatio-0.1111)<1e-3,"base chance ratio "+baseRatio);
        double stdRate=wash.cyclesPerSec, stdEu=Math.abs(wash.euFlow);
        ok(s.craft("mode","1",wash.id));s.tick(1);
        check(wash.cyclesPerSec>stdRate*1.15 && Math.abs(wash.euFlow)>stdEu*1.3,"turbo speed/eu");
        ok(s.craft("mode","2",wash.id));s.tick(1);
        check(wash.cyclesPerSec<stdRate*0.75 && Math.abs(wash.euFlow)<stdEu*0.7,"eco speed/eu");
        ok(s.craft("mode","3",wash.id));
        Arrays.fill(s.totalProduced,0);give("crushed_iron",1000);give("water",1000000);
        s.tick(1);double boostRatio=s.totalProduced[id("dust_nickel")]/s.totalProduced[id("washed_iron")];
        check(Math.abs(boostRatio-0.1111*1.35)<1e-3,"boosted chance ratio "+boostRatio);
        reload();eq(s.nodes.get(1).mode,3);
        // Save v4 backward compatibility (missing mode defaults to 0)
        String v4save=s.exportSaveJson().replace("\"v\":6","\"v\":4").replace(",\"mode\":3","");
        check(s.importSaveJson(v4save,false),"v4 import");eq(s.nodes.get(1).mode,0);
        // Chance output capped at 100%
        clear();var sifter=node("digester","p16_sift_monazite");sifter.voltageTier=6;
        ok(s.craft("mode","3",sifter.id));give("monazite_mud",100000);give("antimatter",100000);give("naq_fuel_5",100000);node("gtnl_artificial_star","r_gen_star");
        s.tick(1);
        check(s.totalProduced[id("rare_earth_cl")]/500.0 <= (sifter.cyclesPerSec+1e-9),"chance cap <= 100%");
        check(Math.abs(s.totalProduced[id("rare_earth_cl")]/500.0 - sifter.cyclesPerSec)<1e-5,"chance cap == 100%");
        // CraftingCPU must not rely on low-chance byproduct as guaranteed source
        clear();wash=node("industrial_washer","p16_d20ee2819fe71b");
        give("crushed_iron",100);give("water",100000);
        ok(s.craft("link","",wash.id));
        fail(s.craft("plan","dust_nickel",1));
        ok(s.craft("submit","washed_iron",1));
        fail(s.craft("mode","3",wash.id));
        // Incoming iron plates occupy output space, not the free iron plates on hand.
        clear();var maker=node("steam_compressor","r_plate_iron");
        var sink=node("steam_compressor","r_casing_bronze_brick");
        give("steam",10000);give("bronze_plate",20);give("iron_plate",2);give("iron",10);
        ok(s.craft("link","",maker.id));ok(s.craft("submit:0","iron_plate",5));
        s.tick(.1);check(sink.cyclesPerSec>0 && get("iron_plate")<2,"incoming must not block free inputs");
        clear();int plate=id("iron_plate");double cap=s.getStorageCap(plate);
        give("iron_plate",cap-2);s.aeCache[plate]=5;
        ok(s.craft("cacheRelease","*",0));eq(get("iron_plate"),cap);eq(s.aeCache[plate],3);
        fail(s.craft("cacheRelease","iron_plate",0));eq(s.aeCache[plate],3);
        give("iron_plate",0);ok(s.craft("cacheRelease","iron_plate",0));eq(get("iron_plate"),3);
        // Stock requests use one free CPU per item, including after reload.
        clear();var ra=node("steam_compressor","r_plate_iron");var rb=node("steam_compressor","r_plate_iron");
        give("iron",30);give("steam",10000);
        ok(s.craft("link","",ra.id));ok(s.craft("link","",rb.id));
        fail(s.craft("restock:0","iron_plate",10));fail(s.craft("restock:65","iron_plate",10));
        ok(s.craft("submit:0","iron_plate",4));
        ok(s.craft("restock:1","iron_plate",10));s.tick(.1);eq(get("iron"),20);
        check(s.getSnapshotJson().contains("\"cpu\":1,\"id\":1,\"item\":"+id("iron_plate")+",\"qty\":6.0"),"use idle CPU and count incoming");
        reload();s.tick(.5);eq(get("iron"),20);
        ok(s.craft("cancel:1","",1));s.tick(.5);
        check(s.getSnapshotJson().contains("\"requests\":[]"),"cancel disables replenishment");
        ok(s.craft("cancel:0","",1));
        clear();ra=node("steam_compressor","r_plate_iron");rb=node("steam_compressor","r_plate_iron");
        ok(s.craft("link","",ra.id));ok(s.craft("link","",rb.id));
        ok(s.craft("restock:1","iron_plate",10));s.tick(.5);
        give("iron",30);give("steam",10000);s.tick(.5);
        check((ra.cyclesPerSec>0) != (rb.cyclesPerSec>0),"one worker");
        ok(s.craft("restock:2","iron_plate",10));s.tick(.1);
        check(ra.cyclesPerSec>0 && rb.cyclesPerSec>0,"two workers");
        for(int h=0;h<500;h++)s.tick(.1);
        eq(get("iron_plate"),10);eq(get("iron"),20);
        s.aeCache[id("iron_plate")]=4;give("iron_plate",7);for(int h=0;h<200;h++)s.tick(.1);
        eq(get("iron_plate"),10);eq(get("iron"),17);eq(s.aeCache[id("iron_plate")],4);
        ok(s.craft("restock:1","iron_plate",0));give("iron_plate",0);s.tick(1);eq(get("iron"),17);
        clear();ra=node("steam_compressor","r_plate_iron");rb=node("steam_compressor","r_plate_copper");
        ok(s.craft("link","",ra.id));ok(s.craft("link","",rb.id));
        give("iron",20);give("copper",20);give("steam",10000);
        ok(s.craft("restock:1","iron_plate",10));ok(s.craft("restock:1","copper_plate",10));
        s.tick(.1);eq(get("iron"),10);eq(get("copper"),10);
        check(s.getSnapshotJson().contains("CPU #1 补货中")&&s.getSnapshotJson().contains("CPU #2 补货中"),"independent CPUs");
        reload();s.tick(.5);eq(get("iron"),10);eq(get("copper"),10);
        ok(s.craft("restock:1","iron_plate",0));s.tick(.5);
        eq(get("iron")+get("iron_plate"),20);eq(get("copper"),10);
        // v1.8.0: 4-CPU concurrent crafting, shared reservation, pattern lock
        clear();var c1=node("steam_compressor","r_plate_iron");var c2=node("steam_compressor","r_plate_iron");
        give("iron",10);give("steam",10000);
        ok(s.craft("link","",c1.id));ok(s.craft("link","",c2.id));
        ok(s.craft("submit:0","iron_plate",4));eq(get("iron"),6);
        fail(s.craft("submit:1","iron_plate",7));
        ok(s.craft("submit:1","iron_plate",6));eq(get("iron"),0);
        s.tick(0.5);
        check(c1.cyclesPerSec>0 || c2.cyclesPerSec>0,"cpu active");
        ok(s.craft("cancel:0","",1));fail(s.craft("cancel:0","",1));eq(get("iron")+get("iron_plate"),4.0);
        check(get("iron_plate")>0,"partial output refunded on cancel");
        reload();ok(s.craft("cancel:1","",1));check(get("iron")+get("iron_plate")>=9.999,"cpu cancel refund");
        // Pattern lock restricts machine to selected recipe only
        ok(s.craft("pattern","1",c1.id));ok(s.craft("pattern","1",c2.id));
        fail(s.craft("plan:0","iron_screw",2));
        ok(s.craft("pattern","0",c1.id));
        ok(s.craft("plan:0","iron_screw",2));
        // v1.8.0: energy buffer smoothing
        clear();s.currentTier=2;give("antimatter",100000);give("naq_fuel_5",100000);
        node("gtnl_artificial_star","r_gen_star");
        s.tick(1);check(s.euBuffer>0 && s.euBufferCap>0,"euBuffer charged");
        s.nodes.clear();s.euStorage=1000;
        var ebfNode=node("ebf","r_plate_iron");ebfNode.voltageTier=3;give("iron",100);
        s.tick(0.1);check(s.euBuffer<1000,"euBuffer discharged");
        // v1.8.0: deterministic priority allocation (high beats low on scarce input)
        clear();var low=node("steam_furnace","r_smelt_basic");var high=node("steam_furnace","r_smelt_basic");
        ok(s.craft("priority","0",low.id));ok(s.craft("priority","2",high.id));
        give("steam",10000);give("iron_ore",0.1);give("copper_ore",0.1);give("tin_ore",0.1);
        s.tick(1);check(high.cyclesPerSec>low.cyclesPerSec,"priority high beats low");
        // v1.8.0: maintenance penalty/repair & hatch upgrade/refund
        clear();give("coal",1000);give("steel_plate",100);give("circ_lv",20);
        var mNode=node("coke_oven","r_coke_coal");
        s.tick(1);double fullRate=mNode.cyclesPerSec;
        check(fullRate>0,"coke_oven running");
        mNode.maintenance=500;s.tick(1);double wornRate=mNode.cyclesPerSec;
        check(wornRate<fullRate,"maintenance slows down "+wornRate+" vs "+fullRate);
        ok(s.craft("maintain","",mNode.id));eq(mNode.maintenance,1000);
        double plateBefore=get("steel_plate");
        ok(s.craft("hatch","",mNode.id));eq(mNode.hatchTier,1);
        check(get("steel_plate")<plateBefore,"hatch spent steel_plate");
        s.tick(1);check(mNode.cyclesPerSec>fullRate*1.1,"hatch boosted output");
        ok(s.removeNode(mNode.id));eq(get("steel_plate"),plateBefore); // refunded hatch steel_plate
        // v1.8.0: online vs offline alignment (120s)
        clear();give("coal",1000);give("water",100000);node("coal_boiler","r_boil_coal");node("coke_oven","r_coke_coal");
        String baseSave=s.exportSaveJson();
        for(int t=0;t<120;t++)s.tick(1.0);
        double onCoke=get("coke");
        check(s.importSaveJson(baseSave,false),"reload base");
        s.simulateOffline(120.0);
        double offCoke=get("coke");
        check(Math.abs(onCoke-offCoke)<=Math.max(0.5,onCoke*0.02),"offline parity "+onCoke+" vs "+offCoke);
        // v1.8.0: high-tier fusion/PCB/MiracleTop/part linkage chain check
        String[] v18Recipes={"p18_fusion_he_mk1","p18_fusion_sn_mk2","p18_fusion_stellar","p18_pcb_pe_batch","p18_pcb_ptfe_batch","p18_miracle_luv","p18_miracle_zpm","p18_acal_uv","p18_acal_uhv","p18_stellar_catalyst","p18_link_lv_kit","p18_link_mv_core","p18_link_hv_core"};
        for(String rid:v18Recipes){
            check(s.recipeMap.containsKey(rid),"missing "+rid);
        }
        // v1.8.0: v5 -> v6 save migration (legacy jobs without cpu field go to CPU #0)
        clear();c1=node("steam_compressor","r_plate_iron");give("iron",10);give("steam",10000);
        ok(s.craft("link","",c1.id));ok(s.craft("submit:0","iron_plate",2));
        String v5save=s.exportSaveJson().replace("\"v\":6","\"v\":5").replace("\"cpu\":0,","");
        check(s.importSaveJson(v5save,false),"v5 import");
        for(int t=0;t<100;t++)s.tick(0.1);
        check(s.totalAvail(id("iron_plate"))>=1.999,"migrated job completed");
        // End-to-end progression smoke: Plat -> Rare -> Naq -> Stargate
        String[][] chain={
            {"r_plat_aqua","r_plat_dissolve","r_plat_nh4cl","r_plat_precip","r_plat_ingot"},
            {"r_mona_digest","r_mona_cl","r_mona_sep","r_sm_magnet"},
            {"r_naq_leach","r_naq_activate","r_naq_fuel_2","p16_naq_refine_mk3"},
            {"r_giga_chad","r_sg_parts","r_sg_core","r_stargate_final"}
        };
        String[] chainTargets={"platinum","sm_magnet","naq_fuel_3","stargate"};
        for(int seg=0;seg<chain.length;seg++){
            clear();s.currentTier=15;s.coilTier=s.coils.length-1;Arrays.fill(s.stock,1e7);
            s.stock[id(chainTargets[seg])]=0;
            node("gtnl_artificial_star","r_gen_star");
            for(String rid:chain[seg]){
                var rec=s.recipes[s.recipeMap.get(rid)];
                String mid=null;
                for(var md:s.machines) for(int ai:md.allowedRecipes) if(ai==rec.idx && mid==null) mid=md.id;
                check(mid!=null,"machine for "+rid);
                var pn=node(mid,rid);pn.voltageTier=Math.max(s.machines[pn.machineIdx].minTier,rec.tier);
            }
            for(int t=0;t<40;t++)s.tick(1);
            check(get(chainTargets[seg])>0,"chain segment "+seg+" target "+chainTargets[seg]);
            if(seg==3) check(s.stargateBuilt,"stargateBuilt flag");
        }
        if(args.length>1) {
            clear();a=node("steam_compressor","r_plate_iron");give("iron",10);give("steam",10000);
            ok(s.craft("link","",a.id));
            String before=s.getSnapshotJson(),plan=s.craft("plan","iron_screw",10),submit=s.craft("submit","iron_screw",10);
            String queue=s.getSnapshotJson(),cancel=s.craft("cancel","",1);
            Files.writeString(Path.of(args[1]),"["+String.join(",",before,plan,submit,queue,cancel)+"]");
        }
        clear();a=node("steam_macerator","r_mill_iron");
        String auto="{\"enabled\":true,\"blocked\":[]}";
        String block="{\"enabled\":true,\"blocked\":[\"iron_ore\"]}";
        give("iron_ore",30);give("copper_ore",30);give("steam",10000);give("iron_plate",20);
        give("raw_iron_ore",15);give("washed_iron",15);
        ok(s.craft("ore",auto,a.id));
        s.tick(.1);int firstOre=a.oreActive;
        for(int i=1;i<5;i++){s.tick(.1);eq(a.oreActive,firstOre);}
        s.tick(.1);check(firstOre!=a.oreActive,"10 MC ticks per feed");
        for(int i=6;i<40;i++)s.tick(.1);
        check(get("crushed_iron")>0&&get("crushed_copper")>0,"automatic ore rotation");
        eq(get("iron_plate"),20);eq(get("raw_iron_ore"),15);eq(get("washed_iron"),15);
        double rawStart=get("iron_ore");
        ok(s.craft("ore","{\"stage\":\"raw\",\"enabled\":true,\"blocked\":[]}",a.id));
        reload();s.tick(.3);eq(get("iron_ore"),rawStart);eq(get("washed_iron"),15);
        check(get("raw_iron_ore")<15,"raw only after reload");
        ok(s.craft("ore",block,a.id));reload();
        double beforeIron=get("iron_ore"),beforeCu=get("copper_ore");
        for(int i=0;i<20;i++)s.tick(.1);
        eq(get("iron_ore"),beforeIron);check(get("copper_ore")<beforeCu,"blacklist persisted");
        fail(s.craft("link","",a.id));fail(s.setOrder(a.id,"crushed_iron",2,false));
        ok(s.setRecipe(a.id,"r_mill_iron"));s.tick(.2);
        check(get("iron_ore")<beforeIron,"manual override");
        clear();a=node("gtnl_steam_washer","r_wash_iron");
        give("steam",50000);give("crushed_iron",20);give("crushed_copper",20);
        ok(s.craft("ore",auto,a.id));s.tick(.1);eq(get("crushed_iron"),20);
        give("water",50000);give("washed_iron",s.getStorageCap(id("washed_iron")));
        s.tick(.1);eq(get("crushed_iron"),20);check(get("washed_copper")>0,"bypass full output");
        fail(s.craft("ore",block,a.id));
        for(String group:new String[]{"basic","red_sul"}){
            clear();give("steam",10000);
            var oreNode=node("ore_drill","r_mine_"+group);
            var rawNode=node("ore_drill","raw_r_mine_"+group);
            s.tick(.1);eq(oreNode.cyclesPerSec*2,rawNode.cyclesPerSec);
            check(oreNode.cyclesPerSec>0,"supply running");
        }
        for(var r:s.recipes)if(r.oreStage.equals("ore")||r.oreStage.equals("raw")){
            clear();give("steam",10000);give(r.oreFeed,1);
            String crushed="crushed_"+r.oreFeed.replace("raw_","").replace("_ore","");
            node("steam_macerator",r.id);
            for(int i=0;i<100;i++)s.tick(.1);
            eq(get(crushed),r.oreStage.equals("raw")?2:4);
        }
        clear();a=node("steam_macerator","r_mill_iron");a.stackCount=64;
        give("iron_ore",12);give("steam",5000);
        ok(s.craft("ore","{\"enabled\":true,\"stage\":\"ore\",\"keep\":11,\"blocked\":[]}",a.id));
        reload();s.tick(.5);s.tick(.5);eq(get("iron_ore"),11);eq(get("crushed_iron"),4);
        clear();var deep=node("ore_drill","r_mine_basic");
        deep.voltageTier=6;fail(s.program(deep.id,23,"{}"));
        deep.voltageTier=7;ok(s.program(deep.id,23,"{}"));eq(deep.recipeIdx,s.recipeMap.get("r_mine_nether_scrap_luv"));
        // Verify that cached materials pay once and that stacking and dismantling conserve base costs.
        for(String machineId:List.of("isamill","flotation_cell","vacuum_drying_furnace","algae_farm","bacterial_vat","fission_reactor","plasma_condenser","rare_earth_centrifugal","mega_bath_tank","se_mining_module","giant_vacuum_drying_furnace","vortex_matter_centrifuge","large_biolab","se_assembler_module","adv_rare_earth_centrifugal","adv_neutron_activator","molecule_deconstructor","hyper_naq_reactor","dt_mixer","super_space_elevator","dt_chem_plant")){
            clear();s.currentTier=15;
            var def=s.machines[s.machineMap.get(machineId)];
            int tier=def.minTier;
            for(int k=0;k<def.costItems.length;k++){
                s.stock[def.costItems[k]]=def.costQtys[k];
                s.aeCache[def.costItems[k]]=def.costQtys[k];
            }
            ok(s.craftMachine(machineId,tier,2));eq(s.getMachineStock(machineId,tier),2);
            for(int mat:def.costItems)eq(s.totalAvail(mat),0);
            ok(s.placeMachine(0,0,0,machineId,"",tier));
            int nid=s.nodes.get(0).id;
            ok(s.addStackCopy(nid,1));eq(s.getMachineStock(machineId,tier),0);
            reload();ok(s.removeNode(nid));eq(s.getMachineStock(machineId,tier),2);
            ok(s.salvageMachine(machineId,tier,2));
            for(int k=0;k<def.costItems.length;k++)eq(s.totalAvail(def.costItems[k]),2*def.costQtys[k]);
        }
        // Full storage, a partial recharge, a co-producing reactor and a second generator.
        clear();s.currentTier=5;
        var reactor=node("fission_reactor","r_fis_uranium");reactor.dualHatch=1;
        give("fuel_rod_uranium",50);reactor.localEu=1e12;s.euStorage=1e12;
        s.tick(.1);eq(s.euSupply,0);eq(s.euCapacity,262144);eq(get("fuel_rod_uranium"),50);
        eq(reactor.status,SimulationEngine.ST_IDLE);
        s.euStorage-=4096;s.tick(.1);eq(s.euSupply,2048);eq(reactor.euFlow,2048);
        eq(s.euStorage,s.euStorageCap);eq(get("depleted_uranium"),.06/64);
        s.tick(.1);eq(s.euSupply,0);
        fail(s.craft("mode","2",reactor.id));
        ok(s.craft("mode","1",reactor.id));
        String savedReactor=s.exportSaveJson();
        check(s.importSaveJson(savedReactor.replace("\"continuousRods\":true","\"old\":true").replace("\"mode\":0","\"mode\":1"),false),"legacy mode");
        check(!s.nodes.get(0).continuousRods,"legacy turbo must not burn rods");
        check(s.importSaveJson(savedReactor,false),"continuous save");
        reactor=s.nodes.get(0);check(reactor.continuousRods,"continuous mode restored");
        var follower=node("fission_reactor","r_fis_uranium");follower.dualHatch=1;follower.localEu=1e12;
        s.euStorage=1e12;reactor.localEu=1e12;
        double oldFuel=get("fuel_rod_uranium"),oldWaste=get("depleted_uranium");
        s.tick(.1);eq(oldFuel-get("fuel_rod_uranium"),.12);eq(get("depleted_uranium")-oldWaste,.12);
        eq(follower.euFlow,0);eq(s.euSupply,reactor.euFlow);eq(s.euCapacity,524288);
        s.euStorage-=589824;s.tick(.1);eq(follower.euFlow,32768);eq(s.euSupply,294912);
        eq(s.euSupply,reactor.euFlow+follower.euFlow);
        give("depleted_uranium",s.getStorageCap(id("depleted_uranium")));
        oldFuel=get("fuel_rod_uranium");s.tick(.5);eq(oldFuel,get("fuel_rod_uranium"));
        give("depleted_uranium",0);ok(s.craft("mode","0",reactor.id));s.tick(.1);eq(s.euSupply,0);
        ok(s.craft("mode","1",follower.id));give("fuel_rod_uranium",.02);s.tick(.1);
        eq(get("fuel_rod_uranium"),0);eq(get("depleted_uranium"),.02);
        clear();s.currentTier=5;Arrays.fill(s.stock,1000);
        ok(s.placeMachine(0,0,0,"fission_reactor","r_fis_uranium",5));
        s.tick(.1);eq(s.euCapacity,262144);
        clear();s.currentTier=10;
        var gen=node("large_combustion_engine","r_gen_lce_diesel");
        give("hatch_energy_ev",3);fail(s.craft("dualhatch","",gen.id));
        give("hatch_dynamo_ev",1);ok(s.craft("dualhatch","",gen.id));
        eq(get("hatch_dynamo_ev"),0);eq(get("hatch_energy_ev"),3);
        Arrays.fill(s.stock,1000);give("hatch_dynamo_ev",1);
        fail(s.addStackCopy(gen.id,1));eq(get("hatch_dynamo_ev"),1);eq(gen.stackCount,1);
        give("hatch_dynamo_ev",2);ok(s.addStackCopy(gen.id,1));eq(get("hatch_dynamo_ev"),0);
        clear();s.currentTier=10;Arrays.fill(s.stock,10000);
        ok(s.placeMachine(0,0,0,"hyper_naq_reactor","r_gen_hyper_naq3",10));
        s.tick(.01);eq(s.euCapacity,1073741824);eq(get("naq_fuel_3"),9976);

        clear();eq(s.zoneSize[0],24);
        String small=s.exportSaveJson().replace("\"gridBase\":24,","").replace("[24,24,24,24]","[18,12,14,20]");
        check(s.importSaveJson(small,false),"legacy workshop");
        check(Arrays.equals(s.zoneSize,new int[]{30,24,26,32}),"retain expansions");
        reload();eq(s.zoneSize[0],30);eq(s.zoneSize[1],24);
        give("steel",10000);ok(s.expandZone(1));eq(get("steel"),9976);
        for(int step=1;step<8;step++)ok(s.expandZone(1));
        double steelLeft=get("steel");fail(s.expandZone(1));eq(get("steel"),steelLeft);
        reload();eq(s.zoneSize[1],40);
        s.currentTier=5;Arrays.fill(s.stock,100);
        ok(s.placeMachine(1,39,39,"bender","r_plate_iron",3));
        fail(s.placeMachine(1,40,39,"bender","r_plate_iron",3));
        reload();eq(s.nodes.get(0).x,39);eq(s.nodes.get(0).y,39);
        // Regression: collaborating AE workers must NOT double-bill EU on the final round (including under brownout)
        clear();s.currentTier=5;s.aeCpuLvl=8;s.aeParLvl=11;s.aeCacheLvl=6;
        for(int wi=0;wi<32;wi++){
            var wn=node("bender","r_plate_copper");wn.voltageTier=5;wn.cpu=true;wn.localEu=0;
        }
        s.euStorage=1e9;give("copper",2);
        ok(s.craft("submit:0","copper_plate",1));
        s.tick(.1);double multiDem=s.euDemand;
        check(s.totalProduced[id("copper_plate")]==1,"coop final round delivered once");
        clear();s.currentTier=5;s.aeCpuLvl=8;s.aeParLvl=11;s.aeCacheLvl=6;
        var sole=node("bender","r_plate_copper");sole.voltageTier=5;sole.cpu=true;sole.localEu=0;
        s.euStorage=1e9;give("copper",2);
        ok(s.craft("submit:0","copper_plate",1));
        s.tick(.1);double singleDem=s.euDemand;
        check(Math.abs(multiDem-singleDem)<1e-6,"coop demand matches single: "+multiDem+" vs "+singleDem);
        // Brownout limited-power regression: 32 workers on 1 plate with 50% of 1 machine's EU still completes in 2 ticks
        clear();s.currentTier=5;s.aeCpuLvl=8;s.aeParLvl=11;s.aeCacheLvl=6;
        for(int wi=0;wi<32;wi++){
            var wn=node("bender","r_plate_copper");wn.voltageTier=5;wn.cpu=true;wn.localEu=0;
        }
        s.euStorage=singleDem;give("copper",2);
        ok(s.craft("submit:0","copper_plate",1));
        s.tick(.1);
        check(s.euScale>0.49 && s.euScale<0.51,"brownout scale ~0.5 got "+s.euScale);
        check(s.totalProduced[id("copper_plate")]>0.49 && s.totalProduced[id("copper_plate")]<0.51,"brownout partial progress "+s.totalProduced[id("copper_plate")]);
        s.euStorage=singleDem*2;s.tick(.1);
        check(Math.abs(s.totalProduced[id("copper_plate")]-1.0)<1e-6,"brownout finishes next tick "+s.totalProduced[id("copper_plate")]);

        int checked=0;
        for(var m:s.machines) for(int idx:m.allowedRecipes){
            var r=s.recipes[idx];
            clear();s.currentTier=15;s.coilTier=s.coils.length-1;
            Arrays.fill(s.stock,1000000);
            int tier=m.minTier<2 && r.steam>0 ? m.minTier : Math.max(m.minTier,r.tier);
            ok(s.placeMachine(0,0,0,m.id,r.id,tier));
            var subject=s.nodes.get(0);
            if(r.eu<0)node("oil_rig","r_pump_oil");
            else if(r.eu>0)node("gtnl_artificial_star","r_gen_star");
            s.tick(.1);
            if(r.id.startsWith("r_store_"))check(s.euStorCount==1 && s.euStorageCap>0,"passive grid storage");
            else check(subject.cyclesPerSec>0,m.id+" "+r.id+" status "+subject.status);
            for(double v:s.stock)check(Double.isFinite(v)&&v>=0,"invalid inventory");
            for(int out:r.outItems)check(s.totalProduced[out]>0,r.id+" missing output");
            checked++;
        }
        System.out.println("FactoryTest OK, machine/recipe pairs: "+checked);
    }
}
