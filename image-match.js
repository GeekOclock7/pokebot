/* ── image-match.js ─────────────────────────────────────────────────────────
 * Ressemblance entre l'image de référence d'une alerte Vinted et la photo d'une
 * annonce, par points-clés (ORB + homographie RANSAC, OpenCV).
 *
 * Pourquoi : l'ancienne méthode (découpe fixe + hash 64 bits + couleurs moyennes)
 * donnait 56-73 % à tout, bonnes et mauvaises annonces confondues, car sur Vinted
 * la carte est rarement cadrée comme l'image officielle. ORB retrouve les détails
 * de la référence où qu'ils soient dans la photo (position, taille, angle, sleeve).
 * Mesuré sur les alertes existantes (3 oct. 2026) : bonnes annonces 22 à 215
 * points concordants, mauvaises 0 à 9.
 *
 * FIL SÉPARÉ (7 nov. 2026) : OpenCV (WebAssembly) calcule de façon synchrone ; sur le
 * Pi, une comparaison bloquait tout le serveur 1 à 1,7 s à chaque vente détectée (site
 * figé). Le calcul tourne maintenant dans un worker_threads unique et persistant :
 * une comparaison à la fois (file d'attente), 60 s maximum, worker recréé s'il plante
 * ou dépasse le délai. Téléchargement, décodage (sharp) et ORB se font dans le worker.
 * Si le worker ne peut pas démarrer, repli sur le calcul dans le fil principal (ancien
 * comportement). Mêmes réglages et même calcul : mêmes scores qu'avant.
 * ────────────────────────────────────────────────────────────────────────── */

const { isMainThread, parentPort, workerData, Worker } = require('worker_threads');
const axios = require('axios');
const sharp = require('sharp');

// OpenCV chargé à la première comparaison seulement (dans le worker en temps normal)
let _cv = null;
function cvReady() {
  if (!_cv) _cv = (async () => {
    let cv = require('@techstark/opencv-js');
    if (cv instanceof Promise) cv = await cv;
    else if (!cv.Mat) await new Promise(r => { cv.onRuntimeInitialized = r; });
    return cv;
  })();
  return _cv;
}

const MAX_SIDE = 600;        // taille de travail (px) : assez de détails, calcul rapide
const ORB_FEATURES = 1500;
const LOWE_RATIO = 0.75;
const FULL_SCORE_INLIERS = 30; // 30 points concordants ou plus = 100 %
// Zone de l'illustration sur une carte officielle (ratio ~0,716) : le cadre et
// le texte sont communs à toutes les cartes d'un set, seule l'illustration discrimine.
const CARD_ART_CROP = { top: 0.11, bottom: 0.56, left: 0.09, right: 0.91 };

async function fetchImage(url) {
  // maxRedirects: 0 — évite qu'une URL publique ne redirige vers une adresse interne (SSRF)
  const res = await axios.get(url, { responseType: 'arraybuffer', timeout: 15000, maxRedirects: 0 });
  return Buffer.from(res.data);
}

async function extractFeatures(buf, { cropCardArt = false } = {}) {
  const cv = await cvReady();
  let img = sharp(buf);
  if (cropCardArt) {
    const m = await img.metadata();
    img = img.extract({
      left: Math.round(m.width * CARD_ART_CROP.left), top: Math.round(m.height * CARD_ART_CROP.top),
      width: Math.max(1, Math.round(m.width * (CARD_ART_CROP.right - CARD_ART_CROP.left))),
      height: Math.max(1, Math.round(m.height * (CARD_ART_CROP.bottom - CARD_ART_CROP.top))),
    });
  }
  const { data, info } = await img.resize(MAX_SIDE, MAX_SIDE, { fit: 'inside' }).grayscale().raw().toBuffer({ resolveWithObject: true });
  const mat = new cv.Mat(info.height, info.width, cv.CV_8UC1);
  mat.data.set(data);
  const orb = new cv.ORB(ORB_FEATURES);
  const kp = new cv.KeyPointVector();
  const des = new cv.Mat();
  const noMask = new cv.Mat();
  try {
    orb.detectAndCompute(mat, noMask, kp, des);
    const pts = [];
    for (let i = 0; i < kp.size(); i++) { const p = kp.get(i).pt; pts.push([p.x, p.y]); }
    return { des, pts };
  } finally {
    mat.delete(); orb.delete(); kp.delete(); noMask.delete();
  }
}

