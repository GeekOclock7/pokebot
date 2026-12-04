# ── Copie de sauvegarde du Pi vers ce PC ──
# Lancé par la tâche Windows "PokeBot - sauvegarde Pi" (à l'ouverture de session et
# toutes les 6 h). Copie la base (copie cohérente via VACUUM INTO) et les réglages,
# dans le dossier PC_SAUVEGARDES_DIR du .env (AAAA-MM-JJ_HHhMM, et garde les 30 dernières.
# 20 oct. 2026 : la sauvegarde de 18h avait échoué (ssh code 255 = Pi injoignable) sans
# que rien ne prévienne. Désormais : plusieurs adresses (pokebot.local, dernière IP
# connue, pokebot), 3 essais espacés d'1 min, code de sortie 1 et alerte (notification
# Windows + message Discord via le bot) si tout échoue.
$ErrorActionPreference = 'Stop'
$ssh = 'C:\Program Files\Git\usr\bin\ssh.exe'
$scp = 'C:\Program Files\Git\usr\bin\scp.exe'
$key = "$HOME\.ssh\pokebot_claude"
$envFile = Join-Path $PSScriptRoot '..\.env'
# Réglages lus dans le .env (jamais sur GitHub) : PC_SAUVEGARDES_DIR, PI_USER, PUBLIC_LINK_CHANNEL_ID
function Get-EnvValue($name, $default) {
  if (Test-Path $envFile) {
    $line = Get-Content $envFile | Where-Object { $_ -match "^$name=" } | Select-Object -First 1
    if ($line) { $v = ($line -replace "^$name=", '').Trim(); if ($v) { return $v } }
  }
  return $default
}
$root = Get-EnvValue 'PC_SAUVEGARDES_DIR' (Join-Path $HOME 'pokebot-sauvegardes')
$piUser = Get-EnvValue 'PI_USER' 'pi'
$dest = Join-Path $root (Get-Date -Format 'yyyy-MM-dd_HH\hmm')
$log = Join-Path $root 'sauvegarde.log'
$ipFile = Join-Path $root 'derniere-ip.txt'
$alertChannel = Get-EnvValue 'PUBLIC_LINK_CHANNEL_ID' '' # salon Discord des messages du bot (lien public)
New-Item -ItemType Directory -Force $root | Out-Null

# Toutes les adresses utilisent la clé d'hôte connue de pokebot.local
$sshOpts = @('-i', $key, '-o', 'BatchMode=yes', '-o', 'ConnectTimeout=15', '-o', 'HostKeyAlias=pokebot.local')
$hosts = @('pokebot.local')
if (Test-Path $ipFile) { $hosts += (Get-Content $ipFile -TotalCount 1).Trim() }
$hosts += 'pokebot'
$hosts = $hosts | Where-Object { $_ } | Select-Object -Unique

function Send-Alert($msg) {
  try {
    [Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime] | Out-Null
    $xml = [Windows.UI.Notifications.ToastNotificationManager]::GetTemplateContent([Windows.UI.Notifications.ToastTemplateType]::ToastText02)
    $t = $xml.GetElementsByTagName('text')
    $t[0].AppendChild($xml.CreateTextNode('PokéBot : sauvegarde du Pi ratée')) | Out-Null
    $t[1].AppendChild($xml.CreateTextNode($msg)) | Out-Null
    $app = '{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\WindowsPowerShell\v1.0\powershell.exe'
    [Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier($app).Show([Windows.UI.Notifications.ToastNotification]::new($xml))
  } catch {}
  try {
    $token = (Get-Content $envFile | Where-Object { $_ -match '^DISCORD_TOKEN=' }) -replace '^DISCORD_TOKEN=', ''
    if ($token -and $alertChannel) {
      $body = @{ content = "⚠️ Sauvegarde du Pi vers le PC ratée : $msg" } | ConvertTo-Json -Compress
      Invoke-RestMethod -Method Post -Uri "https://discord.com/api/v10/channels/$alertChannel/messages" `
        -Headers @{ Authorization = "Bot $($token.Trim())" } -ContentType 'application/json; charset=utf-8' `
        -Body ([Text.Encoding]::UTF8.GetBytes($body)) -TimeoutSec 20 | Out-Null
    }
  } catch {}
}

function Save-FromPi($h) {
  $pi = "$piUser@$h"
  & $ssh @sshOpts $pi 'node ~/pokemon-bot/deploy/sauvegarde-db.js /tmp/pokebot-sauvegarde.db'
  if ($LASTEXITCODE -ne 0) { throw "copie de la base sur le Pi impossible via $h (code $LASTEXITCODE)" }
  New-Item -ItemType Directory -Force $dest | Out-Null
  & $scp @sshOpts -q "${pi}:/tmp/pokebot-sauvegarde.db" (Join-Path $dest 'prices.db')
  if ($LASTEXITCODE -ne 0) { throw "téléchargement de la base impossible via $h" }
  & $scp @sshOpts -q "${pi}:pokemon-bot/tracking.json" "${pi}:pokemon-bot/tasks.json" "${pi}:pokemon-bot/config.json" $dest
  & $ssh @sshOpts $pi 'rm -f /tmp/pokebot-sauvegarde.db'
  # Vérification : vraie base SQLite, pas vide
  $db = Get-Item (Join-Path $dest 'prices.db')
  $head = [Text.Encoding]::ASCII.GetString([IO.File]::ReadAllBytes($db.FullName)[0..14])
  if ($db.Length -lt 100KB -or $head -ne 'SQLite format 3') { throw "base copiée invalide ($($db.Length) octets)" }
}

$errors = @()
$ok = $false
for ($round = 1; $round -le 3 -and -not $ok; $round++) {
  foreach ($h in $hosts) {
    try { Save-FromPi $h; $ok = $true; $used = $h; break }
    catch { $errors += "essai $round : $($_.Exception.Message)" }
  }
  if (-not $ok -and $round -lt 3) { Start-Sleep -Seconds 60 }
}

if ($ok) {
  # On retient l'IP du Pi pour la prochaine fois (si pokebot.local ne répond plus)
  try {
    $ip = [Net.Dns]::GetHostAddresses('pokebot.local') | Where-Object AddressFamily -eq 'InterNetwork' | Select-Object -First 1
    if ($ip) { Set-Content $ipFile $ip.IPAddressToString }
  } catch {}
  # On garde les 30 sauvegardes les plus récentes
  Get-ChildItem $root -Directory | Sort-Object Name -Descending | Select-Object -Skip 30 | Remove-Item -Recurse -Force
  $mo = [math]::Round((Get-Item (Join-Path $dest 'prices.db')).Length / 1MB, 1)
  $note = if ($errors) { " (après $($errors.Count) échec(s))" } else { '' }
  Add-Content $log "$(Get-Date -Format 'yyyy-MM-dd HH:mm') OK -> $dest via $used, $mo Mo$note"
  exit 0
} else {
  $last = $errors[-1]
  Add-Content $log "$(Get-Date -Format 'yyyy-MM-dd HH:mm') ÉCHEC après 3 essais : $last"
  if ((Test-Path $dest) -and -not (Get-ChildItem $dest)) { Remove-Item $dest -Force }
  Send-Alert $last
  exit 1
}
