# -- Installation de PokeBot sur un PC Windows qui reste allume (dec. 2026) --
# Remplace deploy/install-pi.sh + les services systemd du Raspberry Pi.
# A lancer dans PowerShell OUVERT EN ADMINISTRATEUR, depuis le dossier du site :
#   cd C:\pokebot
#   powershell -ExecutionPolicy Bypass -File deploy\windows\installer-windows.ps1
# Options :
#   -DossierSauvegarde E:\PokeBot   dossier des sauvegardes de 5h30 (defaut : OneDrive s'il existe,
#                                   sinon C:\PokeBot-sauvegardes)
#   -Session                        si la tache "au demarrage" ne marche pas sur ce PC : lance
#                                   PokeBot a l'ouverture de session (avec connexion automatique)
# Ce que fait le script (on peut le relancer sans risque) :
#  1. verifie Node.js et Git ;
#  2. installe les modules npm et verifie sqlite3 et sharp (piege npm 12 deja vu sur le Pi) ;
#  3. regle l'alimentation : jamais de mise en veille sur secteur ni sur batterie, rien a la
#     fermeture du capot ;
#  4. ouvre le port 3333 sur le reseau prive (acces depuis la maison : http://NOM-DU-PC:3333) ;
#  5. cree les taches planifiees "PokeBot" (au demarrage de Windows, relance si plantage) et
#     "PokeBot - sauvegarde" (chaque jour a 5h30) ;
#  6. demarre PokeBot si la base et le .env sont deja la (sinon : importer d'abord).
param(
  [string]$DossierSauvegarde = '',
  [switch]$Session
)
$ErrorActionPreference = 'Stop'
$AppDir = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
Set-Location $AppDir
function Etape($t) { Write-Host ''; Write-Host "== $t" -ForegroundColor Cyan }
function Ok($t) { Write-Host "   OK  $t" -ForegroundColor Green }
function Attention($t) { Write-Host "   /!\ $t" -ForegroundColor Yellow }
function Stop-Erreur($t) { Write-Host "   ERREUR : $t" -ForegroundColor Red; exit 1 }
# Teste un module sans laisser PowerShell 5 transformer le texte d'erreur de node en erreur bloquante
function Test-Module($name) { cmd /c "node -e `"require('$name')`" >nul 2>&1"; return ($LASTEXITCODE -eq 0) }

Write-Host "PokeBot - installation sur ce PC ($AppDir)"

$admin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $admin) { Stop-Erreur "ouvre PowerShell en administrateur (clic droit sur PowerShell > Executer en tant qu'administrateur), puis relance." }
if ($AppDir -match 'OneDrive') { Stop-Erreur "le site est dans OneDrive : OneDrive abime une base SQLite ouverte. Mets-le dans C:\pokebot." }

# ---------------------------------------------------------------------------------------
Etape '1/6 Node.js et Git'
$node = Get-Command node -ErrorAction SilentlyContinue
$git = Get-Command git -ErrorAction SilentlyContinue
if (-not $node -or -not $git) {
  Attention 'Node.js ou Git manque. Installation avec winget...'
  if (-not $node) { winget install --id OpenJS.NodeJS.LTS -e --accept-source-agreements --accept-package-agreements }
  if (-not $git) { winget install --id Git.Git -e --accept-source-agreements --accept-package-agreements }
  Stop-Erreur 'ferme cette fenetre PowerShell, rouvre-la en administrateur et relance le script (pour que Windows trouve node et git).'
}
$nodeMajor = [int]((& node -p 'process.versions.node.split(".")[0]').Trim())
if ($nodeMajor -lt 22) { Stop-Erreur "Node.js $nodeMajor trop ancien (22 minimum). winget upgrade OpenJS.NodeJS.LTS puis relance." }
$nodeExe = (Get-Command node).Source
Ok "Node $(& node -v) ($nodeExe), npm $(& npm -v), $(& git --version)"

# ---------------------------------------------------------------------------------------
Etape '2/6 Modules npm (quelques minutes)'
$running = $false
try { $null = Invoke-RestMethod -Uri 'http://127.0.0.1:3334/etat' -TimeoutSec 3; $running = $true } catch {}
if ($running) {
  Attention 'PokeBot tourne deja : arret le temps de reinstaller les modules...'
  try { Invoke-RestMethod -Method Post -Uri 'http://127.0.0.1:3334/arreter' -TimeoutSec 5 | Out-Null } catch {}
  Start-Sleep -Seconds 15
}
if (Test-Path node_modules) { Remove-Item node_modules -Recurse -Force }
# Le Chrome de Puppeteer est telecharge (dans %USERPROFILE%\.cache\puppeteer) : c'est celui que
# server.js prend en premier. A defaut, il utilise Chrome ou Edge installes sur le PC.
& npm ci --omit=dev
if ($LASTEXITCODE -ne 0) { Stop-Erreur 'npm ci a echoue (lis les lignes rouges au-dessus).' }
if (-not (Test-Module 'sqlite3')) {
  Attention 'sqlite3 installe sans sa partie compilee (scripts bloques par npm) : reconstruction...'
  & npm rebuild sqlite3
  if (-not (Test-Module 'sqlite3')) { Stop-Erreur "sqlite3 ne se charge toujours pas. Essaie : npm install-scripts approve sqlite3 ; npm rebuild sqlite3" }
}
if (-not (Test-Module 'sharp')) {
  & npm rebuild sharp
  if (-not (Test-Module 'sharp')) { Stop-Erreur 'sharp ne se charge pas (npm rebuild sharp a echoue).' }
}
Ok 'modules installes, sqlite3 et sharp se chargent'

# ---------------------------------------------------------------------------------------
Etape '3/6 Alimentation : jamais de veille'
# Le site doit tourner 24 h/24 : pas de veille ni d'hibernation (secteur ET batterie : en cas de
# coupure de courant, la batterie sert d'onduleur), rien quand on ferme le capot.
# L'ecran peut s'eteindre (10 min), ca n'arrete rien.
powercfg /change standby-timeout-ac 0
powercfg /change standby-timeout-dc 0
powercfg /change hibernate-timeout-ac 0
powercfg /change hibernate-timeout-dc 0
powercfg /change monitor-timeout-ac 10
powercfg /setacvalueindex SCHEME_CURRENT SUB_BUTTONS LIDACTION 0
powercfg /setdcvalueindex SCHEME_CURRENT SUB_BUTTONS LIDACTION 0
powercfg /setactive SCHEME_CURRENT
Ok 'veille et hibernation desactivees, capot ferme = rien'

# ---------------------------------------------------------------------------------------
Etape '4/6 Pare-feu (acces depuis la maison)'
if (-not (Get-NetFirewallRule -DisplayName 'PokeBot 3333' -ErrorAction SilentlyContinue)) {
  New-NetFirewallRule -DisplayName 'PokeBot 3333' -Direction Inbound -Protocol TCP -LocalPort 3333 -Action Allow -Profile Private | Out-Null
}
Ok "port 3333 ouvert sur le reseau prive : http://$($env:COMPUTERNAME):3333 depuis la maison"

# ---------------------------------------------------------------------------------------
Etape '5/6 Reglages .env et taches planifiees'
$envFile = Join-Path $AppDir '.env'
$hasEnv = Test-Path $envFile
$hasDb = Test-Path (Join-Path $AppDir 'prices.db')
if ($hasEnv) {
  if (-not $DossierSauvegarde) {
    $cur = Get-Content $envFile | Where-Object { $_ -match '^POKEBOT_USB_DIR=.+' } | Select-Object -First 1
    if ($cur) { $DossierSauvegarde = ($cur -replace '^POKEBOT_USB_DIR=', '').Trim() }
    elseif ($env:OneDrive) { $DossierSauvegarde = Join-Path $env:OneDrive 'PokeBot-sauvegardes' }
    else { $DossierSauvegarde = 'C:\PokeBot-sauvegardes' }
  }
  New-Item -ItemType Directory -Force $DossierSauvegarde | Out-Null
  # .env en UTF-8 SANS BOM (sinon la premiere variable n'est plus lue)
  $lines = @(Get-Content $envFile -Encoding UTF8 | Where-Object { $_ -notmatch '^POKEBOT_USB_DIR=' -and $_ -notmatch '^CHROME_PATH=/usr/' })
  $lines += "POKEBOT_USB_DIR=$DossierSauvegarde"
  [IO.File]::WriteAllLines($envFile, [string[]]$lines, (New-Object Text.UTF8Encoding($false)))
  Ok "sauvegardes de 5h30 dans $DossierSauvegarde\pokebot (POKEBOT_USB_DIR dans .env)"
  if ($DossierSauvegarde -like 'C:\*' -and $DossierSauvegarde -notmatch 'OneDrive') {
    Attention 'ce dossier est sur le meme disque que le site : il protege d une base abimee, pas d une panne du disque. Mieux : une cle USB ou OneDrive (relance avec -DossierSauvegarde E:\PokeBot).'
  }
} else {
  Attention ".env absent : importe d'abord les donnees du Pi (guide, etape 4), puis relance ce script."
}

$user = "$env:USERDOMAIN\$env:USERNAME"
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable `
  -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -MultipleInstances IgnoreNew
if ($Session) {
  # Plan B : a l'ouverture de session (il faut alors la connexion automatique de Windows, voir le guide)
  $trigger = New-ScheduledTaskTrigger -AtLogOn -User $user
  $principal = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited
} else {
  # Au demarrage de Windows, sans ouvrir de session, sans mot de passe enregistre (S4U)
  $trigger = New-ScheduledTaskTrigger -AtStartup
  $trigger.Delay = 'PT30S'
  $principal = New-ScheduledTaskPrincipal -UserId $user -LogonType S4U -RunLevel Limited
}
$action = New-ScheduledTaskAction -Execute $nodeExe -Argument "`"$AppDir\deploy\windows\superviseur.js`"" -WorkingDirectory $AppDir
Register-ScheduledTask -TaskName 'PokeBot' -Description 'Site PokeBot + bot Discord (deploy\windows\superviseur.js)' `
  -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Force | Out-Null
Ok "tache 'PokeBot' : $(if ($Session) { "a l'ouverture de session de $user" } else { 'au demarrage de Windows' }), relancee si besoin"

$bSettings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -ExecutionTimeLimit (New-TimeSpan -Hours 1)
$bAction = New-ScheduledTaskAction -Execute $nodeExe -Argument "`"$AppDir\deploy\sauvegarde-quotidienne.js`"" -WorkingDirectory $AppDir
$bTrigger = New-ScheduledTaskTrigger -Daily -At '05:30'
$bPrincipal = New-ScheduledTaskPrincipal -UserId $user -LogonType S4U -RunLevel Limited
Register-ScheduledTask -TaskName 'PokeBot - sauvegarde' -Description 'Copie de prices.db chaque jour a 5h30 (deploy\sauvegarde-quotidienne.js)' `
  -Action $bAction -Trigger $bTrigger -Principal $bPrincipal -Settings $bSettings -Force | Out-Null
Ok "tache 'PokeBot - sauvegarde' : chaque jour a 5h30 (rattrapee au reveil si le PC etait eteint)"

# ---------------------------------------------------------------------------------------
Etape '6/6 Demarrage'
if (-not ($hasEnv -and $hasDb)) {
  Attention "prices.db ou .env manquant : PokeBot n'est PAS demarre. Suite : importer les donnees (guide, etape 4), puis relancer ce script."
  exit 0
}
Start-ScheduledTask -TaskName 'PokeBot'
Write-Host '   Demarrage (jusqu a 1 min)...'
$code = 0
for ($i = 0; $i -lt 30; $i++) {
  Start-Sleep -Seconds 3
  try { $code = (Invoke-WebRequest -Uri 'http://127.0.0.1:3333/' -UseBasicParsing -TimeoutSec 5).StatusCode; if ($code -eq 200) { break } } catch {}
}
if ($code -eq 200) { Ok 'site local : http://127.0.0.1:3333 repond' }
else { Attention "le site ne repond pas encore. Journal : powershell -ExecutionPolicy Bypass -File deploy\windows\pokebot.ps1 journal" }
Write-Host ''
Write-Host 'Termine. Commandes utiles : powershell -ExecutionPolicy Bypass -File deploy\windows\pokebot.ps1 etat|journal|redemarrer|arreter|demarrer'
