/* ── VERIF.JS — Veille > « Cotes à vérifier » (5 déc. 2026) ──
   Cartes dont la cote sur ventes est plus de 3 fois plus haute ou plus basse que le prix
   médian des annonces eBay en ligne (au moins 5 annonces) : souvent une vente rattachée à la
   mauvaise carte. Liste calculée sur les cotes de la nuit (/api/cote/suspects). Rien n'est
   modifié automatiquement : « Vérifier » ouvre la fiche, où chaque vente peut être retirée. */

let _verif = { list: [], total: 0, at: null, loading: false };
let _verifMin2 = false; // n'afficher que les cotes sur 2 ventes ou plus

async function loadVerifTab(force) {
  const el = document.getElementById('verifContent');
  if (!el || _verif.loading) return;
  _verif.loading = true;
  if (!_verif.list.length) el.innerHTML = '<div class="no-res">Chargement…</div>';
  const d = await fetch('/api/cote/suspects' + (force ? '?force=1' : ''), { credentials: 'include' }).then(r => r.json()).catch(() => ({}));
  _verif.loading = false;
  if (!d.success) { el.innerHTML = '<div class="no-res">Impossible de charger la liste</div>'; return; }
  _verif = { list: d.list || [], total: d.total || 0, at: d.at, pending: !!d.pending, loading: false };
  renderVerifTab();
}

function renderVerifTab() {
  const el = document.getElementById('verifContent');
  if (!el) return;
  const when = _verif.at ? new Date(_verif.at).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';
  const head = `<div class="goals-header">
      <h2 class="goals-title">Cotes à vérifier</h2>
      <button class="btn-ghost" onclick="loadVerifTab(true)">Actualiser</button>
    </div>
    <div class="ct-sub" style="margin:-4px 0 14px">Cote sur ventes plus de 3 fois plus haute ou plus basse que le prix médian des annonces eBay en ligne. C'est souvent une vente d'une autre série, d'une autre variante ou un lot. Ouvre la fiche pour retirer les ventes qui ne correspondent pas. Rien n'est changé tout seul.${when ? ' Liste du ' + when + '.' : ''}</div>`;
  if (_verif.pending) { el.innerHTML = head + '<div class="no-res">Les cotes de la nuit ne sont pas encore calculées (environ 30 min après un redémarrage).</div>'; return; }
  if (!_verif.list.length) { el.innerHTML = head + '<div class="no-res">Aucune cote suspecte</div>'; return; }
  const shown = _verif.list.map((c, i) => ({ c, i })).filter(x => !_verifMin2 || x.c.price.count >= 2);
  const rows = shown.map(({ c, i }) => {
    const up = c.ratio > 1;
    const ecart = up ? '×' + String(Math.round(c.ratio * 10) / 10).replace('.', ',') : '÷' + String(Math.round(10 / c.ratio) / 10).replace('.', ',');
    return `<tr>
      <td><b>${escHtml(c.name)}</b><div class="ct-sub">${escHtml(c.number)} · ${escHtml(c.setName || '')}</div></td>
      <td class="ct-r"><b>${ctEur(c.price.median)}</b><div class="ct-sub">${c.price.count} vente${c.price.count > 1 ? 's' : ''} · ${c.price.days} j</div></td>
      <td class="ct-r">${ctEur(c.indicative.askMedian)}<div class="ct-sub">${c.indicative.asks} annonces</div></td>
      <td class="ct-r"><b title="${up ? 'Cote plus haute que les annonces' : 'Cote plus basse que les annonces'}">${ecart}</b></td>
      <td class="ct-r"><button class="btn-ghost" onclick="openCardSheet(_verif.list[${i}])">Vérifier</button></td>
    </tr>`;
  }).join('');
  el.innerHTML = head + `<label class="toggle-row" style="margin-bottom:10px"><span class="tog"><input type="checkbox" ${_verifMin2 ? 'checked' : ''} onchange="_verifMin2=this.checked;renderVerifTab()"><span class="tog-sl"></span></span><span class="toggle-label">Seulement les cotes sur 2 ventes ou plus</span></label>
    <div class="ct-sub" style="margin-bottom:8px">${_verif.total} carte${_verif.total > 1 ? 's' : ''}${_verif.total > _verif.list.length ? ', les ' + _verif.list.length + ' plus importantes affichées' : ''}, les plus chères et les plus gros écarts d'abord.</div>
    <div class="table-scroll"><table class="ct-table verif-table">
      <thead><tr><th>Carte</th><th class="ct-r">Cote (ventes)</th><th class="ct-r">Annonces en ligne</th><th class="ct-r">Écart</th><th></th></tr></thead>
      <tbody>${rows}</tbody></table></div>`;
}
