# -- Importer les donnees du Pi (ou d'une sauvegarde) sur le PC Windows (dec. 2026) --
#   cd C:\pokebot
#   powershell -ExecutionPolicy Bypass -File deploy\windows\importer-donnees.ps1 -Source <chemin>
# <chemin> peut etre :
#   - l'archive faite sur le Pi par deploy/migration-pi.sh (pokebot-migration-AAAAMMJJ-HHMM.tar.gz) :
#     base + .env + session eBay + reglages + temoins, TOUT ce qu'il faut ;
#   - un dossier de sauvegarde de la cle USB du Pi (E:\pokebot\AAAA-MM-JJ, avec prices.db.gz) ou du PC
#     (F:\Bot pokemon\sauvegardes-pi\AAAA-MM-JJ_HHhMM, avec prices.db) : base + tracking/tasks/config
#     seulement ; le .env et ebay-cookies.json sont alors a recopier a part (le script dit d'ou).
# Les donnees deja presentes sont deplacees dans backup\avant-import-AAAAMMJJ-HHMM (rien n'est efface).
param([Parameter(Mandatory = $true)][string]$Source)
$ErrorActionPreference = 'Stop'
$AppDir = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
Set-Location $AppDir
function Ok($t) { Write-Host "   OK  $t" -ForegroundColor Green }
function Attention($t) { Write-Host "   /!\ $t" -ForegroundColor Yellow }
function Stop-Erreur($t) { Write-Host "   ERREUR : $t" -ForegroundColor Red; exit 1 }

if (-not (Test-Path $Source)) { Stop-Erreur "introuvable : $Source" }
try { $null = Invoke-RestMethod -Uri 'http://127.0.0.1:3334/etat' -TimeoutSec 3; Stop-Erreur 'PokeBot tourne sur ce PC : arrete-le d abord (pokebot.ps1 arreter).' } catch {}
if (-not (Test-Path (Join-Path $AppDir 'node_modules\sqlite3'))) { Stop-Erreur 'modules npm absents : lance d abord installer-windows.ps1 (guide, etape 3).' }

$stamp = Get-Date -Format 'yyyyMMdd-HHmm'
$src = (Resolve-Path $Source).Path
$tmp = $null
if ((Get-Item $src).PSIsContainer) {
  $dir = $src
} elseif ($src -match '\.tar\.gz$|\.tgz$') {
  $tmp = Join-Path $env:TEMP "pokebot-import-$stamp"
  New-Item -ItemType Directory -Force $tmp | Out-Null
  Write-Host "Decompression de l'archive..."
  & "$env:SystemRoot\System32\tar.exe" -xzf $src -C $tmp
  if ($LASTEXITCODE -ne 0) { Stop-Erreur 'archive illisible (copie incomplete ?). Recopie-la depuis le Pi.' }
  $dir = $tmp
} else { Stop-Erreur 'donne une archive .tar.gz ou un dossier de sauvegarde.' }

$hasDb = (Test-Path (Join-Path $dir 'prices.db')) -or (Test-Path (Join-Path $dir 'prices.db.gz'))
if (-not $hasDb) { Stop-Erreur "pas de prices.db ni prices.db.gz dans $dir" }

# Fichiers suivis par GitHub : jamais ecrases par un import (le code vient de GitHub)
$tracked = @{}
& git -C $AppDir ls-files | ForEach-Object { $tracked[$_.ToLower()] = $true }

# 1. Mise de cote de ce qui serait remplace
$bak = Join-Path $AppDir "backup\avant-import-$stamp"
$aImporter = Get-ChildItem $dir -File -Force | Where-Object { $_.Name -notin @('prices.db.gz', 'MIGRATION-INFO.txt') -and -not $tracked.ContainsKey($_.Name.ToLower()) }
$aDeplacer = @($aImporter | ForEach-Object { $_.Name }) + @('prices.db', 'prices.db-wal', 'prices.db-shm', 'sessions.db-wal', 'sessions.db-shm') | Select-Object -Unique
$moved = 0
foreach ($n in $aDeplacer) {
  $p = Join-Path $AppDir $n
  if (Test-Path $p) { New-Item -ItemType Directory -Force $bak | Out-Null; Move-Item $p (Join-Path $bak $n) -Force; $moved++ }
}
if ($moved) { Ok "$moved fichier(s) deja presents mis de cote dans $bak" }

# 2. Copie
foreach ($f in $aImporter) { Copy-Item $f.FullName (Join-Path $AppDir $f.Name) -Force }
$gz = Join-Path $dir 'prices.db.gz'
if ((Test-Path $gz) -and -not (Test-Path (Join-Path $dir 'prices.db'))) {
  Write-Host 'Decompression de prices.db.gz...'
  $in = [IO.File]::OpenRead($gz)
  $out = [IO.File]::Create((Join-Path $AppDir 'prices.db'))
  try { $z = New-Object IO.Compression.GZipStream($in, [IO.Compression.CompressionMode]::Decompress); $z.CopyTo($out) }
  finally { if ($z) { $z.Dispose() }; $out.Dispose(); $in.Dispose() }
}
Ok "$($aImporter.Count) fichier(s) copies dans $AppDir"
# 3. Controle de la base
Write-Host 'Controle de la base (1 a 2 min)...'
& node deploy\verifier-base.js prices.db
if ($LASTEXITCODE -ne 0) { Stop-Erreur 'la base importee est abimee : prends une autre sauvegarde (ou refais l export sur le Pi).' }

# 4. Ce qui manque encore
$manque = @()
if (-not (Test-Path (Join-Path $AppDir '.env'))) { $manque += '.env (secrets : sur le Pi ~/pokemon-bot/.env, ou sur l''ancien PC F:\Bot pokemon\pokemon-bot-TOUT\pokemon-bot-TOUT\pokemon-bot\.env)' }
if (-not (Test-Path (Join-Path $AppDir 'ebay-cookies.json'))) { $manque += 'ebay-cookies.json (session eBay : meme endroits que le .env, sinon node login-ebay.js sur ce PC)' }
if (-not (Test-Path (Join-Path $AppDir 'sessions.db'))) { $manque += 'sessions.db (facultatif : sans lui, il faut juste se reconnecter au site)' }
foreach ($m in $manque) { Attention "manque $m" }
if (Test-Path (Join-Path $dir 'MIGRATION-INFO.txt')) { Write-Host ''; Get-Content (Join-Path $dir 'MIGRATION-INFO.txt') -Encoding UTF8 | ForEach-Object { Write-Host "   $_" } }
if ($tmp) { Remove-Item $tmp -Recurse -Force -ErrorAction SilentlyContinue }
Write-Host ''
Write-Host 'Import termine. Suite : powershell -ExecutionPolicy Bypass -File deploy\windows\installer-windows.ps1 (il demarre PokeBot).' -ForegroundColor Cyan
