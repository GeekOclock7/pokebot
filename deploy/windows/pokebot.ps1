# -- Commandes de tous les jours pour PokeBot sur le PC Windows (dec. 2026) --
#   powershell -ExecutionPolicy Bypass -File C:\pokebot\deploy\windows\pokebot.ps1 <commande>
# Commandes :
#   etat        le site tourne-t-il ? depuis quand ? derniere sauvegarde ?
#   journal     suit le journal en direct (Ctrl+C pour quitter)   [equivalent de journalctl -u pokebot -f]
#   redemarrer  arret propre puis relance                          [sudo systemctl restart pokebot]
#   arreter     arret propre, PokeBot reste arrete                 [sudo systemctl stop pokebot]
#   demarrer    relance PokeBot (tache planifiee "PokeBot")        [sudo systemctl start pokebot]
#   sauvegarder copie de la base tout de suite (comme celle de 5h30)
param([Parameter(Position = 0)][string]$Commande = 'etat')
$ErrorActionPreference = 'Continue'
$AppDir = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$Ctl = 'http://127.0.0.1:3334'

function Get-Etat { try { return Invoke-RestMethod -Uri "$Ctl/etat" -TimeoutSec 3 } catch { return $null } }
function Test-Site { try { return (Invoke-WebRequest -Uri 'http://127.0.0.1:3333/' -UseBasicParsing -TimeoutSec 10).StatusCode -eq 200 } catch { return $false } }

switch ($Commande) {
  'etat' {
    $e = Get-Etat
    if ($e -and $e.en_marche) { Write-Host "PokeBot tourne (processus $($e.pid), depuis $($e.depuis))" -ForegroundColor Green }
    elseif ($e) { Write-Host 'Le superviseur tourne mais PokeBot est arrete (relance en cours ?)' -ForegroundColor Yellow }
    else { Write-Host 'PokeBot est arrete. Lancer : pokebot.ps1 demarrer' -ForegroundColor Red }
    Write-Host "Site local : $(if (Test-Site) { 'repond (http://127.0.0.1:3333)' } else { 'ne repond pas' })"
    $t = Get-ScheduledTask -TaskName 'PokeBot' -ErrorAction SilentlyContinue
    if ($t) { Write-Host "Tache planifiee 'PokeBot' : $($t.State)" } else { Write-Host "Tache planifiee 'PokeBot' absente : lancer installer-windows.ps1" -ForegroundColor Yellow }
    $cf = Get-Service -Name cloudflared -ErrorAction SilentlyContinue
    if ($cf) { Write-Host "Tunnel Cloudflare (service cloudflared) : $($cf.Status)" } else { Write-Host 'Tunnel Cloudflare : service cloudflared absent (voir le guide, etape 6)' -ForegroundColor Yellow }
    $s = Join-Path $AppDir 'sauvegarde-etat.json'
    if (Test-Path $s) {
      $j = Get-Content $s -Raw -Encoding UTF8 | ConvertFrom-Json
      if ($j.derniere_copie_usb) { Write-Host "Derniere sauvegarde : $($j.derniere_copie_usb.date) ($($j.derniere_copie_usb.taille_mo) Mo) -> $($j.derniere_copie_usb.fichier)" }
      if ($j.erreur) { Write-Host "Erreur de la derniere sauvegarde : $($j.erreur)" -ForegroundColor Yellow }
    }
    try { Write-Host "Code : $(& git -C $AppDir log -1 --format='%h %ad %s' --date=format:'%d/%m %H:%M')" } catch {}
  }
  'journal' {
    $f = Get-ChildItem (Join-Path $AppDir 'logs') -Filter 'pokebot-*.log' -ErrorAction SilentlyContinue | Sort-Object Name | Select-Object -Last 1
    if (-not $f) { Write-Host 'Pas encore de journal (logs\).'; break }
    Write-Host "Journal $($f.FullName) (Ctrl+C pour quitter)"
    Get-Content $f.FullName -Tail 60 -Wait -Encoding UTF8
  }
  'redemarrer' {
    if (Get-Etat) {
      Invoke-RestMethod -Method Post -Uri "$Ctl/redemarrer" -TimeoutSec 5 | Out-Null
      Write-Host 'Redemarrage demande (arret propre, puis relance)...'
    } else {
      Start-ScheduledTask -TaskName 'PokeBot'
      Write-Host 'PokeBot etait arrete : demarrage...'
    }
    Start-Sleep -Seconds 8
    for ($i = 0; $i -lt 20 -and -not (Test-Site); $i++) { Start-Sleep -Seconds 3 }
    if (Test-Site) { Write-Host 'Site local OK' -ForegroundColor Green } else { Write-Host 'Le site ne repond pas encore : pokebot.ps1 journal' -ForegroundColor Yellow }
  }
  'arreter' {
    if (-not (Get-Etat)) { Write-Host 'PokeBot est deja arrete.'; break }
    Invoke-RestMethod -Method Post -Uri "$Ctl/arreter" -TimeoutSec 5 | Out-Null
    Write-Host 'Arret propre demande...'
    for ($i = 0; $i -lt 20 -and (Get-Etat); $i++) { Start-Sleep -Seconds 2 }
    if (Get-Etat) { Write-Host "Toujours en marche apres 40 s. Forcer : Stop-ScheduledTask -TaskName PokeBot" -ForegroundColor Yellow }
    else { Write-Host 'PokeBot arrete.' -ForegroundColor Green }
  }
  'demarrer' {
    if (Get-Etat) { Write-Host 'PokeBot tourne deja.'; break }
    Start-ScheduledTask -TaskName 'PokeBot'
    Write-Host 'Demarrage...'
    for ($i = 0; $i -lt 25 -and -not (Test-Site); $i++) { Start-Sleep -Seconds 3 }
    if (Test-Site) { Write-Host 'Site local OK' -ForegroundColor Green } else { Write-Host 'Le site ne repond pas encore : pokebot.ps1 journal' -ForegroundColor Yellow }
  }
  'sauvegarder' {
    Push-Location $AppDir
    & node deploy\sauvegarde-quotidienne.js
    Pop-Location
  }
  default { Write-Host 'Commandes : etat, journal, redemarrer, arreter, demarrer, sauvegarder' }
}
