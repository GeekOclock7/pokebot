/* Moteur du cours : navigation par #/id, sommaire, précédent/suivant, recherche, thème.
 * Aucune dépendance, aucun appel réseau : fonctionne en file:// comme sur un serveur. */
(function () {
  'use strict';
  var plan = window.COURS_PLAN || [];
  var chapitres = {};            // id -> { id, titre, resume, niveau, duree, html }
  var texteBrut = {};            // id -> texte sans balises (pour la recherche)
  var $ = function (s) { return document.querySelector(s); };
  var contenu = $('#contenu'), sommaire = $('#sommaire');

  window.COURS = {
    chapitre: function (c) {
      chapitres[c.id] = c;
      var tmp = document.createElement('div'); tmp.innerHTML = c.html;
      texteBrut[c.id] = (c.titre + ' ' + (c.resume || '') + ' ' + tmp.textContent).replace(/\s+/g, ' ');
      if (pret) { construireSommaire(); afficher(); }
    }
  };

  var liste = plan.filter(function (p) { return p.id; });
  var pret = false;

  function norm(s) { return String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, ''); }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function idCourant() { var h = location.hash.replace(/^#\/?/, ''); return h.split('/')[0] || ''; }

  function construireSommaire() {
    var h = '<ol class="toc">', n = 0;
    plan.forEach(function (p) {
      if (p.partie) { h += '<li class="partie">' + esc(p.partie) + '</li>'; return; }
      n++;
      var dispo = !!chapitres[p.id];
      h += '<li><a href="#/' + p.id + '" data-id="' + p.id + '"' + (dispo ? '' : ' class="off" title="Chapitre à venir"') + '>' +
           '<span class="num">' + (n - 1) + '</span> ' + esc(p.titre) + '</a></li>';
    });
    sommaire.innerHTML = h + '</ol>';
    marquerActif();
  }
  function marquerActif() {
    var id = idCourant();
    sommaire.querySelectorAll('a').forEach(function (a) { a.classList.toggle('actif', a.getAttribute('data-id') === id); });
  }

  function accueil() {
    var h = '<h1>Cours PokéBot</h1><p class="chapo">Tout comprendre, côté informatique, de ce qui fait tourner PokéBot : le serveur, la base de données, ' +
      'l\'interface, les données eBay et Vinted, le bot Discord, le Raspberry Pi, Cloudflare, les sauvegardes et le déploiement.</p>' +
      '<p>Choisis un chapitre dans le sommaire, ou commence par <a href="#/bienvenue">le mode d\'emploi</a>. La barre de recherche en haut cherche dans tous les chapitres.</p><div class="cartes">';
    liste.forEach(function (p, i) {
      var c = chapitres[p.id];
      h += '<a class="carte' + (c ? '' : ' off') + '" href="#/' + p.id + '"><span class="num">' + i + '</span><strong>' + esc(p.titre) + '</strong>' +
           '<small>' + (c ? esc(c.resume || '') : 'À venir') + '</small></a>';
    });
    return h + '</div>';
  }

  function afficher() {
    var id = idCourant();
    marquerActif();
    if (!id) { contenu.innerHTML = accueil(); document.title = 'Cours PokéBot'; return; }
    var i = liste.findIndex(function (p) { return p.id === id; });
    var c = chapitres[id];
    if (i < 0) { contenu.innerHTML = '<h1>Page introuvable</h1><p><a href="#/">Retour au sommaire</a></p>'; return; }
    if (!c) { contenu.innerHTML = '<h1>' + esc(liste[i].titre) + '</h1><p class="note">Ce chapitre n\'est pas encore rédigé.</p>'; return; }
    var meta = '<p class="meta">Chapitre ' + i + (c.niveau ? ' · niveau : ' + esc(c.niveau) : '') + (c.duree ? ' · lecture : ' + esc(c.duree) : '') + '</p>';
    var prev = liste[i - 1], next = liste[i + 1];
    var nav = '<div class="pn">' + (prev ? '<a href="#/' + prev.id + '">← ' + esc(prev.titre) + '</a>' : '<span></span>') +
              (next ? '<a href="#/' + next.id + '">' + esc(next.titre) + ' →</a>' : '<span></span>') + '</div>';
    contenu.innerHTML = '<article>' + meta + '<h1>' + esc(c.titre) + '</h1>' + c.html + '</article>' + nav;
    document.title = c.titre + ' · Cours PokéBot';
    // Titres h2 : ancres pour se repérer
    contenu.querySelectorAll('h2').forEach(function (h2, k) { h2.id = 's' + k; });
    contenu.focus({ preventScroll: true }); window.scrollTo(0, 0);
    document.body.classList.remove('menu-ouvert');
  }

  function recherche(q) {
    q = norm(q.trim());
    if (q.length < 2) { afficher(); return; }
    var mots = q.split(/\s+/), res = [];
    liste.forEach(function (p) {
      var t = texteBrut[p.id]; if (!t) return;
      var n = norm(t), ok = mots.every(function (m) { return n.indexOf(m) >= 0; });
      if (!ok) return;
      var pos = n.indexOf(mots[0]), deb = Math.max(0, pos - 70);
      var extrait = t.slice(deb, deb + 220);
      var nb = 0, p0 = 0; while ((p0 = n.indexOf(mots[0], p0) + 1) > 0) nb++;
      res.push({ p: p, extrait: (deb > 0 ? '… ' : '') + extrait + ' …', nb: nb });
    });
    res.sort(function (a, b) { return b.nb - a.nb; });
    var h = '<h1>Recherche : « ' + esc(q) + ' »</h1>';
    if (!res.length) h += '<p>Aucun résultat dans les chapitres rédigés.</p>';
    res.forEach(function (r) { h += '<div class="resultat"><a href="#/' + r.p.id + '">' + esc(r.p.titre) + '</a><p>' + esc(r.extrait) + '</p></div>'; });
    contenu.innerHTML = h;
  }

  // Chargement : un <script> par chapitre (chemins relatifs, marche en file://)
  var restants = liste.length;
  function fini() { if (--restants <= 0) { pret = true; construireSommaire(); afficher(); } }
  liste.forEach(function (p) {
    if (p.etat !== 'pret') { fini(); return; }
    var s = document.createElement('script');
    s.src = 'chapitres/' + p.fichier; s.onload = fini; s.onerror = fini;
    document.head.appendChild(s);
  });
  construireSommaire();

  window.addEventListener('hashchange', function () { $('#recherche').value = ''; afficher(); });
  $('#recherche').addEventListener('input', function (e) { recherche(e.target.value); });
  $('#btn-menu').addEventListener('click', function () { document.body.classList.toggle('menu-ouvert'); });
  $('#btn-theme').addEventListener('click', function () {
    var sombre = document.documentElement.getAttribute('data-theme') === 'sombre';
    var t = sombre ? 'clair' : 'sombre';
    document.documentElement.setAttribute('data-theme', t);
    try { localStorage.setItem('cours-theme', t); } catch (e) {}
  });
  try { var t0 = localStorage.getItem('cours-theme'); if (t0) document.documentElement.setAttribute('data-theme', t0); } catch (e) {}
})();
