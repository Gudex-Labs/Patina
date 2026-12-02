# SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
# SPDX-License-Identifier: MIT

param([Parameter(Mandatory=$true)][string]$Exe,[Parameter(Mandatory=$true)][string]$Icon,[Parameter(Mandatory=$true)][string]$VersionResource)
$ErrorActionPreference='Stop'
Add-Type -TypeDefinition @'
using System;
using System.IO;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.ComponentModel;
public static class PatinaResources {
 delegate bool NameCallback(IntPtr h, IntPtr t, IntPtr n, IntPtr p);
 delegate bool LangCallback(IntPtr h, IntPtr t, IntPtr n, ushort l, IntPtr p);
 [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)] static extern IntPtr LoadLibraryEx(string p,IntPtr f,uint flags);
 [DllImport("kernel32.dll",SetLastError=true)] static extern bool FreeLibrary(IntPtr h);
 [DllImport("kernel32.dll",EntryPoint="EnumResourceNamesW",SetLastError=true)] static extern bool EnumResourceNames(IntPtr h,IntPtr t,NameCallback cb,IntPtr p);
 [DllImport("kernel32.dll",EntryPoint="EnumResourceLanguagesW",SetLastError=true)] static extern bool EnumResourceLanguages(IntPtr h,IntPtr t,IntPtr n,LangCallback cb,IntPtr p);
 [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)] static extern IntPtr BeginUpdateResource(string p,bool del);
 [DllImport("kernel32.dll",EntryPoint="UpdateResourceW",SetLastError=true)] static extern bool UpdateResource(IntPtr h,IntPtr t,IntPtr n,ushort l,byte[] b,uint size);
 [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)] static extern bool EndUpdateResource(IntPtr h,bool discard);
 static void Check(bool ok){if(!ok)throw new Win32Exception(Marshal.GetLastWin32Error());}
 class Entry {public int id; public string name;public ushort lang;}
 static List<Entry> Entries(IntPtr h,int type){var entries=new List<Entry>(); Check(EnumResourceNames(h,(IntPtr)type,delegate(IntPtr x,IntPtr t,IntPtr n,IntPtr p){long v=n.ToInt64();int id=(v>=0&&v<=65535)?(int)v:0;string name=id==0?Marshal.PtrToStringUni(n):null;Check(EnumResourceLanguages(x,t,n,delegate(IntPtr y,IntPtr tt,IntPtr nn,ushort l,IntPtr pp){entries.Add(new Entry{id=id,name=name,lang=l});return true;},IntPtr.Zero));return true;},IntPtr.Zero));return entries;}
 static void Write(IntPtr h,int type,Entry e,byte[] data){IntPtr n=e.id!=0?(IntPtr)e.id:Marshal.StringToHGlobalUni(e.name);try{Check(UpdateResource(h,(IntPtr)type,n,e.lang,data,(uint)data.Length));}finally{if(e.id==0)Marshal.FreeHGlobal(n);}}
 public static void Stamp(string exe,string ico,string version){var bytes=File.ReadAllBytes(ico);var ver=File.ReadAllBytes(version);if(bytes.Length<6||BitConverter.ToUInt16(bytes,0)!=0||BitConverter.ToUInt16(bytes,2)!=1)throw new Exception("Invalid ICO");int count=BitConverter.ToUInt16(bytes,4);if(count<1||count>32||bytes.Length<6+16*count)throw new Exception("Invalid ICO entries");
 var images=new List<byte[]>();var group=new byte[6+14*count];Array.Copy(bytes,group,6);for(int i=0;i<count;i++){int src=6+16*i,dst=6+14*i;uint size=BitConverter.ToUInt32(bytes,src+8),offset=BitConverter.ToUInt32(bytes,src+12);if(size==0||(ulong)offset+size>(ulong)bytes.Length)throw new Exception("Invalid ICO image");var image=new byte[(int)size];Array.Copy(bytes,(int)offset,image,0,(int)size);images.Add(image);Array.Copy(bytes,src,group,dst,12);Array.Copy(BitConverter.GetBytes((ushort)(30000+i)),0,group,dst+12,2);}
 IntPtr loaded=LoadLibraryEx(exe,IntPtr.Zero,2);if(loaded==IntPtr.Zero)throw new Win32Exception(Marshal.GetLastWin32Error());List<Entry> groups,versions,icons;try{groups=Entries(loaded,14);versions=Entries(loaded,16);icons=Entries(loaded,3);}finally{FreeLibrary(loaded);}if(groups.Count==0||versions.Count==0)throw new Exception("Missing original PE resources");foreach(var e in icons)if(e.id>=30000&&e.id<30000+count)throw new Exception("Icon resource collision");
 IntPtr h=BeginUpdateResource(exe,false);if(h==IntPtr.Zero)throw new Win32Exception(Marshal.GetLastWin32Error());bool commit=false;try{var langs=new HashSet<ushort>();foreach(var g in groups){if(langs.Add(g.lang))for(int i=0;i<count;i++)Write(h,3,new Entry{id=30000+i,lang=g.lang},images[i]);Write(h,14,g,group);}foreach(var v in versions)Write(h,16,v,ver);commit=true;}finally{Check(EndUpdateResource(h,!commit));}
 }
}
'@
[PatinaResources]::Stamp($Exe,$Icon,$VersionResource)
$v=[System.Diagnostics.FileVersionInfo]::GetVersionInfo($Exe)
if($v.ProductName -ne 'Patina' -or $v.OriginalFilename -ne 'Patina.exe'){throw 'PE metadata verification failed'}
Write-Host "Patina PE icon and version resources updated: $($v.ProductVersion)"
