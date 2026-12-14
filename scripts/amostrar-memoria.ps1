# Amostrador de memoria dos processos do navegador aberto pelo Playwright (TSK-0068 / G16).
# NAO e o Gerenciador de Tarefas do navegador (Shift+Esc): le o Windows (conjunto de trabalho e memoria privada) de cada processo
# cuja linha de comando contenha o marcador do perfil temporario do Playwright. Escreve uma linha JSON por processo a cada intervalo.
# Uso: powershell -File scripts/amostrar-memoria.ps1 -Marcador playwright_chromiumdev_profile -IntervaloMs 1000
param([string]$Marcador = "playwright_chromiumdev_profile", [int]$IntervaloMs = 1000)
$ErrorActionPreference = "SilentlyContinue"
while ($true) {
  $t = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
  $lista = Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -and $_.CommandLine -like "*$Marcador*" }
  foreach ($p in $lista) {
    $tipo = "browser"
    if ($p.CommandLine -match "--type=([a-z-]+)") { $tipo = $Matches[1] }
    $g = Get-Process -Id $p.ProcessId
    if ($g) {
      $o = [ordered]@{ t = $t; pid = $p.ProcessId; tipo = $tipo; wsMB = [math]::Round($g.WorkingSet64 / 1MB, 1); privMB = [math]::Round($g.PrivateMemorySize64 / 1MB, 1) }
      Write-Output ($o | ConvertTo-Json -Compress)
    }
  }
  Start-Sleep -Milliseconds $IntervaloMs
}
