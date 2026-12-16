/* Moteur du cours : navigation par #/chapitre[/section], sommaire, « sur cette page »,
 * précédent/suivant, recherche par section, thème, questions intégrées au fil du chapitre, exercices,
 * progression gardée dans le navigateur (localStorage) et page #/progression. Aucune dépendance, aucun appel réseau :
 * fonctionne en file:// comme servi sous /cours/. */
(function () {
  'use strict';
  var plan = window.COURS_PLAN || [];
  var liste = plan.filter(function (p) { return p.id; });
  var chapitres = {};   // id -> chapitre enregistré
  var exos = {};        // id -> { quiz: [...], exercices: [...] } (fichiers exercices/)
  var sections = [];    // index de recherche : { id, chapitre, slug, titre, texte, norm }
  var pret = false, charges = 0;
  var $ = function (s) { return document.querySelector(s); };
  var contenu = $('#contenu'), sommaire = $('#sommaire'), surpage = $('#surpage');
  var champ = $('#recherche'), boite = $('#resultats');

  function norm(s) { return String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, ''); }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function slug(s) { return norm(s).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 's'; }
  function route() { var p = location.hash.replace(/^#\/?/, '').split('/'); return { id: p[0] || '', sec: p[1] || '' }; }
  // Numéro affiché d'un chapitre : sa position (0, 1, 2…) ou, pour une annexe, la lettre « num » du plan.
  function numeros() {
    var out = {}, n = -1;
    plan.forEach(function (p) { if (!p.id) return; if (p.num) out[p.id] = p.num; else out[p.id] = ++n; });
    return out;
  }
  function libelleNum(n) { return typeof n === 'number' ? 'Chapitre ' + n : n === '✓' ? 'Bilan' : 'Annexe ' + n; }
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
    },
    exercices: function (e) {
      exos[e.id] = e;
      if (pret) { construireSommaire(); if (route().id === e.id) afficher(); }
    }
  };

  /* ---------- Progression (localStorage, rien ne quitte le navigateur) ----------
   * { id: { rep: {numQuestion: choix}, best: n, total: n, date: "AAAA-MM-JJ", faits: {numExo: true} } } */
  var CLE = 'cours-progression', SEUIL = 0.8;
  function lireProg() { try { return JSON.parse(localStorage.getItem(CLE)) || {}; } catch (e) { return {}; } }
  function ecrireProg(p) { try { localStorage.setItem(CLE, JSON.stringify(p)); } catch (e) {} }
  function progDe(id) { var p = lireProg(); return p[id] || { rep: {}, faits: {} }; }
  function majProg(id, f) { var p = lireProg(); var e = p[id] || { rep: {}, faits: {} }; e.rep = e.rep || {}; e.faits = e.faits || {}; f(e); p[id] = e; ecrireProg(p); }
  function bonnes(e, rep) { var n = 0; e.quiz.forEach(function (q, k) { if (rep[k] !== undefined && estBonne(q, rep[k])) n++; }); return n; }
  function estBonne(q, choix) { return q.vf !== undefined ? (choix === 0) === q.vf : choix === q.bonne; }
  function aujourdhui() { var d = new Date(); return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }
  function dateFr(s) { var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || ''); return m ? m[3] + '/' + m[2] + '/' + m[1] : ''; }
  // État d'un chapitre pour le sommaire et la page récapitulative.
  function etat(id) {
    var e = exos[id], p = lireProg()[id];
    if (!e || !p || p.best === undefined) return { code: 'vide', texte: 'Pas commencé' };
    if (p.best / e.quiz.length >= SEUIL) return { code: 'ok', texte: 'Acquis' };
    return { code: 'revoir', texte: 'À revoir' };
  }

  /* ---------- Sommaire ---------- */
  function construireSommaire() {
    var h = '<ul class="toc"><li><a href="#/progression" data-id="progression" class="prog-lien"><span class="n"></span><span>Ma progression</span></a></li>', nums = numeros();
    plan.forEach(function (p) {
      if (p.partie) { h += '<li class="partie">' + esc(p.partie) + '</li>'; return; }
      var n = nums[p.id];
      h += '<li><a href="#/' + p.id + '" data-id="' + p.id + '"' + (chapitres[p.id] ? '' : ' class="off" title="Pas encore rédigé"') + '>' +
           '<span class="n">' + n + '</span><span>' + esc(p.titre) + '</span>' + marque(p.id) + '</a></li>';
    });
    var defil = sommaire.scrollTop;
    sommaire.innerHTML = h + '</ul>';
    sommaire.scrollTop = defil;
    marquerActif();
  }
  function marque(id) {
    var e = exos[id], p = lireProg()[id], st = etat(id);
    if (!e || st.code === 'vide') return '';
    return '<span class="score ' + st.code + '" title="Meilleur score au quiz : ' + st.texte.toLowerCase() + '">' + p.best + '/' + e.quiz.length + '</span>';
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
      'Ensuite, chaque chapitre se lit seul. La recherche (touche <code>/</code>) porte sur tout le contenu.</p>' +
      '<p>Les questions de vérification sont placées dans le chapitre, juste après chaque section, et les exercices à la fin. Ton score est gardé dans ce navigateur : ' +
      'la page <a href="#/progression">Ma progression</a> montre ce qui est acquis et ce qui est à revoir.</p>';
    var nums = numeros(), ouvert = false;
    plan.forEach(function (p) {
      if (p.partie) { if (ouvert) h += '</ol>'; h += '<div class="partie">' + esc(p.partie) + '</div><ol>'; ouvert = true; return; }
      var n = nums[p.id];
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
    if (r.id === 'progression') {
      contenu.innerHTML = pageProgression(); surpage.innerHTML = ''; document.title = 'Ma progression · PokéBot'; window.scrollTo(0, 0); return;
    }
    var i = indexDe(r.id), c = chapitres[r.id];
    if (i < 0) { contenu.innerHTML = '<div class="page"><h1>Page introuvable</h1><p><a href="#/">Retour au sommaire</a></p></div>'; surpage.innerHTML = ''; return; }
    if (!c) { contenu.innerHTML = '<div class="page"><h1>' + esc(liste[i].titre) + '</h1><p class="note">Ce chapitre n\'est pas encore rédigé.</p></div>'; surpage.innerHTML = ''; return; }

    var prev = liste[i - 1], next = liste[i + 1];
    var meta = [c.niveau ? 'Niveau : ' + esc(c.niveau) : '', c.duree ? 'Lecture : ' + esc(c.duree) : ''].filter(Boolean).join(' · ');
    var nav = '<nav class="pn">' + (prev ? '<a href="#/' + prev.id + '"><small>Précédent</small>' + esc(prev.titre) + '</a>' : '<span></span>') +
              (next ? '<a class="suiv" href="#/' + next.id + '"><small>Suivant</small>' + esc(next.titre) + '</a>' : '') + '</nav>';
    contenu.innerHTML = '<div class="page"><p class="fil"><a href="#/">Cours</a> / ' + libelleNum(numeros()[r.id]) + '</p><h1>' + esc(c.titre) + '</h1>' +
      (meta ? '<p class="meta">' + meta + '</p>' : '') + '<div id="corps">' + c.html + '</div>' + nav + '</div>';
    integrerExercices(c.id);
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

  /* ---------- Quiz et exercices ---------- */
  var TYPES = { code: 'Trouver dans le code', commande: 'Prédire le résultat', comportement: 'Expliquer un comportement', pratique: 'Pratique' };
  // Insère dans la page du chapitre : « Vérifie-toi » après chaque section (une question porte
  // le numéro de sa section dans « sec », 0 = première section) ; le bilan du quiz, puis les
  // exercices (au même endroit que leur section si « sec » est fourni, sinon à la fin).
  function integrerExercices(id) {
    var e = exos[id], corps = document.getElementById('corps'); if (!e || !corps) return;
    var p = progDe(id); chapCourant = id;
    var h2s = Array.prototype.slice.call(corps.querySelectorAll('h2'));
    var parSec = {}, finQ = [], parSecX = {}, finX = [];
    (e.quiz || []).forEach(function (q, k) {
      if (typeof q.sec === 'number' && q.sec >= 0 && q.sec < h2s.length) (parSec[q.sec] = parSec[q.sec] || []).push(k); else finQ.push(k);
    });
    (e.exercices || []).forEach(function (x, k) {
      if (typeof x.sec === 'number' && x.sec >= 0 && x.sec < h2s.length) (parSecX[x.sec] = parSecX[x.sec] || []).push(k); else finX.push(k);
    });
    function bloc(ks, kx) {
      var h = '';
      if (ks && ks.length) {
        h += '<div class="verifie quizz" data-chap="' + id + '"><p class="verifie-titre">Vérifie-toi</p>';
        ks.forEach(function (k) { h += question(e.quiz[k], k, p.rep[k]); });
        h += '</div>';
      }
      (kx || []).forEach(function (k) { h += exoHtml(id, e.exercices[k], k, p); });
      return h;
    }
    // du dernier au premier pour ne pas décaler les repères
    for (var i = h2s.length - 1; i >= 0; i--) {
      var h = bloc(parSec[i], parSecX[i]); if (!h) continue;
      var box = document.createElement('div'); box.className = 'integre'; box.innerHTML = h;
      var next = h2s[i + 1] || null;
      if (next) corps.insertBefore(box, next); else corps.appendChild(box);
    }
    var fin = '';
    if (e.quiz && e.quiz.length) {
      fin += '<div class="quizz" data-chap="' + id + '">' + (finQ.length ? '<p class="verifie-titre">Vérifie-toi</p>' + finQ.map(function (k) { return question(e.quiz[k], k, p.rep[k]); }).join('') : '') + '</div>';
      fin += '<div class="bilan" aria-live="polite">' + bilan(e, p) + '</div>';
    }
    if (finX.length) {
      fin += '<h2>Exercices</h2><p class="consigne">À faire avec le chapitre ouvert (et, si tu veux, le code du projet). Cherche d\'abord seul, puis compare avec la solution.</p>';
      finX.forEach(function (k) { fin += exoHtml(id, e.exercices[k], k, p); });
    }
    var f = document.createElement('div'); f.className = 'integre'; f.innerHTML = fin; corps.appendChild(f);
  }
  function exoHtml(id, x, k, p) {
    var fait = !!p.faits[k];
    return '<div class="exo' + (fait ? ' fait' : '') + '"><div class="exo-tete"><span class="exo-n">Exercice ' + (k + 1) + '</span>' +
      (x.type && TYPES[x.type] ? '<span class="exo-type">' + TYPES[x.type] + '</span>' : '') + '</div>' +
      '<h3>' + esc(x.titre) + '</h3>' + x.enonce +
      (x.indice ? '<details class="indice"><summary>Un indice</summary>' + x.indice + '</details>' : '') +
      '<details class="solution"><summary>Voir la solution</summary>' + x.solution + '</details>' +
      '<label class="exo-fait"><input type="checkbox" data-chap="' + id + '" data-exo="' + k + '"' + (fait ? ' checked' : '') + '> J\'ai fait cet exercice</label></div>';
  }
  function libelles(q) { return q.vf !== undefined ? ['Vrai', 'Faux'] : q.choix; }
  // Ordre d'affichage des choix : mélangé, mais toujours le même pour une question donnée
  // (la bonne réponse n'est pas toujours au même endroit ; Vrai/Faux restent dans cet ordre).
  var chapCourant = '';
  function ordre(q, k, n) {
    var idx = []; for (var i = 0; i < n; i++) idx.push(i);
    if (q.vf !== undefined) return idx;
    var h = 2166136261, cle = chapCourant + '#' + k + '#' + q.q;
    for (var j = 0; j < cle.length; j++) { h ^= cle.charCodeAt(j); h = Math.imul(h, 16777619) >>> 0; }
    for (var m = n - 1; m > 0; m--) { h = Math.imul(h ^ (h >>> 15), 2246822519) >>> 0; var r = h % (m + 1), t = idx[m]; idx[m] = idx[r]; idx[r] = t; }
    return idx;
  }
  function question(q, k, rep) {
    var repondu = rep !== undefined, ok = repondu && estBonne(q, rep);
    var h = '<div class="question' + (repondu ? (ok ? ' juste' : ' faux') : '') + '" data-q="' + k + '">' +
            '<p class="enonce"><span class="qn">' + (k + 1) + '.</span> ' + (q.vf !== undefined ? '<span class="vf">Vrai ou faux ?</span> ' : '') + q.q + '</p><div class="choix' + (q.vf !== undefined ? ' choix-vf' : '') + '">';
    var libs = libelles(q);
    ordre(q, k, libs.length).forEach(function (i) {
      var txt = libs[i], cls = '';
      if (repondu) { if (estBonne(q, i)) cls = ' bon'; else if (i === rep) cls = ' mauvais'; }
      h += '<button type="button" class="opt' + cls + '" data-i="' + i + '"' + (repondu ? ' disabled' : '') + '>' + txt + '</button>';
    });
    h += '</div>';
    if (repondu) {
      var bonneTxt = libelles(q)[q.vf !== undefined ? (q.vf ? 0 : 1) : q.bonne];
      h += '<div class="correction"><b>' + (ok ? 'Bonne réponse.' : 'Pas tout à fait. La bonne réponse : ' + bonneTxt + '.') + '</b> ' + q.explication + '</div>';
    }
    return h + '</div>';
  }
  function bilan(e, p) {
    var faites = Object.keys(p.rep).length, n = e.quiz.length;
    if (faites < n) return '<span class="mute">' + faites + ' / ' + n + ' questions répondues' + (p.best !== undefined ? ' · meilleur score : ' + p.best + ' / ' + n : '') + '</span>';
    var b = bonnes(e, p.rep), msg = b === n ? 'Tout juste.' : b / n >= SEUIL ? 'Chapitre acquis.' : 'Relis les passages des questions manquées, puis recommence.';
    return '<b>Score : ' + b + ' / ' + n + '</b> · ' + msg + (p.best !== undefined && p.best > b ? ' (meilleur score : ' + p.best + ' / ' + n + ')' : '') +
           ' <button type="button" class="btn recommencer" data-chap="' + e.id + '">Recommencer le quiz</button>';
  }
  contenu.addEventListener('click', function (ev) {
    var b = ev.target.closest('.opt');
    if (b && !b.disabled) {
      var zone = b.closest('.quizz'), id = zone.getAttribute('data-chap'), e = exos[id];
      var qd = b.closest('.question'), k = +qd.getAttribute('data-q'), i = +b.getAttribute('data-i');
      majProg(id, function (p) {
        p.rep[k] = i;
        if (Object.keys(p.rep).length === e.quiz.length) {
          var sc = bonnes(e, p.rep);
          if (p.best === undefined || sc > p.best) p.best = sc;
          p.dernier = sc; p.date = aujourdhui();
        }
      });
      var p = progDe(id);
      chapCourant = id;
      var tmp = document.createElement('div'); tmp.innerHTML = question(e.quiz[k], k, i);
      var neuf = tmp.firstChild; qd.parentNode.replaceChild(neuf, qd);
      var bl = contenu.querySelector('.bilan'); if (bl) bl.innerHTML = bilan(e, p);
      var opt = neuf.querySelector('.opt.bon'); if (opt) opt.focus({ preventScroll: true });
      construireSommaire();
      return;
    }
    var r = ev.target.closest('.recommencer');
    if (r) {
      majProg(r.getAttribute('data-chap'), function (p) { p.rep = {}; });
      afficher(); construireSommaire();
      var z = contenu.querySelector('.quizz .question'); if (z) z.scrollIntoView();
      return;
    }
    var eff = ev.target.closest('#effacer');
    if (eff) {
      if (eff.getAttribute('data-ok') !== '1') { eff.setAttribute('data-ok', '1'); eff.textContent = 'Cliquer encore pour confirmer'; return; }
      try { localStorage.removeItem(CLE); } catch (e2) {}
      construireSommaire(); afficher();
    }
  });
  contenu.addEventListener('change', function (ev) {
    var c = ev.target;
    if (!c.matches('.exo-fait input')) return;
    var id = c.getAttribute('data-chap'), k = c.getAttribute('data-exo');
    majProg(id, function (p) { if (c.checked) p.faits[k] = true; else delete p.faits[k]; });
    c.closest('.exo').classList.toggle('fait', c.checked);
  });

  function pageProgression() {
    var prog = lireProg(), nums = numeros(), lignes = '', nbOk = 0, nbRevoir = 0, nbChap = 0, exoFaits = 0, exoTotal = 0;
    plan.forEach(function (p) {
      if (p.partie) { lignes += '<tr class="partie"><td colspan="4">' + esc(p.partie) + '</td></tr>'; return; }
      var n = nums[p.id];
      var e = exos[p.id]; if (!e) return;
      nbChap++;
      var pr = prog[p.id] || {}, st = etat(p.id), nf = Object.keys(pr.faits || {}).length, ne = (e.exercices || []).length;
      exoFaits += nf; exoTotal += ne;
      if (st.code === 'ok') nbOk++; else if (st.code === 'revoir') nbRevoir++;
      lignes += '<tr><td><a href="#/' + p.id + '"><span class="n">' + n + '</span> ' + esc(p.titre) + '</a></td>' +
        '<td class="num">' + (pr.best !== undefined ? pr.best + ' / ' + e.quiz.length : '–') + '</td>' +
        '<td class="num">' + nf + ' / ' + ne + '</td>' +
        '<td><span class="etat ' + st.code + '">' + st.texte + '</span>' + (pr.date ? '<small>' + dateFr(pr.date) + '</small>' : '') + '</td></tr>';
    });
    var pct = nbChap ? Math.round(nbOk / nbChap * 100) : 0;
    return '<div class="page progression"><p class="fil"><a href="#/">Cours</a> / Progression</p><h1>Ma progression</h1>' +
      '<p class="chapo">Le meilleur score de chaque quiz et les exercices que tu as cochés. Un chapitre est « acquis » à partir de ' + Math.round(SEUIL * 100) + ' % de bonnes réponses.</p>' +
      '<div class="resume-prog"><div><b>' + nbOk + '</b> / ' + nbChap + '<small>chapitres acquis</small></div>' +
      '<div><b>' + nbRevoir + '</b><small>à revoir</small></div><div><b>' + exoFaits + '</b> / ' + exoTotal + '<small>exercices faits</small></div></div>' +
      '<div class="barre" role="img" aria-label="' + pct + ' % des chapitres acquis"><span style="width:' + pct + '%"></span></div>' +
      '<table class="tab-prog"><thead><tr><th>Chapitre</th><th>Quiz</th><th>Exercices</th><th>État</th></tr></thead><tbody>' + lignes + '</tbody></table>' +
      '<p class="mute">La progression est enregistrée dans ce navigateur uniquement (localStorage) : elle n\'est envoyée nulle part, et un autre navigateur ou un autre appareil aura la sienne. ' +
      'Ouvrir le cours en double-cliquant sur <code>index.html</code> ou depuis le site donne aussi deux progressions séparées.</p>' +
      '<p><button type="button" class="btn" id="effacer">Effacer ma progression</button></p></div>';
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
  var restants = liste.length * 2;
  function fini() { if (--restants <= 0) { pret = true; construireSommaire(); afficher(); } }
  liste.forEach(function (p) {
    var s = document.createElement('script');
    s.src = 'chapitres/' + p.fichier; s.onload = fini; s.onerror = fini;
    document.head.appendChild(s);
    // quiz et exercices du chapitre (fichier facultatif, même nom dans exercices/)
    var x = document.createElement('script');
    x.src = 'exercices/' + p.fichier; x.onload = fini; x.onerror = fini;
    document.head.appendChild(x);
  });
})();
