# -- Mise a jour de PokeBot sur le PC Windows depuis GitHub (equivalent de deploy/mettre-a-jour.sh) --
#   powershell -ExecutionPolicy Bypass -File C:\pokebot\deploy\windows\mettre-a-jour.ps1
# 1. Montre les changements arrives sur GitHub (branche main).
# 2. Fait une sauvegarde de la base si la derniere a plus de 24 h.
# 3. Telecharge le code, reinstalle les modules si package-lock.json a change, verifie le code
#    (node --check) ; en cas d'erreur, revient a la version d'avant.
# 4. Redemarre PokeBot si besoin (pas pour public/ ou la doc seuls), puis verifie le site.
# Les donnees (.env, prices.db, tracking.json...) ne sont jamais touchees : elles ne sont pas sur GitHub.
$ErrorActionPreference = 'Continue'
$AppDir = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
Set-Location $AppDir
$Ctl = 'http://127.0.0.1:3334'
function Fin($code) { exit $code }

if (-not (Test-Path .git)) { Write-Host 'Ce dossier n est pas une copie git de GitHub.' -ForegroundColor Red; Fin 1 }
$modifs = & git status --porcelain --untracked-files=no
if ($modifs) {
  Write-Host 'Des fichiers de code ont ete modifies sur ce PC (ils seraient perdus) :' -ForegroundColor Red
  $modifs | ForEach-Object { Write-Host "   $_" }
  Write-Host '   Pour les remplacer par la version GitHub : git checkout -- <fichier>   (puis relancer)'
  Fin 1
}

Write-Host 'Recherche des nouveautes sur GitHub...'
& git fetch -q origin main
if ($LASTEXITCODE -ne 0) { Write-Host 'GitHub injoignable (internet ?).' -ForegroundColor Red; Fin 1 }
$avant = (& git rev-parse HEAD).Trim()
if ($avant -eq (& git rev-parse origin/main).Trim()) { Write-Host "Deja a jour ($(& git log -1 --format='%h, %s'))" -ForegroundColor Green; Fin 0 }
Write-Host 'Nouveautes :'
& git log --format='   %h %ad  %s' --date=format:'%d/%m %H:%M' HEAD..origin/main
$fichiers = @(& git diff --name-only HEAD origin/main)
Write-Host "   Fichiers : $($fichiers -join ' ')"

# Sauvegarde de moins de 24 h
$age = 9999
try {
  $j = Get-Content sauvegarde-etat.json -Raw -Encoding UTF8 | ConvertFrom-Json
  if ($j.derniere_copie_usb) { $age = [int]((Get-Date) - [datetime]$j.derniere_copie_usb.date).TotalHours }
} catch {}
if ($age -ge 24) {
  Write-Host "Derniere sauvegarde : il y a $age h. Copie de la base..."
  & node deploy\sauvegarde-quotidienne.js
  if ($LASTEXITCODE -ne 0) { Write-Host 'Sauvegarde ratee. Le code peut toujours revenir en arriere, pas la base.' -ForegroundColor Yellow }
}

& git merge -q --ff-only origin/main
if ($LASTEXITCODE -ne 0) { Write-Host 'Mise a jour impossible (git merge).' -ForegroundColor Red; Fin 1 }
$apres = (& git rev-parse HEAD).Trim()

& git diff --quiet $avant $apres -- package.json package-lock.json
if ($LASTEXITCODE -ne 0) {
  Write-Host 'Modules npm a mettre a jour : arret de PokeBot le temps de les installer...'
  $tournait = $false
  try { $null = Invoke-RestMethod -Uri "$Ctl/etat" -TimeoutSec 3; $tournait = $true; Invoke-RestMethod -Method Post -Uri "$Ctl/arreter" -TimeoutSec 5 | Out-Null; Start-Sleep -Seconds 15 } catch {}
  & npm ci --omit=dev
  if ($LASTEXITCODE -ne 0) {
    Write-Host 'npm ci a echoue : retour a la version d avant.' -ForegroundColor Red
    & git reset -q --hard $avant
    & npm ci --omit=dev
    if ($tournait) { Start-ScheduledTask -TaskName 'PokeBot' }
    Fin 1
  }
  cmd /c "node -e `"require('sqlite3')`" >nul 2>&1"
  if ($LASTEXITCODE -ne 0) { & npm rebuild sqlite3 }
  if ($tournait) { Start-ScheduledTask -TaskName 'PokeBot' }
}

$scripts = @(Get-ChildItem *.js) + @(Get-ChildItem deploy\*.js) + @(Get-ChildItem deploy\windows\*.js -ErrorAction SilentlyContinue)
foreach ($f in $scripts) {
  & node --check $f.FullName
  if ($LASTEXITCODE -ne 0) {
    Write-Host "Erreur dans $($f.Name) : retour a la version d avant ($($avant.Substring(0,7)))." -ForegroundColor Red
    & git reset -q --hard $avant
    Fin 1
  }
}
Write-Host "Code a jour et verifie ($($apres.Substring(0,7)))" -ForegroundColor Green
Write-Host "Retour arriere si besoin : git -C $AppDir reset --hard $($avant.Substring(0,7))  puis  pokebot.ps1 redemarrer"

$autres = @(& git diff --name-only $avant $apres | Where-Object { $_ -notmatch '^(public/|docs/)' -and $_ -notmatch '\.md$' })
if ($autres.Count -eq 0) {
  Write-Host 'Seuls des fichiers du site (public/) ou de la doc ont change : pas besoin de redemarrer. Recharge la page (Ctrl+F5).'
  & node deploy\verifier-site.js --sans-discord --attente=30
  Fin 0
}
$rep = Read-Host 'Redemarrer PokeBot maintenant ? [o/N]'
if ($rep -match '^[oOyY]') {
  try { Invoke-RestMethod -Method Post -Uri "$Ctl/redemarrer" -TimeoutSec 5 | Out-Null } catch { Start-ScheduledTask -TaskName 'PokeBot' }
  Write-Host 'Redemarrage... puis verification du site (jusqu a 4 min)'
  Start-Sleep -Seconds 10
  & node deploy\verifier-site.js --sans-discord
  if ($LASTEXITCODE -ne 0) { Write-Host 'Probleme detecte (details au-dessus). Retour arriere possible : voir la ligne Retour arriere.' -ForegroundColor Red }
} else {
  Write-Host 'A faire quand tu veux : pokebot.ps1 redemarrer'
}