// Nombre de points de la référence retrouvés dans la photo avec une géométrie cohérente
async function countInliers(ref, cand) {
  const cv = await cvReady();
  if (ref.des.rows < 10 || cand.des.rows < 10) return 0;
  const bf = new cv.BFMatcher(cv.NORM_HAMMING, false);
  const knn = new cv.DMatchVectorVector();
  try {
    bf.knnMatch(ref.des, cand.des, knn, 2);
    const good = [];
    for (let i = 0; i < knn.size(); i++) {
      const pair = knn.get(i);
      if (pair.size() < 2) continue;
      const a = pair.get(0), b = pair.get(1);
      if (a.distance < LOWE_RATIO * b.distance) good.push(a);
    }
    if (good.length < 8) return 0;
    const src = cv.matFromArray(good.length, 1, cv.CV_32FC2, good.flatMap(g => ref.pts[g.queryIdx]));
    const dst = cv.matFromArray(good.length, 1, cv.CV_32FC2, good.flatMap(g => cand.pts[g.trainIdx]));
    const mask = new cv.Mat();
    let inliers = 0;
    try {
      const H = cv.findHomography(src, dst, cv.RANSAC, 5, mask);
      if (!H.empty()) for (let i = 0; i < mask.rows; i++) inliers += mask.data[i] ? 1 : 0;
      H.delete();
    } finally { src.delete(); dst.delete(); mask.delete(); }
    return inliers;
  } finally { bf.delete(); knn.delete(); }
}

// Carte ENTIÈRE (21 oct. 2026) : avec les images officielles TCGdex (600×825) comme référence,
// l'illustration seule ne retrouvait plus rien sur les photos d'annonces (0 point, même pour la
// bonne carte : 70 ventes écartées « photo différente (0 %) » à tort). La carte entière, si :
// mesuré sur 6 cartes, bonne carte 19 à 251 points, autre carte 13 au plus. Le cadre et les
// textes étant en partie communs aux cartes d'un set, son score compte double (60 points = 100 %).
const FULL_CARD_SCORE_INLIERS = 60;
const REF_CACHE_MAX = 300; // références gardées en mémoire (≈ 100 Ko chacune dans OpenCV)

// Points-clés de la référence gardés en mémoire (une image par alerte)
const _refCache = new Map(); // url -> Promise<{ crop, full }>
function getReferenceFeatures(url) {
  if (!_refCache.has(url)) {
    const p = (async () => {
      const buf = await fetchImage(url);
      const m = await sharp(buf).metadata();
      const looksLikeCard = Math.abs(m.width / m.height - 0.716) < 0.05; // sinon : coffret, ETB…
      const full = await extractFeatures(buf);
      const crop = looksLikeCard ? await extractFeatures(buf, { cropCardArt: true }) : null;
      return { crop, full };
    })();
    p.catch(() => _refCache.delete(url)); // réessai au prochain passage si le téléchargement échoue
    _refCache.set(url, p);
    if (_refCache.size > REF_CACHE_MAX) { // la plus ancienne est libérée (mémoire OpenCV)
      const [oldUrl, oldP] = _refCache.entries().next().value;
      _refCache.delete(oldUrl);
      oldP.then(r => { r.full.des.delete(); r.crop?.des.delete(); }).catch(() => {});
    }
  }
  return _refCache.get(url);
}

// 0-100 : meilleur des deux scores (illustration : 30 points = 100 % ; carte entière : 60).
// null = comparaison impossible (image vide, trop petite, illisible) : on ne conclut pas.
async function imageSimilarityLocal(referenceUrl, candidateUrl) {
  const ref = await getReferenceFeatures(referenceUrl);
  const cand = await extractFeatures(await fetchImage(candidateUrl));
  try {
    if (cand.des.rows < 10 || ref.full.des.rows < 10) return null;
    const full = Math.round(await countInliers(ref.full, cand) * 100 / FULL_CARD_SCORE_INLIERS);
    const art = ref.crop ? Math.round(await countInliers(ref.crop, cand) * 100 / FULL_SCORE_INLIERS) : 0;
    return Math.min(100, Math.max(full, art));
  } finally { cand.des.delete(); }
}

