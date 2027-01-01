import com.gtnh.stargate.SimulationEngine;
import java.nio.file.*;
import java.util.*;

/** JVM-only regression harness: works with the recovered Java or a DEX-to-JAR reference. */
public final class EngineParity {
    static void report(SimulationEngine s) {
        System.out.println("GRID "+s.currentTier+" "+s.stargateBuilt+" "+s.playSeconds+" "+s.euSupply+" "+s.euDemand+" "+s.euScale+" "+s.steamSupply+" "+s.steamDemand+" "+s.steamScale);
        for(double[] a:new double[][]{s.stock,s.prodRate,s.consRate,s.netRate,s.totalProduced})System.out.println(Arrays.toString(a));
        for(var n:s.nodes)System.out.println("NODE "+n.id+" "+n.status+" "+n.cyclesPerSec+" "+n.euFlow+" "+n.steamFlow+" "+n.progress+" "+n.bottleneckItem);
    }
    public static void main(String[] args) throws Throwable {
        String catalog=Files.readString(Path.of(args[0]));
        SimulationEngine s = new SimulationEngine(catalog);
        System.out.println("INIT "+s.numItems+" "+s.nodes.size()+" "+s.machines.length+" "+s.recipes.length);
        for(int t=0;t<30;t++)s.tick(.1);
        report(s);
        Random rnd=new Random(20270101L);
        for(int test=0;test<180;test++) {
            s.resetNewGame();
            s.nodes.clear();s.currentTier=rnd.nextInt(16);s.coilTier=rnd.nextInt(s.coils.length);
            for(int j=0;j<s.numItems;j++){double cap=s.getStorageCap(j);int kind=rnd.nextInt(4);s.stock[j]=kind==0?0:kind==1?rnd.nextDouble()*5:kind==2?rnd.nextDouble()*cap:cap;s.voidOverflow[j]=rnd.nextBoolean();}
            s.beeTier=rnd.nextInt(6);s.cropGene=1+rnd.nextInt(31);s.godforgeLvl=rnd.nextInt(6);
            s.eohComp=1+rnd.nextInt(9);s.eohDil=1+rnd.nextInt(9);s.eohStab=1+rnd.nextInt(9);s.astralArray=rnd.nextInt(9);
            for(int k=0;k<s.waterTuned.length;k++)s.waterTuned[k]=rnd.nextBoolean();
            for(int j=0;j<25;j++) {
                var m=s.machines[rnd.nextInt(s.machines.length)];
                var n=new SimulationEngine.PlacedNode();
                n.id=j+1;n.machineIdx=m.idx;n.recipeIdx=m.allowedRecipes.length>0?m.allowedRecipes[rnd.nextInt(m.allowedRecipes.length)]:-1;
                n.voltageTier=m.minTier+rnd.nextInt(Math.max(1,m.maxTier-m.minTier+1));n.parallelCores=rnd.nextInt(4);n.stackCount=1+rnd.nextInt(3);
                n.enabled=rnd.nextInt(8)!=0;n.zone=rnd.nextInt(4);n.x=rnd.nextInt(10);n.y=rnd.nextInt(10);
                n.wallshareSpeed=rnd.nextBoolean()?1.0:1.15;n.wallshareEnergy=n.wallshareSpeed==1.0?1.0:.9;
                s.nodes.add(n);
            }
            double dt=test%3==0?.1:test%3==1?1:10;
            for(int j=0;j<4;j++)s.tick(dt);
            System.out.println("CASE "+test);report(s);
        }
        s.resetNewGame(); Arrays.fill(s.stock,1e12);
        for(String key:new String[]{"coil","water","bee","crop","godforge","eoh_comp","eoh_dil","eoh_stab","astral","storage","unknown"}) {
            for(int j=0;j<12;j++)System.out.println("UPGRADE "+key+" "+j+" "+s.upgradeSpecial(key,j%8));
        }
        System.out.println("SAVE "+s.exportSaveJson());
        SimulationEngine reloaded=new SimulationEngine(catalog);
        if (!reloaded.importSaveJson(s.exportSaveJson(),false)) throw new AssertionError("import rejected");
        System.out.println("RELOAD "+reloaded.currentTier+" "+reloaded.nodes.size()+" "+reloaded.coilTier+" "+reloaded.beeTier+" "+reloaded.cropGene+" "+reloaded.storageBonusMult);
    }
}
