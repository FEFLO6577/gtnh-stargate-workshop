import com.gtnh.stargate.SimulationEngine;
import com.gtnh.stargate.SimulationEngine.PlacedNode;
import java.nio.file.*;
import java.util.*;

public class FactoryStress {
 static SimulationEngine s;
 static int id(String k){return s.itemMap.get(k);}
 static double stock(String k){return s.stock[id(k)];}
 static void check(boolean v,String what){if(!v)throw new AssertionError(what);}
 static void ok(String r){check(r.contains("\"ok\":true"),r);}
 static PlacedNode add(int z,int x,int y,String m,String r,int v,int count){
  PlacedNode n=new PlacedNode();n.zone=z;n.x=x;n.y=y;n.id=s.nextNodeId++;
  n.machineIdx=s.machineMap.get(m);n.recipeIdx=s.recipeMap.get(r);
  n.voltageTier=v;n.stackCount=count;n.enabled=true;s.nodes.add(n);return n;
 }
 static void report(String k,double[] a){
  Arrays.sort(a);System.out.printf(Locale.ROOT,"%s ms median %.2f p95 %.2f max %.2f%n",k,a[a.length/2],a[(int)(a.length*.95)],a[a.length-1]);
 }
 static double ms(long start){return (System.nanoTime()-start)*1e-6;}
 static void test(String cat,boolean dense,int ticks)throws Exception{
  s=new SimulationEngine(cat);s.resetNewGame();s.nodes.clear();s.nextNodeId=1;
  Arrays.fill(s.zoneSize,40);Arrays.fill(s.stock,0);s.currentTier=15;s.aeCpuLvl=8;s.aeParLvl=11;s.aeCacheLvl=6;s.tutorialDone=true;
  for(String k:List.of("iron","diesel","fuel_rod_uranium"))s.stock[id(k)]=2e9;
  s.stock[id("copper")]=64000000;
  int workers=0,area=0;
  for(int z=0;z<4;z++){
   if(!dense)for(int y=0;y<12;y+=3)for(int x=0;x<12;x+=3)add(z,x,y,"fission_reactor","r_fis_uranium",10,8);
   int d=dense?1:2;
   for(int y=0;y<40;y+=d)for(int x=0;x<40;x+=d){
    if(!dense&&x<12&&y<12)continue;
    if(dense&&x<12){add(z,x,y,"diesel_gen","r_gen_diesel",7,1);continue;}
    boolean ae=workers++<128;
    var n=add(z,x,y,dense?"bender":"industrial_bender",ae?"r_plate_copper":"r_plate_iron",dense?5:10,1);
    n.cpu=ae;
   }
  }
  for(var n:s.nodes){var m=s.machines[n.machineIdx];area+=m.w*m.h;}
  check(area==6400,"area");
  String name=dense?"dense":"multi";
  System.out.println(name+" nodes="+s.nodes.size()+" area="+area+" CPUs="+s.getUnlockedCpus());
  for(int i=0;i<40;i++)s.tick(.1);
  double[] submit=new double[64];
  for(int i=0;i<64;i++){long t=System.nanoTime();ok(s.craft("submit:"+i,"copper_plate",1000000));submit[i]=ms(t);}
  report("submit",submit);
  check(stock("copper")==0,"reservation");
  check(s.craft("submit:0","copper_plate",1).contains("\"ok\":false"),"oversell");
  String save=s.exportSaveJson();Files.writeString(Path.of("build/stress-"+name+".json"),save);
  int count=s.nodes.size();
  long t=System.nanoTime();check(s.importSaveJson(save,false),"import");report("reload",new double[]{ms(t)});
  check(s.nodes.size()==count,"node loss");s.paused=false;
  double[] tick=new double[ticks],snap=new double[30],write=new double[10];
  double min=1,maxError=0;int slow=0;int size=0;
  for(int i=0;i<ticks;i++){
   double before=s.euBuffer;
   t=System.nanoTime();s.tick(.1);tick[i]=ms(t);if(tick[i]>100)slow++;
   min=Math.min(min,s.euScale);
   double actual=0;for(var n:s.nodes)actual+=n.euFlow;
   if(i>0)maxError=Math.max(maxError,Math.abs(actual*2-(s.euBuffer-before)));
   if(i<snap.length){t=System.nanoTime();size=s.getSnapshotJson().length();snap[i]=ms(t);}
   if(i<write.length){t=System.nanoTime();s.exportSaveJson();write[i]=ms(t);}
  }
  report("tick",tick);report("snapshot",snap);report("serialize",write);
  System.out.printf("snapshot=%d slow=%d scale=%.5f gen=%.1f demand=%.1f deltaError=%.4f copperOutsideCache=%.1f ironOut=%.1f%n",size,slow,min,s.euSupply,s.euDemand,maxError,stock("copper_plate"),stock("iron_plate"));
  check(maxError<1 && min>.999,"grid balance");
  for(int i=0;i<64;i++)s.craft("cancel:"+i,"",1);
  System.out.println("AE after cancel="+(stock("copper")+stock("copper_plate")+s.aeCache[id("copper_plate")]));
  check(Math.abs(stock("copper")+stock("copper_plate")+s.aeCache[id("copper_plate")]-64000000)<.01,"AE imbalance");
  for(var n:s.nodes){n.enabled=false;n.localEu=0;}
  s.euStorage=0;
  s.stock[id("copper")]=2;for(var n:s.nodes)if(n.cpu)n.enabled=true;
  ok(s.craft("submit:0","copper_plate",1));
  double total=s.totalProduced[id("copper_plate")];
  s.tick(.1);check(s.euScale==0 && s.totalProduced[id("copper_plate")]==total,"blackout");
  for(var n:s.nodes)n.enabled=n.cpu||s.machines[n.machineIdx].generator;
  for(var n:s.nodes)n.localEu=n.localEuCap;
  s.euStorage=s.euStorageCap;
  s.tick(.1);double many=s.euDemand, manyGen=s.euSupply;
  check(s.totalProduced[id("copper_plate")]==total+1,"restart");
  boolean first=true;
  for(var n:s.nodes)if(n.cpu){n.enabled=first;first=false;}
  ok(s.craft("submit:0","copper_plate",1));s.tick(.1);
  System.out.printf("metered generation EU/t: many %.8f one %.8f%n",manyGen,s.euSupply);
  check(s.totalProduced[id("copper_plate")]==total+2,"single");
  System.out.printf("one item EU/t: 128 workers %.7f vs 1 worker %.7f ratio %.3f%n",many,s.euDemand,many/s.euDemand);
  int generators=0;
  for(var n:s.nodes){
   n.localEu=0;
   n.enabled=!s.machines[n.machineIdx].generator||generators++==0;
  }
  s.euStorage=0;s.tick(.1);
  System.out.printf("brownout ratio=%.6f supply=%.1f demand=%.1f%n",s.euScale,s.euSupply,s.euDemand);
  check(s.euScale>0&&s.euScale<1&&Math.abs(s.euDemand*s.euScale-s.euSupply)<.01,"brownout");
  for(var n:s.nodes)n.enabled=true;
  s.tick(.1);check(s.euScale==1,"recovery");
  s.euStorage=s.euStorageCap;
  for(var n:s.nodes){n.localEu=n.localEuCap;n.enabled=s.machines[n.machineIdx].generator;}
  double fuel=stock(dense?"diesel":"fuel_rod_uranium");
  s.tick(.1);check(s.euSupply==0&&stock(dense?"diesel":"fuel_rod_uranium")==fuel,"idle fuel");
  for(var n:s.nodes){n.enabled=true;n.cpu=!s.machines[n.machineIdx].generator;}
  s.stock[id("copper")]=1024000;s.stock[id("copper_plate")]=0;s.aeCache[id("copper_plate")]=0;
  double[] queue=new double[1024];
  for(int i=0;i<1024;i++){t=System.nanoTime();ok(s.craft("submit:"+(i%64),"copper_plate",1000));queue[i]=ms(t);}
  report("1024 submits",queue);
  check(stock("copper")==0,"queue reserved");
  s.stock[id("copper")]=1;
  check(s.craft("submit:0","copper_plate",1).contains("\"ok\":false")&&stock("copper")==1,"queue cap");
  String full=s.exportSaveJson();check(s.importSaveJson(full,false),"full queue reload");
  double[] busy=new double[16];
  for(int i=0;i<busy.length;i++){t=System.nanoTime();s.tick(.1);busy[i]=ms(t);}
  report("all linked ticks",busy);
  System.out.println("full queue delivered="+(stock("copper_plate")+s.aeCache[id("copper_plate")]));
  check(Math.abs(stock("copper_plate")+s.aeCache[id("copper_plate")]-1024000)<.01,"queue completion");

  if(dense){
   int links=0;
   for(var n:s.nodes)if(n.cpu){
    n.cpu=links++<128;n.enabled=n.cpu;
    if(n.cpu){
     n.machineIdx=s.machineMap.get("lathe");
     n.recipeIdx=s.recipeMap.get(new String[]{"r_rod_iron","r_bolt_iron","r_screw_iron"}[links%3]);
    }
   }
   s.stock[id("iron")]=64000;
   for(int i=0;i<64;i++)ok(s.craft("submit:"+i,"iron_screw",8000));
   check(stock("iron")==0,"chain reservation");
   s.tick(.1);check(s.importSaveJson(s.exportSaveJson(),false),"chain reload");
   for(int i=0;i<100;i++)s.tick(.1);
   double delivered=stock("iron_screw")+s.aeCache[id("iron_screw")];
   System.out.println("3-stage screws="+delivered);
   check(Math.abs(delivered-512000)<.01,"chain quantity");
  }

 }
 public static void main(String[] args)throws Exception{
  String cat=Files.readString(Path.of("app/src/main/assets/catalog.json"));
  for(boolean dense:new boolean[]{false,true})test(cat,dense,Integer.parseInt(args[0]));
 }
}