// ── Côté worker : reçoit { id, ref, cand }, répond { id, score } ou { id, error } ──
if (!isMainThread && workerData && workerData.imageMatchWorker) {
  parentPort.on('message', async ({ id, ref, cand }) => {
    try { parentPort.postMessage({ id, score: await imageSimilarityLocal(ref, cand) }); }
    catch (e) { parentPort.postMessage({ id, error: String(e && e.message || e) }); }
  });
}

// ── Côté serveur : un worker persistant, une comparaison à la fois ──
const JOB_TIMEOUT_MS = 60000;
// 6 déc. 2026 : OpenCV garde ~100 Mo dans le worker. Sur le Pi (1 Go), cette mémoire poussait le
// reste vers la mémoire d'échange (carte SD) et figeait le site. Le worker est arrêté après
// 3 min sans comparaison et relancé à la suivante (chargement en arrière-plan, mêmes scores).
const WORKER_IDLE_MS = 3 * 60000;
let _worker = null, _workerBroken = 0, _seq = 0, _current = null, _idleTimer = null;
const _queue = [];
function armIdleStop() {
  clearTimeout(_idleTimer);
  _idleTimer = setTimeout(() => {
    if (_current || _queue.length || !_worker) return;
    const w = _worker; _worker = null; // retiré avant terminate : arrêt voulu, non compté comme panne
    w.terminate().catch(() => {});
  }, WORKER_IDLE_MS);
  _idleTimer.unref?.();
}

function startWorker() {
  const w = new Worker(__filename, { workerData: { imageMatchWorker: true } });
  w.unref(); // n'empêche pas l'arrêt du serveur
  w.on('message', msg => {
    if (!_current || msg.id !== _current.id) return;
    const job = _current; _current = null; clearTimeout(job.timer);
    if (msg.error !== undefined) job.reject(new Error(msg.error)); else job.resolve(msg.score);
    pump();
  });
  const dead = err => {
    if (_worker !== w) return;
    _worker = null;
    if (_current) { const job = _current; _current = null; clearTimeout(job.timer); job.reject(err || new Error('worker image arrêté')); }
    pump();
  };
  // Arrêt imprévu (plantage, mémoire) : compté ; après 5, repli définitif sur le fil principal.
  // Un arrêt voulu (délai dépassé → terminate) a déjà retiré _worker et n'est pas compté.
  w.on('error', e => { if (_worker === w) { _workerBroken++; console.error('⚠️ worker image-match :', e.message); } dead(e); });
  w.on('exit', code => { if (_worker === w) _workerBroken++; dead(new Error(`worker image arrêté (code ${code})`)); });
  return w;
}

function pump() {
  if (!_current && !_queue.length) { if (_worker) armIdleStop(); return; }
  if (_current || !_queue.length) return;
  clearTimeout(_idleTimer);
  const job = _queue.shift();
  if (!_worker) {
    try { if (_workerBroken < 5) _worker = startWorker(); } catch (e) { _workerBroken = 99; console.error('⚠️ worker image-match impossible :', e.message); }
  }
  if (!_worker) { // repli : ancien calcul, dans le fil principal
    imageSimilarityLocal(job.ref, job.cand).then(job.resolve, job.reject).finally(pump);
    return;
  }
  _current = job;
  job.timer = setTimeout(() => {
    if (_current !== job) return;
    _current = null;
    job.reject(new Error('comparaison d\'image : délai de 60 s dépassé'));
    const w = _worker; _worker = null;
    if (w) w.terminate().catch(() => {}); // recréé à la prochaine comparaison
    pump();
  }, JOB_TIMEOUT_MS);
  job.timer.unref?.();
  _worker.postMessage({ id: job.id, ref: job.ref, cand: job.cand });
}

function imageSimilarity(referenceUrl, candidateUrl) {
  return new Promise((resolve, reject) => {
    _queue.push({ id: ++_seq, ref: String(referenceUrl), cand: String(candidateUrl), resolve, reject });
    pump();
  });
}

module.exports = { imageSimilarity, imageSimilarityLocal };
