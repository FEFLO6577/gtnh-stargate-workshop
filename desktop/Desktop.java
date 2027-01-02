package com.gtnh.stargate;

import com.sun.net.httpserver.*;
import java.net.*;
import java.nio.file.*;
import java.util.*;
import java.util.concurrent.*;
import java.io.*;
import java.awt.Toolkit;
import java.awt.datatransfer.StringSelection;
import javax.swing.JOptionPane;
import static java.nio.charset.StandardCharsets.UTF_8;

public final class Desktop {
    static final String test=System.getenv("GTNH_PC_TEST_DIR");
    static final boolean web=Boolean.getBoolean("stargate.web");
    static final String qt=System.getenv("GTNH_QT_SESSION");
    static final Path dir=qt!=null?Path.of(System.getProperty("jpackage.app-path")).getParent().getParent().resolve("saves"):web?Path.of(System.getProperty("jpackage.app-path")).getParent().resolve("saves"):test==null?Path.of(System.getenv("LOCALAPPDATA"),"GTNH-Stargate"):Path.of(test);
    static final Path file=dir.resolve("save.json");
    static final String base="/"+UUID.randomUUID()+"/";
    static SimulationEngine engine;
    static String host;
    static volatile long closing;
    static volatile boolean ready;
    static final CountDownLatch exit=new CountDownLatch(1);

