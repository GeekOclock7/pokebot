# -- Preparer Windows pour faire tourner PokeBot dans Debian (WSL2), sur le PC portable (dec. 2026) --
# A lancer dans PowerShell OUVERT EN ADMINISTRATEUR, APRES avoir installe Debian (wsl --install -d Debian) :
#   powershell -ExecutionPolicy Bypass -File $env:TEMP\preparer-windows.ps1
# Options :
#   -Session    plan B si le demarrage automatique ne marche pas sans ouvrir de session : lance Debian
#               a l'ouverture de session (avec la connexion automatique de Windows, voir le guide)
#   -Distro X   nom de la distribution (defaut : Debian)
# Ce que fait le script (on peut le relancer sans risque) :
#  1. verifie que WSL 2 et Debian sont installes ;
#  2. ecrit %UserProfile%\.wslconfig : memoire et processeurs limites pour Debian (le reste pour
#     Windows et tes autres projets), Debian jamais arretee faute d'activite, reseau "miroir"
#     (le site est joignable depuis la maison : http://NOM-DU-PC:3333) ;
#  3. active systemd dans Debian (les services demarrent tout seuls, comme sur le Pi) ;
#  4. regle l'alimentation : jamais de veille, rien a la fermeture du capot ;
#  5. ouvre le port 3333 sur le reseau prive ;
#  6. cree la tache planifiee "PokeBot WSL" qui demarre Debian (donc PokeBot) avec Windows.
param(
  [switch]$Session,
  [string]$Distro = 'Debian'
)
$ErrorActionPreference = 'Stop'
$env:WSL_UTF8 = '1' # sorties de wsl.exe lisibles (sinon UTF-16)
function Etape($t) { Write-Host ''; Write-Host "== $t" -ForegroundColor Cyan }
function Ok($t) { Write-Host "   OK  $t" -ForegroundColor Green }
function Attention($t) { Write-Host "   /!\ $t" -ForegroundColor Yellow }
function Stop-Erreur($t) { Write-Host "   ERREUR : $t" -ForegroundColor Red; exit 1 }

$admin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $admin) { Stop-Erreur "ouvre PowerShell en administrateur (clic droit sur PowerShell > Executer en tant qu'administrateur), puis relance." }

# ---------------------------------------------------------------------------------------
Etape '1/6 WSL et Debian'
$wsl = Get-Command wsl.exe -ErrorAction SilentlyContinue
if (-not $wsl) { Stop-Erreur "WSL n'est pas installe. Lance d'abord : wsl --install -d $Distro  (puis redemarre le PC)." }
$distros = @(& wsl.exe --list --quiet 2>$null | ForEach-Object { $_.Trim() } | Where-Object { $_ })
if ($distros -notcontains $Distro) { Stop-Erreur "$Distro n'est pas installe dans WSL. Lance : wsl --install -d $Distro  (puis redemarre le PC si on te le demande, et cree ton utilisateur Debian)." }
$ver = (& wsl.exe --list --verbose 2>$null | Where-Object { $_ -match "\b$Distro\b" }) -replace '\s+', ' '
if ($ver -notmatch ' 2\s*$') {
  Attention "$Distro tourne en WSL 1 : passage en WSL 2..."
  & wsl.exe --set-version $Distro 2
}
Ok "$Distro installe en WSL 2 ($((& wsl.exe --version 2>$null | Select-Object -First 1)))"

# ---------------------------------------------------------------------------------------
Etape '2/6 Ressources de Debian (.wslconfig)'
$ramGo = [math]::Round((Get-CimInstance Win32_ComputerSystem).TotalPhysicalMemory / 1GB)
$cpus = [Environment]::ProcessorCount
# PokeBot a besoin d'environ 1 a 1,5 Go (Node + Chromium) ; on lui laisse de la marge sans priver Windows.
$memGo = if ($ramGo -le 8) { 3 } elseif ($ramGo -le 16) { 4 } else { 6 }
$proc = [math]::Max(2, [math]::Min(4, [math]::Floor($cpus / 2)))
$build = [Environment]::OSVersion.Version.Build
$mirrored = $build -ge 22621 # reseau miroir : Windows 11 22H2 et plus
$cfg = Join-Path $env:USERPROFILE '.wslconfig'
if (Test-Path $cfg) {
  $bak = "$cfg.avant-pokebot-$(Get-Date -Format 'yyyyMMdd-HHmm')"
  Copy-Item $cfg $bak
  Attention "un .wslconfig existait : copie gardee dans $bak"
}
$lines = @(
  '# Reglages de WSL pour PokeBot (deploy/wsl/preparer-windows.ps1). Modifiable a la main ;',
  '# prise en compte apres "wsl --shutdown". Doc : https://learn.microsoft.com/windows/wsl/wsl-config',
  '[wsl2]',
  "# Memoire et processeurs maximum pour Debian (PC : $ramGo Go, $cpus processeurs logiques)",
  "memory=${memGo}GB",
  "processors=$proc",
  'swap=2GB'
)
if ($mirrored) { $lines += '# Reseau miroir : Debian a la meme adresse que Windows, le site est joignable depuis la maison'; $lines += 'networkingMode=mirrored' }
$lines += @(
  '',
  '[general]',
  '# Ne jamais arreter Debian faute d activite (sinon PokeBot s arreterait apres 15 s)',
  'instanceIdleTimeout=-1',
  '',
  '[experimental]',
  '# Rend peu a peu a Windows la memoire que Debian n utilise plus',
  'autoMemoryReclaim=gradual'
)
[IO.File]::WriteAllLines($cfg, [string[]]$lines, (New-Object Text.UTF8Encoding($false)))
Ok "Debian limitee a $memGo Go de memoire et $proc processeurs (sur $ramGo Go / $cpus), le reste pour Windows"
if (-not $mirrored) { Attention "Windows 10 ou 11 ancien : pas de reseau miroir. Le site marche sur ce PC et via internet, mais pas depuis les autres appareils de la maison." }

