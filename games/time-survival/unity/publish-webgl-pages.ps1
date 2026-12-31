$ErrorActionPreference = "Stop"

$repoRoot = "D:\workspace\github\mini-games"
$unityProj = Join-Path $repoRoot "games\time-survival\unity\time-survival"
$lockFile = Join-Path $unityProj "Temp\UnityLockfile"
$buildDir = Join-Path $unityProj "Builds\WebGL"
$pagesRoot = Join-Path $repoRoot "docs"
$pagesGameDir = Join-Path $pagesRoot "time-survival"
$tuanjieExe = "C:\Program Files\Tuanjie\Hub\Editor\2022.3.62t21\Editor\Tuanjie.exe"
$logFile = Join-Path $repoRoot "games\time-survival\unity\.cli-build\publish-pages.log"

if (Test-Path $lockFile) {
    Write-Error "Tuanjie Editor is currently open (Temp\UnityLockfile exists). Please close it first."
    exit 1
}

New-Item -ItemType Directory -Force -Path (Split-Path $logFile -Parent) | Out-Null

Write-Host "=== [1/3] Exporting WebGL build via Tuanjie CLI ===" -ForegroundColor Cyan
$proc = Start-Process -FilePath $tuanjieExe -ArgumentList @(
    "-batchmode", "-quit", "-nographics",
    "-projectPath", $unityProj,
    "-buildTarget", "WebGL",
    "-executeMethod", "TimeSurvival.Editor.TimeSurvivalEditorTools.BuildAll",
    "-logFile", $logFile
) -PassThru -Wait

if ($proc.ExitCode -ne 0) {
    Write-Error "Tuanjie WebGL build failed with ExitCode=$($proc.ExitCode). Check log: $logFile"
    exit $proc.ExitCode
}
Write-Host "  [OK] WebGL build finished cleanly." -ForegroundColor Green

Write-Host "=== [2/3] Syncing Builds/WebGL -> docs/time-survival/ ===" -ForegroundColor Cyan
if (Test-Path $pagesGameDir) {
    Remove-Item -Path $pagesGameDir -Recurse -Force
}
New-Item -ItemType Directory -Force -Path $pagesGameDir | Out-Null
Copy-Item -Path (Join-Path $buildDir "*") -Destination $pagesGameDir -Recurse -Force

$nojekyll = Join-Path $pagesRoot ".nojekyll"
if (-not (Test-Path $nojekyll)) {
    New-Item -ItemType File -Force -Path $nojekyll | Out-Null
}

Write-Host "=== [3/3] Verifying GitHub Pages bundle sizes (<100MB per file) ===" -ForegroundColor Cyan
$files = Get-ChildItem -Path $pagesGameDir -Recurse -File
foreach ($f in $files) {
    $mb = [math]::Round($f.Length / 1MB, 2)
    $rel = $f.FullName.Substring($pagesRoot.Length + 1)
    Write-Host ("  {0,-42} {1,6:N2} MB" -f $rel, $mb)
    if ($mb -ge 95) {
        Write-Error "File exceeds safe GitHub limit (95 MB): $rel ($mb MB)"
        exit 1
    }
}
Write-Host "=== DONE! Ready to commit & push docs/ to trigger GitHub Pages deploy ===" -ForegroundColor Green
