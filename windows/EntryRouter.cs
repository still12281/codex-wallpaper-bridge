using System;
using System.IO;
using System.Text.RegularExpressions;
using System.Windows.Forms;

// Keep the shortcut, AppUserModelID and foreground grant in the original process.
// Both generations of the managed entry use the data root as their application base.
internal static class EntryRouter {
 [STAThread] static void Main(string[] args){
  var domain=AppDomain.CurrentDomain;
  string root=domain.BaseDirectory;
  try{
   string pointer=Path.Combine(root,"launch-script.txt");
   using(var stream=File.Open(pointer,FileMode.Open,FileAccess.Read,FileShare.Read)){
    string script=new StreamReader(stream).ReadToEnd().Trim();
    string release=Path.GetFileName(Path.GetDirectoryName(Path.GetDirectoryName(script)));
    string folder=Path.Combine(root,"launchers","legacy");
    if(Regex.IsMatch(release,@"^release-[0-9a-f]{16}$")&&
       String.Equals(script,Path.Combine(root,"versions",release,@"windows\Start-CodexWallpaper.ps1"),StringComparison.OrdinalIgnoreCase)&&
       Directory.Exists(Path.Combine(root,"launchers",release))){
     folder=Path.Combine(root,"launchers",release);
     domain.SetData("Bridge.Script",script);
     domain.SetData("Bridge.Launcher",folder);
     // The versioned entry uses this snapshot even if setup switches during launch.
     stream.Dispose();
    }else if(!String.Equals(script,File.ReadAllText(Path.Combine(folder,"launch-script.txt")).Trim(),StringComparison.OrdinalIgnoreCase)){
     throw new InvalidDataException("Unrecognized Bridge launcher version.");
    }
    if(!File.Exists(script)||(File.GetAttributes(folder)&FileAttributes.ReparsePoint)!=0)
     throw new InvalidDataException("Bridge installation is incomplete.");
    domain.ExecuteAssembly(Path.Combine(folder,"CodexEntry.exe"),args);
   }
  }catch(Exception error){
   Environment.ExitCode=1;
   try{File.WriteAllText(Path.Combine(root,"entry-error.log"),error.ToString());}catch{}
   if(args.Length==0)MessageBox.Show(error.Message,"Codex Wallpaper Bridge",MessageBoxButtons.OK,MessageBoxIcon.Error);
  }
 }
}
