/* Moteur du cours : navigation par #/chapitre[/section], sommaire, « sur cette page »,
 * précédent/suivant, recherche par section, thème. Aucune dépendance, aucun appel réseau :
 * fonctionne en file:// comme servi sous /cours/. */
(function () {
  'use strict';
  var plan = window.COURS_PLAN || [];
  var liste = plan.filter(function (p) { return p.id; });
  var chapitres = {};   // id -> chapitre enregistré
  var sections = [];    // index de recherche : { id, chapitre, slug, titre, texte, norm }
  var pret = false, charges = 0;
  var $ = function (s) { return document.querySelector(s); };
  var contenu = $('#contenu'), sommaire = $('#sommaire'), surpage = $('#surpage');
  var champ = $('#recherche'), boite = $('#resultats');

  function norm(s) { return String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, ''); }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function slug(s) { return norm(s).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 's'; }
  function route() { var p = location.hash.replace(/^#\/?/, '').split('/'); return { id: p[0] || '', sec: p[1] || '' }; }
  function indexDe(id) { return liste.findIndex(function (p) { return p.id === id; }); }

  // Découpe le HTML d'un chapitre en sections (une par <h2>) pour la recherche.
  function indexer(c) {
    var tmp = document.createElement('div'); tmp.innerHTML = c.html;
    var cur = { slug: '', titre: c.titre, texte: [] }, out = [];
    Array.prototype.forEach.call(tmp.children, function (el) {
      if (el.tagName === 'H2') { out.push(cur); cur = { slug: slug(el.textContent), titre: el.textContent, texte: [] }; }
      else cur.texte.push(el.textContent);
    });
    out.push(cur);
    out.forEach(function (s) {
      var t = (s.slug === '' ? (c.resume || '') + ' ' : '') + s.texte.join(' ').replace(/\s+/g, ' ');
      sections.push({ id: c.id, chapitre: c.titre, slug: s.slug, titre: s.titre, texte: t, norm: norm(s.titre + ' ' + t) });
    });
  }

  window.COURS = {
    chapitre: function (c) {
      chapitres[c.id] = c; indexer(c);
      if (pret) { construireSommaire(); afficher(); }
    }
  };

  /* ---------- Sommaire ---------- */
  function construireSommaire() {
    var h = '<ul class="toc">', n = -1;
    plan.forEach(function (p) {
      if (p.partie) { h += '<li class="partie">' + esc(p.partie) + '</li>'; return; }
      n++;
      h += '<li><a href="#/' + p.id + '" data-id="' + p.id + '"' + (chapitres[p.id] ? '' : ' class="off" title="Pas encore rédigé"') + '>' +
           '<span class="n">' + n + '</span><span>' + esc(p.titre) + '</span></a></li>';
    });
    sommaire.innerHTML = h + '</ul>';
    marquerActif();
  }
  function marquerActif() {
    var id = route().id;
    var actif = null;
    sommaire.querySelectorAll('a').forEach(function (a) { var on = a.getAttribute('data-id') === id; a.classList.toggle('actif', on); if (on) actif = a; });
    // garde le chapitre courant visible dans le sommaire (utile en bas de liste et sur mobile)
    if (actif && (actif.offsetTop < sommaire.scrollTop || actif.offsetTop + actif.offsetHeight > sommaire.scrollTop + sommaire.clientHeight))
      sommaire.scrollTop = Math.max(0, actif.offsetTop - sommaire.clientHeight / 2);
  }

  /* ---------- Pages ---------- */
  function accueil() {
    var h = '<div class="page accueil"><h1>Documentation PokéBot</h1>' +
      '<p class="chapo">Comprendre, côté informatique, tout ce qui fait tourner PokéBot : le serveur, la base de données, l\'interface, ' +
      'les données eBay et Vinted, le bot Discord, le Raspberry Pi, Cloudflare, les sauvegardes et le déploiement.</p>' +
      '<p>Si c\'est ta première lecture, commence par <a href="#/bienvenue">le mode d\'emploi</a>, puis lis les chapitres 1 à 3 dans l\'ordre. ' +
      'Ensuite, chaque chapitre se lit seul. La recherche (touche <code>/</code>) porte sur tout le contenu.</p>';
    var n = -1, ouvert = false;
    plan.forEach(function (p) {
      if (p.partie) { if (ouvert) h += '</ol>'; h += '<div class="partie">' + esc(p.partie) + '</div><ol>'; ouvert = true; return; }
      n++;
      var c = chapitres[p.id];
      h += '<li' + (c ? '' : ' class="off"') + '><a href="#/' + p.id + '"><span class="n">' + n + '</span><span>' + esc(p.titre) + '</span>' +
           '<small>' + (c ? esc(c.resume || '') : 'Pas encore rédigé.') + '</small></a></li>';
    });
    if (ouvert) h += '</ol>';
    return h + '</div>';
  }

  function afficher() {
    var r = route(); marquerActif(); fermerMenu();
    if (!r.id) {
      contenu.innerHTML = accueil(); surpage.innerHTML = ''; document.title = 'Documentation PokéBot'; return;
    }
    var i = indexDe(r.id), c = chapitres[r.id];
    if (i < 0) { contenu.innerHTML = '<div class="page"><h1>Page introuvable</h1><p><a href="#/">Retour au sommaire</a></p></div>'; surpage.innerHTML = ''; return; }
    if (!c) { contenu.innerHTML = '<div class="page"><h1>' + esc(liste[i].titre) + '</h1><p class="note">Ce chapitre n\'est pas encore rédigé.</p></div>'; surpage.innerHTML = ''; return; }

    var prev = liste[i - 1], next = liste[i + 1];
    var meta = [c.niveau ? 'Niveau : ' + esc(c.niveau) : '', c.duree ? 'Lecture : ' + esc(c.duree) : ''].filter(Boolean).join(' · ');
    var nav = '<nav class="pn">' + (prev ? '<a href="#/' + prev.id + '"><small>Précédent</small>' + esc(prev.titre) + '</a>' : '<span></span>') +
              (next ? '<a class="suiv" href="#/' + next.id + '"><small>Suivant</small>' + esc(next.titre) + '</a>' : '') + '</nav>';
    contenu.innerHTML = '<div class="page"><p class="fil"><a href="#/">Cours</a> / Chapitre ' + i + '</p><h1>' + esc(c.titre) + '</h1>' +
      (meta ? '<p class="meta">' + meta + '</p>' : '') + '<div id="corps">' + c.html + '</div>' + nav + '</div>';
    document.title = c.titre + ' · PokéBot';

    var vus = {}, toc = '';
    contenu.querySelectorAll('#corps h2').forEach(function (h2) {
      var s = slug(h2.textContent); if (vus[s]) s += '-' + (++vus[s]); else vus[s] = 1;
      h2.id = s;
      var a = document.createElement('a'); a.className = 'ancre'; a.href = '#/' + c.id + '/' + s; a.textContent = '#'; a.setAttribute('aria-label', 'Lien vers cette section');
      h2.appendChild(a);
      toc += '<a href="#/' + c.id + '/' + s + '" data-s="' + s + '">' + esc(h2.firstChild.textContent) + '</a>';
    });
    surpage.innerHTML = toc ? '<b>Sur cette page</b>' + toc : '';
    var cible = r.sec && document.getElementById(r.sec);
    if (cible) cible.scrollIntoView(); else window.scrollTo(0, 0);
    suivreScroll();
  }

  function suivreScroll() {
    var hs = Array.prototype.slice.call(contenu.querySelectorAll('#corps h2')), liens = surpage.querySelectorAll('a[data-s]');
    if (!liens.length) return;
    var cur = '';
    hs.forEach(function (h) { if (h.getBoundingClientRect().top < 120) cur = h.id; });
    // Fin de page : les dernières sections sont courtes et n'atteignent jamais le haut de l'écran,
    // on active donc la dernière.
    var bas = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4;
    if (bas) cur = hs[hs.length - 1].id;
    liens.forEach(function (a) { a.classList.toggle('actif', a.getAttribute('data-s') === cur); });
  }
  window.addEventListener('scroll', suivreScroll, { passive: true });

  /* ---------- Recherche ---------- */
  var resultats = [], selection = -1;
  function surligner(texte, mots) {
    var n = norm(texte), pos = -1;
    mots.forEach(function (m) { var p = n.indexOf(m); if (p >= 0 && (pos < 0 || p < pos)) pos = p; });
    var deb = Math.max(0, pos - 50), seg = texte.slice(deb, deb + 170), nseg = norm(seg), out = '', k = 0;
    // surlignage des mots trouvés (positions calculées sur la version sans accents, de même longueur)
    var marques = [];
    mots.forEach(function (m) { var p = 0; while ((p = nseg.indexOf(m, p)) >= 0) { marques.push([p, p + m.length]); p += m.length; } });
    marques.sort(function (a, b) { return a[0] - b[0]; });
    marques.forEach(function (m) { if (m[0] < k) return; out += esc(seg.slice(k, m[0])) + '<mark>' + esc(seg.slice(m[0], m[1])) + '</mark>'; k = m[1]; });
    out += esc(seg.slice(k));
    return (deb > 0 ? '… ' : '') + out + (deb + 170 < texte.length ? ' …' : '');
  }
  function chercher(q) {
    var mots = norm(q.trim()).split(/\s+/).filter(Boolean);
    if (!mots.length || norm(q).trim().length < 2) { boite.hidden = true; resultats = []; return; }
    var trouves = [];
    sections.forEach(function (s) {
      if (!mots.every(function (m) { return s.norm.indexOf(m) >= 0; })) return;
      var score = 0, nt = norm(s.titre);
      mots.forEach(function (m) { if (nt.indexOf(m) >= 0) score += 10; score += Math.min(5, s.norm.split(m).length - 1); });
      trouves.push({ s: s, score: score });
    });
    trouves.sort(function (a, b) { return b.score - a.score; });
    resultats = trouves.slice(0, 12); selection = -1;
    if (!resultats.length) { boite.innerHTML = '<div class="vide">Aucun résultat.</div>'; boite.hidden = false; return; }
    boite.innerHTML = resultats.map(function (r, k) {
      var s = r.s;
      return '<a href="#/' + s.id + (s.slug ? '/' + s.slug : '') + '" role="option" data-k="' + k + '"><div class="c">' + esc(s.chapitre) + '</div>' +
             '<div class="t">' + esc(s.titre) + '</div><div class="x">' + surligner(s.texte, mots) + '</div></a>';
    }).join('');
    boite.hidden = false;
  }
  function choisir(d) {
    var as = boite.querySelectorAll('a'); if (!as.length) return;
    selection = (selection + d + as.length) % as.length;
    as.forEach(function (a, k) { a.classList.toggle('sel', k === selection); });
    as[selection].scrollIntoView({ block: 'nearest' });
  }
  function fermerRecherche() { boite.hidden = true; }
  champ.addEventListener('input', function () { chercher(champ.value); });
  champ.addEventListener('keydown', function (e) {
    if (e.key === 'ArrowDown') { e.preventDefault(); choisir(1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); choisir(-1); }
    else if (e.key === 'Enter') { var a = boite.querySelectorAll('a')[Math.max(selection, 0)]; if (a) { location.hash = a.getAttribute('href'); champ.value = ''; fermerRecherche(); champ.blur(); } }
    else if (e.key === 'Escape') { fermerRecherche(); champ.blur(); }
  });
  boite.addEventListener('click', function () { champ.value = ''; fermerRecherche(); });
  document.addEventListener('click', function (e) { if (!e.target.closest('.search')) fermerRecherche(); });
  document.addEventListener('keydown', function (e) {
    var t = e.target.tagName;
    if (e.key === '/' && t !== 'INPUT' && t !== 'TEXTAREA') { e.preventDefault(); champ.focus(); champ.select(); }
  });

  /* ---------- Menu mobile et thème ---------- */
  function fermerMenu() { document.body.classList.remove('menu-ouvert'); $('#btn-menu').setAttribute('aria-expanded', 'false'); }
  $('#btn-menu').addEventListener('click', function () {
    var o = document.body.classList.toggle('menu-ouvert'); this.setAttribute('aria-expanded', o ? 'true' : 'false');
  });
  $('#voile').addEventListener('click', fermerMenu);
  $('#btn-theme').addEventListener('click', function () {
    var sombre = document.documentElement.getAttribute('data-theme') === 'sombre' ||
      (!document.documentElement.getAttribute('data-theme') && window.matchMedia('(prefers-color-scheme: dark)').matches);
    var t = sombre ? 'clair' : 'sombre';
    document.documentElement.setAttribute('data-theme', t);
    try { localStorage.setItem('cours-theme', t); } catch (e) {}
  });
  try { var t0 = localStorage.getItem('cours-theme'); if (t0) document.documentElement.setAttribute('data-theme', t0); } catch (e) {}

  window.addEventListener('hashchange', afficher);

  /* ---------- Chargement : un <script> par chapitre (chemins relatifs) ----------
   * Tous les fichiers du plan sont essayés, quel que soit leur « etat » : un chapitre absent est
   * simplement grisé dans le sommaire. */
  construireSommaire();
  var restants = liste.length;
  function fini() { if (--restants <= 0) { pret = true; construireSommaire(); afficher(); } }
  liste.forEach(function (p) {
    var s = document.createElement('script');
    s.src = 'chapitres/' + p.fichier; s.onload = fini; s.onerror = fini;
    document.head.appendChild(s);
  });
})();
