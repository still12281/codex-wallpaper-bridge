using System;
using System.Diagnostics;
using System.IO;
using System.Collections.Generic;
using System.Net.WebSockets;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows.Forms;

internal static class CodexEntry {
 static string Bootstrap(string root){return (string)AppDomain.CurrentDomain.GetData("Bridge.Script")??File.ReadAllText(Path.Combine(root,"launch-script.txt")).Trim();}
 static string LauncherDirectory{get{return (string)AppDomain.CurrentDomain.GetData("Bridge.Launcher")??AppDomain.CurrentDomain.BaseDirectory;}}
 [DllImport("shell32.dll", CharSet=CharSet.Unicode)]
 private static extern int SetCurrentProcessExplicitAppUserModelID(string id);
 [DllImport("user32.dll",SetLastError=true)]private static extern bool AllowSetForegroundWindow(int processId);
 [StructLayout(LayoutKind.Sequential)]struct LastInput {public uint size,time;}
 [DllImport("user32.dll")]static extern bool GetLastInputInfo(ref LastInput input);
 static uint? InputStamp(){
  var input=new LastInput{size=8};
  return GetLastInputInfo(ref input)?(uint?)input.time:null;
 }
 // Only the entry holding the click can fall through to a normal bootstrap.
 // A later user action may be a Quit. A changed binding belongs to another request.
 static bool FinishExit(string root,Process client,int port,string browser,string target,long handle,long cookie,uint? stamp,bool acknowledged){
  bool retry=false;
  try{
   var hint=Read(root,"main-window.json");
   var endpoint=Read(root,"cdp-endpoint.json");
   retry=!acknowledged&&client.HasExited&&stamp.HasValue&&!Starting(root)
    &&Convert.ToInt32(hint["clientId"])==client.Id&&Convert.ToInt64(hint["handle"])==handle
    &&Convert.ToInt64(hint["cookie"])==cookie&&(string)hint["mainTarget"]==target&&(string)hint["browserId"]==browser
    &&Convert.ToInt32(endpoint["processId"])==client.Id&&(string)endpoint["browserId"]==browser
    &&CodexWallpaperBridge.TcpListeners.Read(port).Length==0&&InputStamp()==stamp;
  }catch{retry=false;}
  try{
   var report=new {kind="native-existing-main-window",rootPid=client.Id,activationMode="client-exited",
    activationResult=retry?"bootstrap-once":"exit-preserved",restoreAcknowledged=acknowledged,checkedAt=DateTimeOffset.UtcNow.ToString("o")};
   File.WriteAllText(Path.Combine(root,"activation-status.json"),new System.Web.Script.Serialization.JavaScriptSerializer().Serialize(report));
  }catch{}
  return !retry;
 }
 private static string FindRuntime(string environmentName,string setting,string executable,string standard) {
  string configured=Environment.GetEnvironmentVariable(environmentName);
  if(!String.IsNullOrEmpty(configured)&&Path.IsPathRooted(configured)&&File.Exists(configured))return configured;
  try{var runtime=Read(LauncherDirectory,"launcher-runtime.json");configured=Convert.ToString(runtime[setting]);if(Path.IsPathRooted(configured)&&File.Exists(configured)&&String.Equals(Path.GetFileName(configured),executable,StringComparison.OrdinalIgnoreCase))return configured;}catch{}
  foreach(string directory in (Environment.GetEnvironmentVariable("PATH")??"").Split(Path.PathSeparator)) {
   try { string candidate=Path.Combine(directory.Trim('"'),executable);if(Path.IsPathRooted(candidate)&&File.Exists(candidate))return candidate; } catch { }
  }
  if(File.Exists(standard))return standard;
  throw new FileNotFoundException("无法找到 "+executable+"。请重新运行 Build-Launcher.ps1 更新 launcher-runtime.json 中的运行路径。");
 }
 private static string FindPowerShell(){return FindRuntime("CODEX_WALLPAPER_PWSH","powerShell","pwsh.exe",Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles),"PowerShell","7","pwsh.exe"));}
 private static string FindNode(){return FindRuntime("CODEX_WALLPAPER_NODE","node","node.exe",Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles),"nodejs","node.exe"));}

 static System.Collections.Generic.Dictionary<string,object> Read(string root,string file){
  using(var stream=File.Open(Path.Combine(root,file),FileMode.Open,FileAccess.Read,FileShare.ReadWrite|FileShare.Delete))
  using(var reader=new StreamReader(stream))return new System.Web.Script.Serialization.JavaScriptSerializer().Deserialize<System.Collections.Generic.Dictionary<string,object>>(reader.ReadToEnd());
 }
 static bool Starting(string root){try{var s=Read(root,"launch-status.json");string phase=Convert.ToString(s["phase"]);if(phase=="failed"||phase=="inspect-only"||phase=="background-rendered"||phase=="cdp-ready-background-not-yet-rendered")return false;double age=(DateTimeOffset.UtcNow-DateTimeOffset.Parse((string)s["updatedAt"])).TotalSeconds;if(age<0||age>150)return false;using(var p=Process.GetProcessById(Convert.ToInt32(s["helperPid"])))return !p.HasExited&&String.Equals(p.MainModule.FileName,FindPowerShell(),StringComparison.OrdinalIgnoreCase)&&p.StartTime.ToUniversalTime().ToString("o")==(string)s["helperStartedAtUtc"];}catch{return false;}}
 // A binding on success requests wallpaper repair. On failure it restricts
 // the bootstrap to restoring that exact running window, never a cold start.
 static bool TryWarm(string root,bool inspect,out string binding,bool visibleOnly=false){
  binding=null;bool attempted=false,foregroundGranted=false;int foregroundGrantError=0,verifiedPid=0;long verifiedHandle=0;var clock=Stopwatch.StartNew();
  string activationMode="inspection",restoreTransport=null;
  bool requested=false;
  int exitWaitBudgetMs=0;double exitCheckMs=0;
  double identityMs=0,restoreMs=0,foregroundMs=0,windowWaitMs=0;
  try{
   var hint=Read(root,"main-window.json");var endpoint=Read(root,"cdp-endpoint.json");
   if(Convert.ToInt32(hint["schemaVersion"])!=2||Convert.ToInt32(endpoint["schemaVersion"])!=1||Convert.ToString(endpoint["address"])!="127.0.0.1")return false;
   int pid=Convert.ToInt32(hint["clientId"]),port=Convert.ToInt32(endpoint["port"]);long cookie=Int64.Parse((string)hint["cookie"],System.Globalization.CultureInfo.InvariantCulture),handle=Convert.ToInt64(hint["handle"]);
   string browser=(string)hint["browserId"],executable=(string)hint["executable"];Guid browserGuid;if(!Guid.TryParse(browser,out browserGuid)||port<9335||port>9354||Convert.ToInt32(endpoint["processId"])!=pid||Convert.ToString(endpoint["browserId"])!=browser||!String.Equals(Convert.ToString(endpoint["executable"]),executable,StringComparison.OrdinalIgnoreCase))return false;
   long ticks=DateTimeOffset.Parse((string)hint["startedAt"]).UtcDateTime.Ticks;if(DateTimeOffset.Parse((string)endpoint["createdAtUtc"]).UtcDateTime.Ticks!=ticks)return false;
   using(var p=Process.GetProcessById(pid)){
    var pinned=p.Handle;if(p.HasExited||!WallpaperIdentity.Official(p)||p.SessionId!=Process.GetCurrentProcess().SessionId||p.SessionId!=Convert.ToInt32(hint["sessionId"])||p.StartTime.ToUniversalTime().Ticks!=ticks||!String.Equals(p.MainModule.FileName,executable,StringComparison.OrdinalIgnoreCase)||!WallpaperClientWindow.Bound(handle,pid,cookie))return false;
    var listeners=CodexWallpaperBridge.TcpListeners.Read(port);if(listeners.Length==0)return false;foreach(var listener in listeners)if(listener.OwningProcess!=pid||(listener.LocalAddress!="127.0.0.1"&&listener.LocalAddress!="::1"))return false;
    string mainTarget=(string)hint["mainTarget"];
    if(!System.Text.RegularExpressions.Regex.IsMatch(mainTarget??"","^[a-fA-F0-9]+$")||Convert.ToInt32(endpoint["sessionId"])!=p.SessionId)return false;
    verifiedPid=pid;verifiedHandle=handle;
    string verifiedBinding=String.Format(System.Globalization.CultureInfo.InvariantCulture,"{0}:{1}:{2}:{3}:{4}:{5}:{6}",pid,ticks,handle,cookie,port,browser,mainTarget);
    identityMs=clock.Elapsed.TotalMilliseconds;
    uint? stamp=inspect?null:InputStamp();
    if(!inspect){
     bool visible=WindowShown(handle)&&!ReportedHidden(root,browser,mainTarget);
     if(p.HasExited)return FinishExit(root,p,port,browser,mainTarget,handle,cookie,stamp,false);
     if(visibleOnly&&!visible)return false;
     attempted=true;
     if(visible){
      activationMode="native-visible-window";
     }else{
      activationMode="verified-window-restore";
      foregroundGranted=AllowSetForegroundWindow(pid);if(!foregroundGranted)foregroundGrantError=Marshal.GetLastWin32Error();
      var restoreClock=Stopwatch.StartNew();
      try{restoreTransport=ShowCurrentMain(root,port,browser,mainTarget,handle,pid,executable,ticks,cookie,ref requested);requested=true;}
      catch(Exception){
       // The registered application has already received this click. Never
       // repeat it via the bootstrap, even if the renderer is slow or exits.
       if(requested)throw;
       if(p.WaitForExit(250))return FinishExit(root,p,port,browser,mainTarget,handle,cookie,stamp,false);
       if(!WallpaperClientWindow.Bound(handle,pid,cookie))throw;
       // A visible frame alone cannot confirm that the renderer resumed.
       binding=verifiedBinding;return false;
      }
      finally{restoreMs=restoreClock.Elapsed.TotalMilliseconds;}
     }
     var foregroundClock=Stopwatch.StartNew();
     if(WindowShown(handle)&&!WallpaperClientWindow.Foreground(handle))WallpaperClientWindow.Activate(handle,pid,executable,ticks,cookie);
     foregroundMs=foregroundClock.Elapsed.TotalMilliseconds;
     // Do not extend a confirmed restore or a healthy visible-window activation.
     exitWaitBudgetMs=visible?100:0;
     double beforeExitCheck=clock.Elapsed.TotalMilliseconds;
     if(p.WaitForExit(exitWaitBudgetMs))return FinishExit(root,p,port,browser,mainTarget,handle,cookie,stamp,requested);
     exitCheckMs=clock.Elapsed.TotalMilliseconds-beforeExitCheck;
     if(!visible){
      var wait=Stopwatch.StartNew();
      while(!WindowShown(handle)&&wait.ElapsedMilliseconds<350){if(p.WaitForExit(25))break;}
      windowWaitMs=wait.Elapsed.TotalMilliseconds;
     }
     if(!WindowShown(handle)){
      if(requested)throw new IOException("Codex 已收到唤回请求，但主窗口尚未显示。");
      if(visible)return !p.WaitForExit(500)||FinishExit(root,p,port,browser,mainTarget,handle,cookie,stamp,false);
      if(!WallpaperClientWindow.Bound(handle,pid,cookie))throw new IOException("Codex 主窗口绑定已变化，已保留客户端。");
      binding=verifiedBinding;return false;
     }
    }
    p.Refresh();if(p.HasExited)return inspect?false:FinishExit(root,p,port,browser,mainTarget,handle,cookie,stamp,requested);
    if(!WallpaperClientWindow.Bound(handle,pid,cookie))throw new IOException("唤回期间主窗口身份发生变化，现有客户端已保留。");
    bool needsRepair=true;
    try{var state=Read(root,"runtime-status.json");double age=(DateTimeOffset.UtcNow-DateTimeOffset.Parse((string)state["updatedAt"])).TotalSeconds;string phase=Convert.ToString(state["phase"]);needsRepair=age<0||age>12||Convert.ToString(state["browserId"])!=browser||Convert.ToInt32(state["cdpPort"])!=port||Array.IndexOf(new[]{"background-rendered","background-disabled","realtime-capture-active","realtime-capture-paused"},phase)<0;
     if(!needsRepair){using(var host=Process.GetProcessById(Convert.ToInt32(state["pid"])))needsRepair=host.HasExited||!String.Equals(host.ProcessName,"node",StringComparison.OrdinalIgnoreCase);}
    }catch{needsRepair=true;}
    // An unacknowledged visible window with a dead host can be draining.
    // Resolve the pinned process before handing this click to attach-only repair.
    if(!inspect&&needsRepair&&!requested&&!visibleOnly){
     exitWaitBudgetMs+=500;
     var drain=Stopwatch.StartNew();
     if(p.WaitForExit(500))return FinishExit(root,p,port,browser,mainTarget,handle,cookie,stamp,false);
     exitCheckMs+=drain.Elapsed.TotalMilliseconds;
     if(!WallpaperClientWindow.Bound(handle,pid,cookie)||!WindowShown(handle))return true;
    }
    if(needsRepair)binding=verifiedBinding;
    bool foreground=WallpaperClientWindow.Foreground(handle);
    var report=new System.Collections.Generic.Dictionary<string,object>{{"kind","native-existing-main-window"},{"activationMode",activationMode},{"activationResult",inspect?"inspected":foreground?"foreground":"restored-without-foreground"},{"foregroundPermissionGranted",foregroundGranted},{"foregroundPermissionError",foregroundGrantError},{"sameClient",true},{"rootPid",pid},{"handle",handle},{"inspectOnly",inspect},{"visible",WallpaperClientWindow.Visible(handle)},{"minimized",WallpaperClientWindow.Minimized(handle)},{"foreground",foreground},{"repairNeeded",needsRepair},{"exitWaitBudgetMs",exitWaitBudgetMs},{"exitCheckMs",exitCheckMs},{"elapsedMs",clock.Elapsed.TotalMilliseconds},{"checkedAt",DateTimeOffset.UtcNow.ToString("o")}};
    report["restoreTransport"]=restoreTransport;
    report["timingMs"]=new Dictionary<string,double>{{"identity",identityMs},{"nativeRestore",restoreMs},{"foreground",foregroundMs},{"windowWait",windowWaitMs}};
    try{File.WriteAllText(Path.Combine(root,inspect?"entry-warm-check.json":"activation-status.json"),new System.Web.Script.Serialization.JavaScriptSerializer().Serialize(report));}catch{}
    return true;
   }
  }catch(Exception error){if(attempted){try{var failed=new System.Collections.Generic.Dictionary<string,object>{{"kind","native-existing-main-window"},{"activationResult","failed"},{"clientPreserved",true},{"rootPid",verifiedPid},{"handle",verifiedHandle},{"foregroundPermissionGranted",foregroundGranted},{"foregroundPermissionError",foregroundGrantError},{"visible",WallpaperClientWindow.Visible(verifiedHandle)},{"minimized",WallpaperClientWindow.Minimized(verifiedHandle)},{"foreground",WallpaperClientWindow.Foreground(verifiedHandle)},{"error",error.Message},{"elapsedMs",clock.Elapsed.TotalMilliseconds},{"checkedAt",DateTimeOffset.UtcNow.ToString("o")}};File.WriteAllText(Path.Combine(root,"activation-status.json"),new System.Web.Script.Serialization.JavaScriptSerializer().Serialize(failed));}catch{}throw;}return false;}
 }
 static bool WindowShown(long handle){return WallpaperClientWindow.Visible(handle)&&!WallpaperClientWindow.Minimized(handle);}
 static bool ReportedHidden(string root,string browser,string target){
  try{
   var status=Read(root,"runtime-status.json");
   if(Convert.ToString(status["browserId"])!=browser)return false;
   foreach(var item in (System.Collections.IEnumerable)status["targets"]){
    var page=item as Dictionary<string,object>;
    if(page!=null&&Convert.ToString(page["targetId"])==target&&Convert.ToBoolean(page["hidden"]))return true;
   }
  }catch{}
  return false;
 }
 static Dictionary<string,object> CdpCall(ClientWebSocket socket,int id,string method,object parameters,string session,CancellationToken cancel){
  var json=new System.Web.Script.Serialization.JavaScriptSerializer();
  var request=new Dictionary<string,object>{{"id",id},{"method",method},{"params",parameters}};
  if(session!=null)request["sessionId"]=session;
  socket.SendAsync(new ArraySegment<byte>(Encoding.UTF8.GetBytes(json.Serialize(request))),WebSocketMessageType.Text,true,cancel).GetAwaiter().GetResult();
  var bytes=new byte[4096];
  while(true){
   using(var message=new MemoryStream()){
    WebSocketReceiveResult frame;
    do{
     frame=socket.ReceiveAsync(new ArraySegment<byte>(bytes),cancel).GetAwaiter().GetResult();
     if(frame.MessageType!=WebSocketMessageType.Text||message.Length+frame.Count>1024*1024)throw new IOException("Invalid CDP response");
     message.Write(bytes,0,frame.Count);
    }while(!frame.EndOfMessage);
    var reply=json.Deserialize<Dictionary<string,object>>(Encoding.UTF8.GetString(message.ToArray()));
    if(!reply.ContainsKey("id")||Convert.ToInt32(reply["id"])!=id)continue;
    if(reply.ContainsKey("error"))throw new IOException(json.Serialize(reply["error"]));
    return (Dictionary<string,object>)reply["result"];
   }
  }
 }
 static string ShowCurrentMain(string root,int port,string browser,string mainTarget,long handle,int pid,string executable,long ticks,long cookie,ref bool requested){
  bool dispatched=false;
  try{
   using(var socket=new ClientWebSocket())
   using(var setup=new CancellationTokenSource(1000))
   using(var restore=new CancellationTokenSource()){
    socket.Options.Proxy=new System.Net.WebProxy();
    socket.ConnectAsync(new Uri("ws://127.0.0.1:"+port+"/devtools/browser/"+browser),setup.Token).GetAwaiter().GetResult();
    var target=(Dictionary<string,object>)CdpCall(socket,1,"Target.getTargetInfo",new{targetId=mainTarget},null,setup.Token)["targetInfo"];
    if((string)target["type"]!="page"||(string)target["url"]!="app://-/index.html")throw new IOException("The bound target is not the Codex main view");
    string session=(string)CdpCall(socket,2,"Target.attachToTarget",new{targetId=mainTarget,flatten=true},null,setup.Token)["sessionId"];
    // SW_SHOW alone can expose a frozen compositor surface after close-to-tray.
    // Only restore a minimized or already shown HWND directly. A hidden app
    // needs its own show event before Windows is asked to bring it forward.
    dispatched=true;
    bool tray=!WallpaperClientWindow.Visible(handle)&&!WallpaperClientWindow.Minimized(handle);
    if(!tray)WallpaperClientWindow.Activate(handle,pid,executable,ticks,cookie);
    const string visible=@"(async delay=>{
      if(location.href!=='app://-/index.html')return false;
      if(document.hidden)await new Promise(resolve=>{
       const finish=()=>{clearTimeout(timer);document.removeEventListener('visibilitychange',changed);resolve();};
       const changed=()=>{if(!document.hidden)finish();};
       const timer=setTimeout(finish,delay);document.addEventListener('visibilitychange',changed);changed();
      });
      return location.href==='app://-/index.html'&&!document.hidden;})";
    if(!tray){
     restore.CancelAfter(1500);
     var check=CdpCall(socket,3,"Runtime.evaluate",new{expression=visible+"(120)",awaitPromise=true,returnByValue=true},session,restore.Token);
     restore.CancelAfter(Timeout.Infinite);
     if(!check.ContainsKey("exceptionDetails")&&Convert.ToBoolean(((Dictionary<string,object>)check["result"])["value"])&&WindowShown(handle))return "bound-native-window";
    }
    if(!WallpaperClientWindow.Bound(handle,pid,cookie))throw new IOException("Codex 主窗口绑定已变化。");
    // Check the app link against the running executable without executing it.
    // A changed or disabled registration is rechecked by the full bootstrap.
    const string family="OpenAI.Codex_2p2nqsd0c76g0",appId=family+"!App";
    string alias=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),@"Microsoft\WindowsApps\chatgpt-desktop.exe");
    if(!WallpaperCleanProcess.MatchesAppLink(alias,family,appId,executable))throw new IOException("Codex 登记入口需要复核。");
    if(!WallpaperClientWindow.Bound(handle,pid,cookie))throw new IOException("Codex 主窗口绑定已变化。");
    requested=true;
    WallpaperClientWindow.RequestShow(appId);
    restore.CancelAfter(6000);
    var result=CdpCall(socket,4,"Runtime.evaluate",new{expression=visible+"(5500)",awaitPromise=true,returnByValue=true},session,restore.Token);
    if(result.ContainsKey("exceptionDetails")||!Convert.ToBoolean(((Dictionary<string,object>)result["result"])["value"]))throw new IOException("Codex 主页面未完成内部显示恢复。");
    return "registered-main-window";
   }
  }catch(Exception error){
   if(dispatched)throw new IOException("Codex 内部显示状态未及时恢复。",error);
  }
  ShowCurrentMainWithHelper(root,port,browser,mainTarget,ref requested);
  return "node-helper";
 }
 static void ShowCurrentMainWithHelper(string root,int port,string browser,string mainTarget,ref bool requested){
  if(!System.Text.RegularExpressions.Regex.IsMatch(mainTarget??"","^[a-fA-F0-9]+$"))throw new IOException("Codex 主窗口标识不可用；现有客户端已保留。");
  string bootstrap=Bootstrap(root),helper=Path.Combine(Path.GetDirectoryName(Path.GetDirectoryName(bootstrap)),"src","activate-client.mjs");
  if(!File.Exists(helper))throw new IOException("Codex 主窗口恢复模块缺失，现有客户端已保留。");
  string token=Guid.NewGuid().ToString("N"),output=Path.Combine(root,"activation-"+token+".out"),error=Path.Combine(root,"activation-"+token+".err");
  var info=new ProcessStartInfo{FileName=FindNode(),Arguments="\""+helper+"\" --cdp-port "+port+" --browser-id "+browser+" --main-target "+mainTarget+" --no-wait --show-bound",UseShellExecute=false,CreateNoWindow=true,WindowStyle=ProcessWindowStyle.Hidden,WorkingDirectory=Path.GetDirectoryName(helper)};
  try{using(var child=WallpaperCleanProcess.Start(info,output,error)){
   requested=true; // The transport may have delivered the request before a timeout.
   // Keep the foreground grant with Codex. Granting the transport helper would
   // revoke it from Codex; this Node child never activates a native window.
   if(!child.WaitForExit(6000))throw new IOException("Codex 内部显示状态未及时恢复，现有客户端已保留。");
   if(child.ExitCode!=0)throw new IOException("Codex 主窗口未能唤回，请再点击一次入口。现有客户端已保留。",new IOException(File.ReadAllText(error)));
   var result=new System.Web.Script.Serialization.JavaScriptSerializer().Deserialize<System.Collections.Generic.Dictionary<string,object>>(File.ReadAllText(output));
   var restored=result.ContainsKey("nativeRestore")?result["nativeRestore"] as System.Collections.Generic.Dictionary<string,object>:null;
   if(!String.Equals(Convert.ToString(result["mainTarget"]),mainTarget,StringComparison.Ordinal)||restored==null||!Convert.ToBoolean(restored["bridgeUsed"])||Convert.ToBoolean(restored["hidden"]))throw new IOException("Codex 主页面未完成内部显示恢复。");
  }}finally{try{if(File.Exists(output))File.Delete(output);if(File.Exists(error))File.Delete(error);}catch{}}
 }
 static void WarmRepair(string root,string binding){
  try{if(Starting(root))return;string script=Bootstrap(root);if(!File.Exists(script))return;
   var info=new ProcessStartInfo{FileName=FindPowerShell(),Arguments="-NoProfile -NonInteractive -File \""+script+"\" -AttachOnly -WarmBinding "+binding,UseShellExecute=false,CreateNoWindow=true,WindowStyle=ProcessWindowStyle.Hidden,WorkingDirectory=Path.GetDirectoryName(script)};
   info.EnvironmentVariables["CODEX_WALLPAPER_DATA_DIR"]=root;info.EnvironmentVariables["CODEX_WALLPAPER_PWSH"]=FindPowerShell();info.EnvironmentVariables["CODEX_WALLPAPER_NODE"]=FindNode();using(var child=WallpaperCleanProcess.Start(info)){}
  }catch{}
 }
 [STAThread] private static void Main(string[] args) {
  string message=null;
  using(var entryLock=new System.Threading.Mutex(false,"Local\\CodexWallpaperBridge.Entry.9335")){
   bool acquired=false;
   try{
    acquired=Acquire(entryLock,0);
    if(!acquired&&args.Length==1&&(args[0]=="--check-runtime"||args[0]=="--inspect-warm")){
     Environment.ExitCode=3;return;
    }
    if(!acquired&&args.Length==1&&args[0]=="--recover-wallpaper"){
     acquired=Acquire(entryLock,65000);
     if(!acquired){Environment.ExitCode=1;message="上一次接入仍在处理，请稍后重新恢复壁纸。";}
    }
    if(!acquired&&args.Length==0){
     // An already visible, bound window can respond while the wallpaper is preparing.
     try{string repair;if(TryWarm(AppDomain.CurrentDomain.BaseDirectory,false,out repair,true))return;}catch{}
     // One waiting taskbar click is enough. It rechecks the live client from
     // scratch when the preceding request finishes, including after a quit.
     using(var pending=new System.Threading.Mutex(false,"Local\\CodexWallpaperBridge.Entry.Pending.9335")){
      if(!Acquire(pending,0))return;
      try{acquired=Acquire(entryLock,65000);}finally{pending.ReleaseMutex();}
     }
     if(!acquired){Environment.ExitCode=1;message="上一次启动仍在处理，请稍后再点击 Codex。";}
    }
    if(acquired)Run(args,out message);
   }finally{if(acquired)entryLock.ReleaseMutex();}
  }
  if(message!=null)MessageBox.Show(message,"Codex 壁纸启动失败",MessageBoxButtons.OK,MessageBoxIcon.Error);
 }
 private static bool Acquire(System.Threading.Mutex mutex,int milliseconds){
  try{return mutex.WaitOne(milliseconds);}catch(System.Threading.AbandonedMutexException){return true;}
 }
 private static void Run(string[] args,out string message) {
  message=null;
  string dataRoot=AppDomain.CurrentDomain.BaseDirectory;
  bool inspect=Array.IndexOf(args,"--check-runtime")>=0;
  bool inspectWarm=Array.IndexOf(args,"--inspect-warm")>=0;
  bool afterUpdate=args.Length>0&&args[0]=="--after-update-event";
  bool recover=args.Length==1&&args[0]=="--recover-wallpaper";
  try {
   if(afterUpdate){
    long record;if(args.Length!=2||!Int64.TryParse(args[1],out record)||record<=0){Environment.ExitCode=1;return;}
    string bootstrap=Bootstrap(dataRoot);
    string runner=Path.Combine(Path.GetDirectoryName(bootstrap),"AfterUpdateReconnect.ps1");
    if(!File.Exists(runner))throw new FileNotFoundException("Update reconnect runner unavailable");
    var updateInfo=new ProcessStartInfo{FileName=FindPowerShell(),Arguments="-NoProfile -NonInteractive -File \""+runner+"\" -Root \""+dataRoot.TrimEnd(Path.DirectorySeparatorChar)+"\" -EventRecordId "+record,UseShellExecute=false,CreateNoWindow=true,WindowStyle=ProcessWindowStyle.Hidden,WorkingDirectory=Path.GetDirectoryName(runner)};
    using(var update=WallpaperCleanProcess.Start(updateInfo)){if(!update.WaitForExit(180000)){Environment.ExitCode=1;return;}Environment.ExitCode=update.ExitCode;}return;
   }
   if(inspectWarm){string repair;bool eligible=TryWarm(dataRoot,true,out repair);if(!eligible){File.WriteAllText(Path.Combine(dataRoot,"entry-warm-check.json"),"{\"eligible\":false,\"inspectOnly\":true}");Environment.ExitCode=2;}return;}
   string restoreBinding=null;
   if(!inspect&&!recover){
   SetCurrentProcessExplicitAppUserModelID(WallpaperIdentity.AppId);
   if(TryWarm(dataRoot,false,out restoreBinding)){if(restoreBinding!=null)WarmRepair(dataRoot,restoreBinding);return;}
   // Every entry checks the currently registered package. The bootstrap reuses
   // a healthy client/host without loading the wallpaper a second time.
   }
   string script=Bootstrap(dataRoot);
   if(!File.Exists(script))throw new FileNotFoundException("Launcher source moved; rebuild the launcher.");
   var info=new ProcessStartInfo {
    FileName=FindPowerShell(),
    Arguments="-NoProfile -NonInteractive -File \""+script+"\""+(inspect?" -InspectOnly":recover?" -AttachOnly":restoreBinding!=null?" -RestoreBinding "+restoreBinding:""),
    WorkingDirectory=Path.GetDirectoryName(script),UseShellExecute=false,CreateNoWindow=true,WindowStyle=ProcessWindowStyle.Hidden
   };
   info.EnvironmentVariables["CODEX_WALLPAPER_DATA_DIR"]=dataRoot;
   info.EnvironmentVariables["CODEX_WALLPAPER_PWSH"]=FindPowerShell();
   string node=FindNode();info.EnvironmentVariables["CODEX_WALLPAPER_NODE"]=node;
   string inspectOut=Path.Combine(dataRoot,"entry-runtime-stdout.log"),inspectError=Path.Combine(dataRoot,"entry-runtime-stderr.log");
   using(var process=inspect?WallpaperCleanProcess.Start(info,inspectOut,inspectError):WallpaperCleanProcess.Start(info)) {
    if(!inspect&&!recover)AllowSetForegroundWindow(process.Id);
    if(!inspect){
     if(!process.WaitForExit(180000))throw new IOException("壁纸启动尚未完成，请查看 launch-status.json；现有 Codex 已保留。");
     if(process.ExitCode==3)throw new IOException("上一次接入仍在处理，请稍后再点击 Codex。");
     var launch=Read(dataRoot,"launch-status.json");
     if(Convert.ToInt32(launch["helperPid"])!=process.Id)throw new IOException("壁纸启动结果身份不匹配，请查看 launch-status.json。");
     string phase=Convert.ToString(launch["phase"]);
     // A live, verified host can finish after the bounded first-frame wait.
     // Keep the timeout visible to callers without showing a false failure dialog.
     if(process.ExitCode==4&&phase=="first-frame-timeout"){Environment.ExitCode=4;return;}
     if(process.ExitCode!=0||phase=="failed")throw new IOException(launch.ContainsKey("error")?Convert.ToString(launch["error"]):"壁纸启动失败，请查看 launch-status.json。");
     if(phase!="background-rendered")throw new IOException("Codex 已打开，但壁纸首帧尚未确认。请查看 launch-status.json 和 video-error.log。");
    }
    if(inspect){
     if(!process.WaitForExit(45000)){process.Kill();throw new IOException("运行环境自检超时，已停止本次自检进程。");}
     string output=File.ReadAllText(inspectOut),error=File.ReadAllText(inspectError);
     File.WriteAllText(Path.Combine(dataRoot,"entry-runtime-check.log"),output+error);
     var result=new System.Collections.Generic.Dictionary<string,object>{{"entryPid",Process.GetCurrentProcess().Id},{"script",script},{"powerShell",info.FileName},{"node",node},{"exitCode",process.ExitCode},{"inspectOnly",true},{"checkedAt",DateTimeOffset.UtcNow.ToString("o")}};
     File.WriteAllText(Path.Combine(dataRoot,"entry-runtime-check.json"),new System.Web.Script.Serialization.JavaScriptSerializer().Serialize(result));
     if(process.ExitCode!=0)throw new IOException("运行环境自检失败，请查看 entry-runtime-check.log。");
    }
   }
  } catch(Exception error) {
   Environment.ExitCode=1;
   File.WriteAllText(Path.Combine(dataRoot,"entry-error.log"),DateTimeOffset.Now.ToString("o")+" "+error.ToString());
   if(!inspect&&!inspectWarm&&!afterUpdate)message=error.Message;
  }
 }
}
