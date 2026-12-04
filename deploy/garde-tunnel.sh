#!/usr/bin/env bash
# ── Garde du tunnel (lancé toutes les 2 min par pokebot-tunnel-garde.timer) ──
# Après une coupure d'internet, Cloudflare oublie le lien rapide et cloudflared
# réessaie sans fin ("Tunnel not found") : on le relance pour obtenir un nouveau lien.
if journalctl -u pokebot-tunnel --since "-3 min" --no-pager | grep -q "Tunnel not found"; then
  echo "Lien Cloudflare perdu : relance du tunnel"
  systemctl restart pokebot-tunnel
fi