# ---------------------------------------------------------------------------------------
Etape '3/6 systemd dans Debian'
& wsl.exe -d $Distro -u root -- sh -c "grep -qs '^systemd=true' /etc/wsl.conf || printf '[boot]\nsystemd=true\n' >> /etc/wsl.conf; grep -c '^systemd=true' /etc/wsl.conf"
if ($LASTEXITCODE -ne 0) { Stop-Erreur "impossible d'ecrire /etc/wsl.conf dans $Distro." }
Ok 'systemd active (pris en compte au prochain demarrage de Debian)'

# ---------------------------------------------------------------------------------------
Etape '4/6 Alimentation : jamais de veille'
powercfg /change standby-timeout-ac 0
powercfg /change standby-timeout-dc 0
powercfg /change hibernate-timeout-ac 0
powercfg /change hibernate-timeout-dc 0
powercfg /change monitor-timeout-ac 10
powercfg /setacvalueindex SCHEME_CURRENT SUB_BUTTONS LIDACTION 0
powercfg /setdcvalueindex SCHEME_CURRENT SUB_BUTTONS LIDACTION 0
powercfg /setactive SCHEME_CURRENT
Ok "veille et hibernation desactivees, capot ferme = rien (l'ecran s'eteint seul apres 10 min)"

# ---------------------------------------------------------------------------------------
Etape '5/6 Pare-feu (acces depuis la maison)'
if (-not (Get-NetFirewallRule -DisplayName 'PokeBot 3333' -ErrorAction SilentlyContinue)) {
  New-NetFirewallRule -DisplayName 'PokeBot 3333' -Direction Inbound -Protocol TCP -LocalPort 3333 -Action Allow -Profile Private | Out-Null
}
if ($mirrored) {
  try {
    # Pare-feu Hyper-V (reseau miroir) : identifiant de WSL donne par la documentation Microsoft
    if (-not (Get-NetFirewallHyperVRule -Name 'PokeBot3333' -ErrorAction SilentlyContinue)) {
      New-NetFirewallHyperVRule -Name 'PokeBot3333' -DisplayName 'PokeBot 3333 (WSL)' -Direction Inbound `
        -VMCreatorId '{40E0AC32-46A5-438A-A0B2-2B479E8F2E90}' -Protocol TCP -LocalPorts 3333 | Out-Null
    }
  } catch { Attention "regle du pare-feu Hyper-V non creee ($($_.Exception.Message)) : acces depuis la maison peut-etre bloque." }
}
Ok "port 3333 ouvert sur le reseau prive : http://$($env:COMPUTERNAME):3333 depuis la maison"

# ---------------------------------------------------------------------------------------
Etape '6/6 Demarrage automatique de Debian avec Windows'
$user = "$env:USERDOMAIN\$env:USERNAME"
# Un "sleep infinity" garde Debian allumee ; systemd y demarre PokeBot, la sauvegarde et le tunnel.
$action = New-ScheduledTaskAction -Execute "$env:SystemRoot\System32\wsl.exe" -Argument "-d $Distro --exec sleep infinity"
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable `
  -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -MultipleInstances IgnoreNew
if ($Session) {
  $trigger = New-ScheduledTaskTrigger -AtLogOn -User $user
  $principal = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited
} else {
  $trigger = New-ScheduledTaskTrigger -AtStartup
  $trigger.Delay = 'PT30S'
  # S4U : sans ouvrir de session et sans enregistrer de mot de passe
  $principal = New-ScheduledTaskPrincipal -UserId $user -LogonType S4U -RunLevel Limited
}
Register-ScheduledTask -TaskName 'PokeBot WSL' -Description "Garde Debian ($Distro) allumee pour PokeBot" `
  -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Force | Out-Null
Ok "tache 'PokeBot WSL' : $(if ($Session) { "a l'ouverture de session de $user" } else { 'au demarrage de Windows, sans ouvrir de session' })"

Write-Host ''
Write-Host 'Redemarrage de WSL pour appliquer les reglages...'
& wsl.exe --shutdown
Start-Sleep -Seconds 10
Start-ScheduledTask -TaskName 'PokeBot WSL'
Write-Host ''
Write-Host "Termine. Rouvre Debian (menu Demarrer > Debian) pour la suite du guide." -ForegroundColor Cyan
