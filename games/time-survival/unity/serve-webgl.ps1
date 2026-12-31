$ErrorActionPreference = "Stop"
$UnityRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$WebDir = Join-Path $UnityRoot "time-survival\Builds\WebGL"

if (-not (Test-Path (Join-Path $WebDir "index.html"))) {
  Write-Host "未找到 $WebDir\index.html" -ForegroundColor Yellow
  Write-Host "请先在团结引擎顶部菜单点击：守卫新年大作战 -> 4. 一键全部执行（素材+场景+WebGL）"
  exit 1
}

Write-Host "正在启动本地 WebGL 预览服务：http://localhost:8080" -ForegroundColor Green
Write-Host "按 Ctrl+C 停止服务。"
python -c "
import http.server, socketserver, os, mimetypes
os.chdir(r'$WebDir')
mimetypes.add_type('application/wasm', '.wasm')
mimetypes.add_type('application/javascript', '.js')
mimetypes.add_type('application/octet-stream', '.data')
handler = http.server.SimpleHTTPRequestHandler
with socketserver.TCPServer(('127.0.0.1', 8080), handler) as httpd:
    print('Serving at http://127.0.0.1:8080')
    httpd.serve_forever()
"
