$ErrorActionPreference = "Stop"

$UnityRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$ProjRoot  = Join-Path $UnityRoot "time-survival"
$EdData    = "C:\Program Files\Tuanjie\Hub\Editor\2022.3.62t21\Editor\Data"
$Dotnet    = Join-Path $EdData "NetCoreRuntime\dotnet.exe"
$Csc       = Join-Path $EdData "DotNetSdkRoslyn\csc.dll"
$OutDir    = Join-Path $UnityRoot ".cli-build"

if (Test-Path $OutDir) { Remove-Item $OutDir -Recurse -Force }
New-Item -ItemType Directory -Force -Path $OutDir | Out-Null

# Locate bundled netstandard/mscorlib facades & UnityEngine DLLs
$RefAsmDir = Join-Path $EdData "TuanjieReferenceAssemblies\tuanjie-4.8-api"
$ManagedDir = Join-Path $EdData "Managed"
$EngineDir  = Join-Path $ManagedDir "UnityEngine"

$NUnitDll = Get-ChildItem (Join-Path $ProjRoot "Library\PackageCache") -Filter "nunit.framework.dll" -Recurse | Select-Object -First 1 -ExpandProperty FullName
$EngineUI = Get-ChildItem (Join-Path $ProjRoot "Library\ScriptAssemblies") -Filter "UnityEngine.UI.dll" -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty FullName
if (-not $EngineUI) {
  $EngineUI = Get-ChildItem (Join-Path $ProjRoot "Library\PackageCache") -Filter "UnityEngine.UI.dll" -Recurse -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty FullName
}

function Invoke-Csc {
  param([string]$Name, [string[]]$CscArgs)
  Write-Host "=== Compiling $Name ==="
  $rsp = Join-Path $OutDir "$Name.rsp"
  $utf8NoBom = New-Object System.Text.UTF8Encoding($false)
  [System.IO.File]::WriteAllLines($rsp, $CscArgs, $utf8NoBom)
  & $Dotnet $Csc "@$rsp"
  if ($LASTEXITCODE -ne 0) {
    Write-Error "Compilation failed for $Name (exit $LASTEXITCODE)"
    exit $LASTEXITCODE
  }
  Write-Host "  [OK] $Name"
}

$NetRefs = @()
if (Test-Path $RefAsmDir) {
  $NetRefs = Get-ChildItem $RefAsmDir -Filter "*.dll" | ForEach-Object { "/r:`"$($_.FullName)`"" }
  $FacadesDir = Join-Path $RefAsmDir "Facades"
  if (Test-Path $FacadesDir) {
    $NetRefs += Get-ChildItem $FacadesDir -Filter "*.dll" | ForEach-Object { "/r:`"$($_.FullName)`"" }
  }
} else {
  Write-Error "TuanjieReferenceAssemblies not found at $RefAsmDir"
  exit 1
}

