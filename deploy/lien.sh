#!/usr/bin/env bash
# Affiche le lien public actuel du tunnel (il change à chaque redémarrage du Pi)
grep -o 'https://[a-z0-9-]*\.trycloudflare\.com' "$(cd "$(dirname "$0")/.." && pwd)/tunnel.log" | tail -1
