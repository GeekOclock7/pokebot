/* ── LOT.JS — Cartes > « Calculateur de lot » (5 déc. 2026) ──
   Liste collée, une carte par ligne (« 2x Noctali 10/90 reverse », « Pikachu ex 149 abîmée »).
   Le serveur retrouve chaque carte dans le catalogue et lit sa cote (/api/lot, lecture seule).
   Valeur du lot à la cote, part indicative affichée à part, offre conseillée à X %, frais de
   revente et marge. Une fois le lot acheté : passage en Mon stock, prix réparti selon la cote. */

let _lot = { text: '', data: null, pct: 60, withInd: false, asked: '', fees: 0, ship: 0, busy: false };

function loadLotTab() { renderLotTab(); }

async function lotCompute() {
  const ta = document.getElementById('lotText');
  _lot.text = ta ? ta.value : _lot.text;
  if (!_lot.text.trim()) { toast('Colle une liste de cartes, une par ligne', 'err'); return; }
  _lot.busy = true; renderLotTab();
  const d = await fetch('/api/lot', { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: _lot.text }) })
    .then(r => r.json()).catch(() => ({}));
  _lot.busy = false;
  if (!d.success) { toast(d.error || 'Erreur', 'err'); renderLotTab(); return; }
  _lot.data = d;
  const setIds = [...new Set(d.items.map(i => i.card?.setId).filter(Boolean))];
  if (typeof ctLoadImages === 'function') await ctLoadImages(setIds.filter(s => !_ctImages[s])).catch(() => {});
  renderLotTab();
}
function lotSet(k, v) { _lot[k] = v; renderLotTab(); }

function lotNumbers() {
  const t = _lot.data.totals;
  const base = t.sales + (_lot.withInd ? t.indicative : 0);
  const offer = Math.round(base * _lot.pct) / 100;
  const asked = parseFloat(String(_lot.asked).replace(',', '.'));
  const price = asked > 0 ? asked : offer;
  const costs = Math.round(((parseFloat(_lot.fees) || 0) + (parseFloat(_lot.ship) || 0)) * t.cards * 100) / 100;
  return { base, offer, asked: asked > 0 ? asked : null, price, costs, margin: Math.round((base - price - costs) * 100) / 100,
    askedPct: asked > 0 && base > 0 ? Math.round(asked / base * 100) : null };
}