    static void save() throws IOException {
        synchronized(engine.lock){
            Path temp=dir.resolve("save.tmp");
            Files.writeString(temp,engine.exportSaveJson());
            Files.move(temp,file,StandardCopyOption.REPLACE_EXISTING,StandardCopyOption.ATOMIC_MOVE);
        }
    }
    static boolean unsaved;
    // A failed write does not undo an already executed game action.
    static boolean trySave(){
        try{save();unsaved=false;}
        catch(IOException ex){
            if(!unsaved)ex.printStackTrace();
            unsaved=true;
        }
        return !unsaved;
    }
    static void backup() throws IOException {
        if(Files.exists(file)) Files.copy(file,dir.resolve("previous.json"),StandardCopyOption.REPLACE_EXISTING);
    }
    record Args(List<?> data){
        String s(int i){return data.get(i).toString();}
        int n(int i){return ((Number)data.get(i)).intValue();}
    }
    static String dispatch(String name,Args a) throws IOException {
        var e=engine;
        return switch(name){
            case "getSnapshot" -> {ready=true; closing=0; yield e.getSnapshotJson();}
            case "saveNow" -> trySave()?"ok":"failed";
            case "close" -> {closing=System.currentTimeMillis();yield "";}
            case "clearOffline" -> {e.clearOfflineNotice();yield "";}
            case "place" -> e.placeMachine(a.n(0),a.n(1),a.n(2),a.s(3),a.s(4),a.n(5));
            case "move" -> e.moveNode(a.n(0),a.n(1),a.n(2));
            case "remove" -> e.removeNode(a.n(0));
            case "setRecipe" -> e.setRecipe(a.n(0),a.s(1));
            case "toggleNode" -> e.toggleNode(a.n(0));
            case "program" -> e.program(a.n(0),a.n(1),a.s(2));
            case "craft" -> e.craft(a.s(0),a.s(1),a.n(2));
            case "setOrder" -> e.setOrder(a.n(0),a.s(1),((Number)a.data.get(2)).doubleValue(),(Boolean)a.data.get(3));
            case "addCore" -> e.addParallelCore(a.n(0));
            case "addStack" -> e.addStackCopy(a.n(0), 1);
            case "addStackN" -> e.addStackCopy(a.n(0), a.n(1));
            case "craftMachine" -> e.craftMachine(a.s(0), a.n(1), a.n(2));
            case "salvageMachine" -> e.salvageMachine(a.s(0), a.n(1), a.n(2));
            case "unstackNode" -> e.unstackNode(a.n(0), a.n(1));
            case "replaceNode" -> e.replaceMachine(a.n(0),a.s(1));
            case "toggleVoid" -> e.toggleVoid(a.s(0));
            case "expandZone" -> e.expandZone(a.n(0));
            case "upgradeSpecial" -> e.upgradeSpecial(a.s(0),a.n(1));
            case "claimQuest" -> e.claimQuest(a.n(0));
            case "claimChapter" -> e.claimChapterQuests(a.s(0));
            case "setTutorialDone" -> {e.tutorialDone=(Boolean)a.data.get(0);yield "";}
            case "togglePause" -> {e.paused=!e.paused;yield "";}
            case "exportBase64" -> Base64.getEncoder().encodeToString(e.exportSaveJson().getBytes(UTF_8));
            case "importBase64" -> {
                try{
                    String json=new String(Base64.getDecoder().decode(a.s(0).trim()),UTF_8);
                    var candidate=new SimulationEngine(catalog);
                    if(!candidate.importSaveJson(json,false))yield "false";
                    backup();engine=candidate;yield "true";
                }catch(IllegalArgumentException bad){yield "false";}
            }
            case "hardReset" -> {backup();e.resetNewGame();yield "";}
            case "copyText" -> {Toolkit.getDefaultToolkit().getSystemClipboard().setContents(new StringSelection(a.s(0)),null);yield "";}
            default -> throw new IllegalArgumentException();
        };
    }
    static String catalog;
    static byte[] asset(String name) throws IOException{
        try(InputStream in=Desktop.class.getResourceAsStream("/assets/"+name)){
            if(in==null)throw new FileNotFoundException(name);
            return in.readAllBytes();
        }
    }
    static void send(HttpExchange x,int code,String mime,byte[] bytes)throws IOException{
        var h=x.getResponseHeaders();
        h.set("Content-Type",mime);h.set("Referrer-Policy","no-referrer");
        h.set("X-Frame-Options","DENY");h.set("Cache-Control","no-store");
        x.sendResponseHeaders(code,bytes.length);
        x.getResponseBody().write(bytes);
    }
    static void handle(HttpExchange x)throws IOException{
        try(x){
            String p=x.getRequestURI().getPath();
            if(!host.equals(x.getRequestHeaders().getFirst("Host"))||!p.startsWith(base)){x.sendResponseHeaders(404,-1);return;}
            String name=p.substring(base.length());
            try{
                if(x.getRequestMethod().equals("POST")&&name.startsWith("api/")&&
                   ("http://"+host).equals(x.getRequestHeaders().getFirst("Origin"))){
                    String cmd=name.substring(4);
                    var args=new Args((List<?>)MiniJson.parse(new String(x.getRequestBody().readNBytes(8388608),UTF_8)));
                    String result;
                    synchronized(Desktop.class){
                        result=dispatch(cmd,args);
                        if(!Set.of("getSnapshot","exportBase64","copyText","saveNow").contains(cmd)
                            && !(cmd.equals("craft")&&(args.s(0).startsWith("plan")||args.s(0).startsWith("maxCraft")||args.s(0).startsWith("jobTree")||args.s(0).equals("nodeAdv"))))trySave();
                        if(unsaved)x.getResponseHeaders().set("X-Save-Failed","1");
                    }
                    send(x,200,"text/plain;charset=utf-8",result.getBytes(UTF_8));
                }else if(x.getRequestMethod().equals("GET")&&name.matches("(registry/)?[\\w.-]+\\.(html|css|js|png|json)")){
                    String mime=switch(name.substring(name.lastIndexOf('.')+1)){
                        case "html" -> "text/html";case "css" -> "text/css";case "js" -> "text/javascript";
                        case "png" -> "image/png";default -> "application/json";};
                    send(x,200,mime,asset(name));
                }else x.sendResponseHeaders(404,-1);
            }catch(Exception err){err.printStackTrace();if(x.getResponseCode()<0)x.sendResponseHeaders(500,-1);}
        }
    }
    static void run()throws Exception{
        catalog=new String(asset("catalog.json"),UTF_8);
        engine=new SimulationEngine(catalog);
        if(Files.exists(file)){
            if(!engine.importSaveJson(Files.readString(file),true))throw new IOException("存档读取失败，原文件已保留："+file);
            backup();
        }
        HttpServer server;
        try {server=HttpServer.create(new InetSocketAddress("127.0.0.1",test==null?48671:0),0);}
        catch(BindException busy){server=HttpServer.create(new InetSocketAddress("127.0.0.1",0),0);}
        host="127.0.0.1:"+server.getAddress().getPort();
        String url="http://"+host+base+"index.html";
        server.createContext("/",Desktop::handle);
        server.start();
        var timer=Executors.newSingleThreadScheduledExecutor();
        try{
            if(qt!=null){
                ProcessHandle.of(Long.parseLong(System.getenv("GTNH_QT_PID"))).orElseThrow().onExit().thenRun(()->exit.countDown());
                Files.writeString(Path.of(qt,"url.txt"),url);
            }
            else if(test!=null)Files.writeString(Path.of(test,"url.txt"),url);
            else if(web)java.awt.Desktop.getDesktop().browse(URI.create(url));
            else{
                Path browser=null;
                for(String path:List.of("Microsoft/Edge/Application/msedge.exe","Google/Chrome/Application/chrome.exe"))
                    for(String root:List.of("ProgramFiles(x86)","ProgramFiles","LOCALAPPDATA")){
                        Path b=Path.of(System.getenv(root),path);
                        if(browser==null&&Files.isRegularFile(b))browser=b;
                    }
                if(browser==null)throw new IOException("需要 Microsoft Edge 或 Google Chrome。");
                var process=new ProcessBuilder(browser.toString(),"--app="+url,"--user-data-dir="+dir.resolve("browser"),
                    "--no-first-run","--no-default-browser-check","--disable-background-mode","--window-size=1360,840")
                    .redirectOutput(ProcessBuilder.Redirect.DISCARD).redirectError(ProcessBuilder.Redirect.DISCARD).start();
                process.onExit().thenRun(()->{if(ready)exit.countDown();});
            }
            timer.scheduleAtFixedRate(new Runnable(){
                int ticks;
                public void run(){
                    try{
                        synchronized(Desktop.class){
                            if(ready){engine.tick(.1);if(++ticks%100==0)trySave();}
                            if(closing!=0&&System.currentTimeMillis()-closing>2500)exit.countDown();
                        }
                    }catch(Exception ex){ex.printStackTrace();exit.countDown();}
                }
            },100,100,TimeUnit.MILLISECONDS);
            timer.schedule(()->{if(!ready)exit.countDown();},90,TimeUnit.SECONDS);
            exit.await();
            if(!ready)throw new IOException("未能启动游戏窗口，请检查 Edge 或 Chrome。");
        }finally{
            timer.shutdownNow();server.stop(0);
            synchronized(Desktop.class){if(ready)save();}
        }
    }
    public static void main(String[] args){
        int status=0;
        try{
            Files.createDirectories(dir);
            try(var f=new RandomAccessFile(dir.resolve("game.lock").toFile(),"rw");var lock=f.getChannel().tryLock()){
                if(lock==null)throw new IOException("游戏已启动，请回到原窗口。");
                run();
            }
        }catch(Exception ex){
            status=1;ex.printStackTrace();
            try{Files.writeString(dir.resolve("error.log"),ex.toString());}catch(IOException ignored){}
            if(test==null && qt==null)JOptionPane.showMessageDialog(null,ex.toString(),"格雷星门工坊",JOptionPane.ERROR_MESSAGE);
        }
        System.exit(status);
    }
}

