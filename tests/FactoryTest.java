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
        give("steam",10);s.tick(1);eq(a.steamFlow,-5);eq(b.steamFlow,-5);eq(turbine.euFlow,0);eq(get("steam"),0);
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
        eq(get("sour_naphtha"),40.0/Math.sqrt(6));eq(get("sour_light_fuel"),0);eq(turbine.euFlow,24);eq(get("steam"),952);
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
        eq(a.recipeIdx,s.recipeMap.get("r_boil_solar"));ok(s.removeNode(a.id));eq(get("steel"),1000);eq(get("bronze"),1012);
        clear();Arrays.fill(s.stock,100);ok(s.placeMachine(0,0,0,"bender","r_plate_iron",3));
        a=s.nodes.get(0);ok(s.addStackCopy(a.id));eq(get("circ_mv"),96);reload();ok(s.removeNode(a.id));eq(get("circ_mv"),100);
        clear();a=node("macerator","r_smelt_basic");node("gtnl_steam_circuit","r_circ_lv").voltageTier=4;
        String old=s.exportSaveJson().replace("\"v\":4","\"v\":2").replace(",\"legacy\":0","");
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
        check(get("iron_screw")>=9.999,"recursive order");eq(get("iron_plate"),2);
        clear();a=node("bender","r_plate_iron");a.voltageTier=2;s.currentTier=3;
        fail(s.craft("upgrade","",a.id));give("circ_mv",2);ok(s.craft("upgrade","",a.id));
        eq(a.voltageTier,3);eq(get("circ_mv"),0);
        clear();a=node("coke_oven","r_coke_coal");give("coal",100);
        fail(s.craft("parallel","-1",a.id));ok(s.craft("parallel","1",a.id));
        reload();eq(s.nodes.get(0).parallelLimit,1);
        if(args.length>1) {
            clear();a=node("steam_compressor","r_plate_iron");give("iron",10);give("steam",10000);
            ok(s.craft("link","",a.id));
            String before=s.getSnapshotJson(),plan=s.craft("plan","iron_screw",10),submit=s.craft("submit","iron_screw",10);
            String queue=s.getSnapshotJson(),cancel=s.craft("cancel","",1);
            Files.writeString(Path.of(args[1]),"["+String.join(",",before,plan,submit,queue,cancel)+"]");
        }
        int checked=0;
        for(var m:s.machines) for(int idx:m.allowedRecipes){
            var r=s.recipes[idx];
            clear();s.currentTier=15;s.coilTier=4;
            Arrays.fill(s.stock,1000000);
            int tier=m.minTier<2 && r.steam>0 ? m.minTier : Math.max(m.minTier,r.tier);
            ok(s.placeMachine(0,0,0,m.id,r.id,tier));
            var subject=s.nodes.get(0);
            if(r.eu<0)node("oil_rig","r_pump_oil");
            else if(r.eu>0)node("gtnl_artificial_star","r_gen_star");
            s.tick(.1);
            check(subject.cyclesPerSec>0,m.id+" "+r.id+" status "+subject.status);
            for(double v:s.stock)check(Double.isFinite(v)&&v>=0,"invalid inventory");
            for(int out:r.outItems)check(s.totalProduced[out]>0,r.id+" missing output");
            checked++;
        }
        System.out.println("FactoryTest OK, machine/recipe pairs: "+checked);
    }
}