# 1. Compile Core (pure C#, no engine references)
$CoreSrc = Get-ChildItem (Join-Path $ProjRoot "Assets\Scripts\Core") -Filter "*.cs" -Recurse | ForEach-Object { "`"$($_.FullName)`"" }
$CoreDll = Join-Path $OutDir "TimeSurvival.Core.dll"
Invoke-Csc "TimeSurvival.Core" (@("/target:library","/out:`"$CoreDll`"","/langversion:9.0","/nullable:disable","/nostdlib","/noconfig","/nowarn:1701,1702") + $NetRefs + $CoreSrc)

# 2. Gather UnityEngine & UI references
$UnityRefs = @("/r:`"$CoreDll`"")
$UnityRefs += Get-ChildItem $EngineDir -Filter "*.dll" | ForEach-Object { "/r:`"$($_.FullName)`"" }
if ($EngineUI) {
  $UnityRefs += "/r:`"$EngineUI`""
} else {
  Write-Host "  [WARN] UnityEngine.UI.dll not cached yet — Runtime/Editor compile check will skip UI refs until Tuanjie refreshes Library."
}

# 3. Compile Runtime (if UnityEngine.UI.dll is available)
$RuntimeDll = Join-Path $OutDir "TimeSurvival.Runtime.dll"
if ($EngineUI) {
  $RuntimeSrc = Get-ChildItem (Join-Path $ProjRoot "Assets\Scripts\Runtime") -Filter "*.cs" -Recurse | ForEach-Object { "`"$($_.FullName)`"" }
  Invoke-Csc "TimeSurvival.Runtime" (@("/target:library","/out:`"$RuntimeDll`"","/langversion:9.0","/nostdlib","/noconfig","/nowarn:1701,1702,0618","/d:UNITY_2022_3_OR_NEWER") + $NetRefs + $UnityRefs + $RuntimeSrc)

  # 4. Compile Editor
  $EditorDll = Join-Path $OutDir "TimeSurvival.Editor.dll"
  $EditorSrc = Get-ChildItem (Join-Path $ProjRoot "Assets\Editor") -Filter "*.cs" -Recurse | ForEach-Object { "`"$($_.FullName)`"" }
  $EditorRefs = $UnityRefs + @("/r:`"$RuntimeDll`"")
  $EditorCoreDll = Join-Path $EngineDir "UnityEditor.CoreModule.dll"
  if (Test-Path $EditorCoreDll) { $EditorRefs += "/r:`"$EditorCoreDll`"" }
  else { $EditorRefs += "/r:`"$(Join-Path $ManagedDir 'UnityEditor.dll')`"" }
  Invoke-Csc "TimeSurvival.Editor" (@("/target:library","/out:`"$EditorDll`"","/langversion:9.0","/nostdlib","/noconfig","/nowarn:1701,1702,0618","/d:UNITY_EDITOR;UNITY_2022_3_OR_NEWER") + $NetRefs + $EditorRefs + $EditorSrc)
}

# 5. Compile Tests + minimal standalone NUnit runner
$TestSrc = Get-ChildItem (Join-Path $ProjRoot "Assets\Tests\EditMode") -Filter "*.cs" -Recurse | ForEach-Object { "`"$($_.FullName)`"" }
$TestDll = Join-Path $OutDir "TimeSurvival.Tests.dll"
Invoke-Csc "TimeSurvival.Tests" (@("/target:library","/out:`"$TestDll`"","/langversion:9.0","/nostdlib","/noconfig","/nowarn:1701,1702","/d:UNITY_INCLUDE_TESTS","/r:`"$CoreDll`"","/r:`"$NUnitDll`"") + $NetRefs + $TestSrc)

# Write tiny test runner executable compiled to net6/8? Use Unity's bundled MonoBleedingEdge!
$Mono = Join-Path $EdData "MonoBleedingEdge\bin\mono.exe"
$RunnerCs = Join-Path $OutDir "Runner.cs"
@'
using System;
using System.Collections.Generic;
using System.Linq;
using System.Reflection;
using NUnit.Framework;

public static class Runner {
    public static int Main(string[] args) {
        var asm = Assembly.LoadFrom(args[0]);
        int passed = 0, failed = 0;
        var failures = new List<string>();
        foreach (var t in asm.GetTypes().Where(x => x.GetCustomAttributes(typeof(TestFixtureAttribute), true).Length > 0)) {
            var inst = Activator.CreateInstance(t);
            var setup = t.GetMethods().FirstOrDefault(m => m.GetCustomAttributes(typeof(SetUpAttribute), true).Length > 0);
            foreach (var m in t.GetMethods().Where(m => m.GetCustomAttributes(typeof(TestAttribute), true).Length > 0)) {
                try {
                    if (setup != null) setup.Invoke(inst, null);
                    m.Invoke(inst, null);
                    passed++;
                    Console.WriteLine("  [PASS] " + t.Name + "." + m.Name);
                } catch (TargetInvocationException tie) {
                    failed++;
                    var msg = (tie.InnerException ?? tie).Message;
                    failures.Add(t.Name + "." + m.Name + ": " + msg);
                    Console.WriteLine("  [FAIL] " + t.Name + "." + m.Name + " -> " + msg);
                }
            }
        }
        Console.WriteLine($"\nTOTAL: {passed} passed, {failed} failed.");
        return failed == 0 ? 0 : 1;
    }
}
'@ | Set-Content -Path $RunnerCs -Encoding UTF8

$RunnerExe = Join-Path $OutDir "Runner.exe"
Invoke-Csc "TestRunner" (@("/target:exe","/out:`"$RunnerExe`"","/langversion:9.0","/nostdlib","/noconfig","/nowarn:1701,1702","/r:`"$NUnitDll`"") + $NetRefs + @("`"$RunnerCs`""))

Copy-Item $NUnitDll $OutDir -Force
Write-Host "=== Running NUnit Unit Tests via Mono ==="
& $Mono $RunnerExe $TestDll
$rc = $LASTEXITCODE
exit $rc