function renderLotTab() {
  const el = document.getElementById('lotContent');
  if (!el) return;
  const head = `<div class="goals-header"><h2 class="goals-title">Calculateur de lot</h2></div>
    <div class="ct-sub" style="margin:-4px 0 12px">Colle la liste d'un lot Vinted ou d'une collection à racheter, une carte par ligne : nom et numéro, puis « reverse », « 1re édition » ou « abîmée » si besoin, et « 2x » devant pour plusieurs exemplaires. Aucune recherche eBay ni Vinted : les cotes viennent de la base.</div>
    <textarea id="lotText" class="lot-text" rows="8" placeholder="2x Noctali 10/90 reverse&#10;Pikachu ex 149/128&#10;Dracaufeu ex 006 abîmée">${escHtml(_lot.text)}</textarea>
    <div class="vinted-form-row" style="margin:8px 0 16px"><button class="btn-primary" onclick="lotCompute()" ${_lot.busy ? 'disabled' : ''}>${_lot.busy ? 'Calcul…' : 'Calculer la valeur'}</button>
      ${_lot.data ? '<button class="btn-ghost" onclick="_lot.data=null;_lot.text=\'\';renderLotTab()">Effacer</button>' : ''}</div>`;
  if (!_lot.data) { el.innerHTML = head; return; }
  const d = _lot.data, t = d.totals, n = lotNumbers();
  const rows = d.items.map((i, idx) => {
    const img = i.card ? ctImageFor(i.card.setId, i.card.number) : null;
    const card = i.card ? `<button class="acc-link" onclick="openCardSheetBy(${jsArg(i.card.setId)}, ${jsArg(i.card.number)}, ${jsArg(i.card.name)})">${escHtml(i.card.name)} ${escHtml(i.card.number)}</button><div class="ct-sub">${escHtml(i.card.setName || '')}${i.matches > 1 ? ` · ${i.matches} cartes possibles, la plus récente retenue (précise le numéro)` : ''}</div>`
      : '<span class="acc-dn">Carte non trouvée</span><div class="ct-sub">Vérifie le nom et le numéro</div>';
    const ver = [i.variant !== 'Normale' ? i.variant : '', i.condition === 'low' ? 'abîmée' : ''].filter(Boolean).join(' · ');
    const val = i.kind ? `${i.kind === 'indicatif' ? '≈ ' : ''}${ctEur(i.total)}<div class="ct-sub">${i.qty > 1 ? i.qty + ' × ' + ctEur(i.value) + ' · ' : ''}${i.kind === 'indicatif' ? (i.damagedRef ? `repère : 50 % de la cote en bon état (${ctEur(i.refNormal)})` : i.doubtSales ? `indicatif · cote ${ctEur(i.doubtSales)} à vérifier` : 'indicatif') : 'confiance ' + escHtml(i.confidence || '')}</div>` : i.card ? `<span class="ct-sub">pas de cote${i.refNormal ? ` abîmée · en bon état ${ctEur(i.refNormal)}` : ''}</span>` : '';
    return `<tr><td class="lot-img">${img ? `<img src="${escHtml(img)}" alt="" loading="lazy">` : ''}</td><td><div class="ct-sub">« ${escHtml(i.line)} »</div>${card}</td><td>${escHtml(ver || '—')}</td><td class="ct-r">${i.qty}</td><td class="ct-r">${val}</td></tr>`;
  }).join('');
  el.innerHTML = head + `<div class="acc-grid stock-kpis">
      <div class="acc-card"><div class="acc-k">Valeur à la cote</div><div class="acc-v">${ctEur(t.sales)}</div>
        <div class="acc-sub">${t.salesCount} ligne${t.salesCount > 1 ? 's' : ''} cotée${t.salesCount > 1 ? 's' : ''} sur ventes${t.indicativeCount ? ` · + ≈ ${ctEur(t.indicative)} indicatif (${t.indicativeCount})` : ''}${t.unpriced ? ` · ${t.unpriced} sans cote` : ''}${t.unknown ? ` · ${t.unknown} non trouvée${t.unknown > 1 ? 's' : ''}` : ''}</div></div>
      <div class="acc-card"><div class="acc-k">Offre conseillée (${_lot.pct} %)</div><div class="acc-v">${ctEur(n.offer)}</div>
        <div class="acc-sub">sur ${_lot.withInd ? 'la cote et l\'indicatif' : 'la cote sur ventes seulement'}</div></div>
      <div class="acc-card"><div class="acc-k">Marge à la revente</div><div class="acc-v">${n.margin > 0 ? '<span class="acc-up">+' + ctEur(n.margin) + '</span>' : '<span class="acc-dn">' + ctEur(n.margin) + '</span>'}</div>
        <div class="acc-sub">si acheté ${ctEur(n.price)}${n.askedPct != null ? ` (${n.askedPct} % de la valeur)` : ''}${n.costs ? `, frais et port ${ctEur(n.costs)}` : ''}</div></div>
    </div>
    <div class="lot-params">
      <label>Offre (% de la valeur)<select onchange="lotSet('pct', +this.value)">${[40, 50, 60, 70, 80].map(p => `<option value="${p}"${p === _lot.pct ? ' selected' : ''}>${p} %</option>`).join('')}</select></label>
      <label class="toggle-row"><span class="tog"><input type="checkbox" ${_lot.withInd ? 'checked' : ''} onchange="lotSet('withInd', this.checked)"><span class="tog-sl"></span></span><span class="toggle-label">Compter l'indicatif</span></label>
      <label>Prix demandé (€)<input type="number" min="0" step="0.5" value="${escHtml(String(_lot.asked))}" placeholder="opt." onchange="lotSet('asked', this.value)"></label>
      <label>Frais de revente par carte (€)<input type="number" min="0" step="0.1" value="${_lot.fees}" onchange="lotSet('fees', this.value)"></label>
      <label>Port par carte revendue (€)<input type="number" min="0" step="0.1" value="${_lot.ship}" onchange="lotSet('ship', this.value)"></label>
    </div>
    <div class="table-scroll"><table class="ct-table lot-table"><thead><tr><th></th><th>Carte</th><th>Version</th><th class="ct-r">Qté</th><th class="ct-r">Valeur</th></tr></thead><tbody>${rows}</tbody></table></div>
    <div class="vinted-form-row" style="margin-top:12px"><button class="btn-ghost" onclick="lotToStock()">J'ai acheté ce lot : l'ajouter à Mon stock</button></div>`;
}

// Passage en stock : prix payé (prix demandé, sinon offre) réparti au prorata de la valeur de chaque ligne
async function lotToStock() {
  const d = _lot.data;
  if (!d) return;
  const n = lotNumbers();
  const found = d.items.filter(i => i.card);
  if (!found.length) return;
  const priced = found.filter(i => i.kind && (_lot.withInd || i.kind === 'ventes'));
  const base = priced.reduce((a, i) => a + i.total, 0);
  if (!await confirmModal(`Ajouter ${found.length} ligne${found.length > 1 ? 's' : ''} à Mon stock, achetées ${ctEur(n.price)} au total ? Le prix est réparti selon la cote ; les cartes sans cote sont ajoutées sans prix d'achat.`, { okLabel: 'Ajouter' })) return;
  let ok = 0;
  for (const i of found) {
    const share = base > 0 && priced.includes(i) ? Math.round(n.price * (i.total / base) / i.qty * 100) / 100 : '';
    const r = await fetch('/api/stock', { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ setId: i.card.setId, number: i.card.number, variant: i.variant, condition: i.condition, qty: i.qty, buyPrice: share, buySource: 'Lot' }) })
      .then(r => r.json()).catch(() => ({}));
    if (r.success) ok++;
  }
  toast(`✓ ${ok} ligne${ok > 1 ? 's' : ''} ajoutée${ok > 1 ? 's' : ''} à Mon stock`);
  if (typeof _stock !== 'undefined') _stock.totals = null;
}
