import cpw.mods.fml.common.Mod;
import cpw.mods.fml.common.event.FMLServerStartedEvent;
import com.google.gson.Gson;
import java.lang.reflect.*;
import java.util.*;
import java.io.*;

@Mod(modid="stargateregistryexport",name="Local registry snapshot",version="1",dependencies="after:*",acceptableRemoteVersions="*")
public class RegistryExport {
    static final Gson gson=new Gson();
    static final Map<String,Method> methods=new HashMap<>();
    static Object field(Object o,String name)throws Exception {
        return (o instanceof Class?(Class<?>)o:o.getClass()).getField(name).get(o);
    }
    static Object call(Object o,String names)throws Exception {
        String key=o.getClass().getName()+names;
        Method m=methods.get(key);
        if(m==null) for(String name:names.split("/"))try{
            m=o.getClass().getMethod(name);m.setAccessible(true);methods.put(key,m);break;
        }catch(NoSuchMethodException ignored){}
        if(m==null)throw new NoSuchMethodException(key);
        return m.invoke(o);
    }
    static String mapName(Object map)throws Exception{return map==null?"":field(map,"unlocalizedName").toString();}
    static Method find;
    static Map<Object,String> ids=new IdentityHashMap<>();
    static List<Object> stacks(Object r,String name,boolean fluid)throws Exception{
        List<Object> result=new ArrayList<>();
        Object[] stacks=(Object[])field(r,name);
        if(stacks==null)return result;
        for(Object s:stacks){
            if(s==null)continue;
            if(fluid){
                Object f=call(s,"getFluid");
                result.add(Arrays.asList(call(f,"getName"),field(s,"amount"),field(s,"tag")!=null));
            }else{
                Object item=call(s,"func_77973_b/getItem");
                if(item==null)continue;
                String id=ids.get(item);
                if(id==null){try{id=String.valueOf(find.invoke(null,item));}catch(Exception ex){id="unregistered:"+item.getClass().getName();}ids.put(item,id);}
                String label;
                try{label=String.valueOf(call(s,"func_82833_r/getDisplayName"));}catch(Throwable t){label=id;}
                result.add(Arrays.asList(id,call(s,"func_77960_j/getItemDamage"),field(s,"field_77994_a"),label,call(s,"func_77942_o/hasTagCompound")));
            }
        }
        return result;
    }
    static void export()throws Exception{
        find=Class.forName("cpw.mods.fml.common.registry.GameRegistry").getMethod("findUniqueIdentifierFor",Class.forName("net.minecraft.item.Item"));
        Class<?> multi=Class.forName("gregtech.api.metatileentity.implementations.MTEMultiBlockBase");
        Object[] machines=(Object[])field(Class.forName("gregtech.api.GregTechAPI"),"METATILEENTITIES");
        try(PrintWriter out=new PrintWriter("machines.ndjson","UTF-8")){
            for(int i=0;i<machines.length;i++){
                Object m=machines[i];if(m==null)continue;
                Set<String> names=new TreeSet<>();
                try{names.add(mapName(call(m,"getRecipeMap")));}catch(Throwable ignored){}
                try{for(Object map:(Collection<?>)call(m,"getAvailableRecipeMaps"))names.add(mapName(map));}catch(Throwable ignored){}
                names.remove("");
                String label="";
                try{label=Class.forName("gregtech.api.interfaces.metatileentity.IMetaTileEntity").getMethod("getLocalName").invoke(m).toString();}catch(Throwable ignored){}
                out.println(gson.toJson(Arrays.asList(i,Class.forName("gregtech.api.interfaces.metatileentity.IMetaTileEntity").getMethod("getMetaName").invoke(m),label,m.getClass().getName(),multi.isInstance(m),names)));
            }
        }
        int count=0,bad=0;
        Map<?,?> maps=(Map<?,?>)field(Class.forName("gregtech.api.recipe.RecipeMap"),"ALL_RECIPE_MAPS");
        try(PrintWriter out=new PrintWriter("recipes.ndjson","UTF-8")){
            for(Object map:new LinkedHashSet<>(maps.values())){
                String key=mapName(map);
                for(Object r:(Collection<?>)call(map,"getAllRecipes"))try{
                    out.println(gson.toJson(Arrays.asList(key,field(r,"mEUt"),field(r,"mDuration"),field(r,"mSpecialValue"),field(r,"mEnabled"),field(r,"mFakeRecipe"),
                        stacks(r,"mInputs",false),stacks(r,"mOutputs",false),stacks(r,"mFluidInputs",true),stacks(r,"mFluidOutputs",true),
                        field(r,"mInputChances"),field(r,"mOutputChances"),field(r,"mFluidInputChances"),field(r,"mFluidOutputChances"),field(r,"mSpecialItems")!=null)));
                    count++;
                }catch(Throwable t){if(bad++<4)t.printStackTrace();}
            }
        }
        System.out.println("EXPORT_DONE maps="+maps.size()+" recipes="+count+" errors="+bad);
    }
    @Mod.EventHandler public void start(FMLServerStartedEvent event){
        // Never run export or request shutdown without an explicit isolated-run flag.
        if (!Boolean.getBoolean("stargate.isolatedExport")) return;
        try{export();}catch(Throwable t){t.printStackTrace();}
        finally{
            try{Object h=Class.forName("cpw.mods.fml.common.FMLCommonHandler").getMethod("instance").invoke(null);
                call(call(h,"getMinecraftServerInstance"),"func_71263_m/initiateShutdown");
            }catch(Throwable t){t.printStackTrace();}
        }
    }
}
