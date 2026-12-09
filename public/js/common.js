/* ── COMMON.JS — shared globals, constants, utilities ── */

// Ajoute automatiquement l'en-tête anti-avertissement ngrok, mais SEULEMENT sur
// nos propres appels (même origine) — sans ça, quand le site est exposé via un
// tunnel ngrok gratuit, ngrok intercepte aussi les appels API (pas juste le
// premier chargement de page) et renvoie sa page d'avertissement HTML à la
// place du JSON attendu, ce qui bloque chaque onglet sur "Chargement..."
// indéfiniment. On exclut les requêtes vers un autre domaine (TCGdex,
// pokemontcg.io...) : un en-tête personnalisé dessus déclenche un preflight
// CORS que ces API ne whitelistent pas, et la requête est bloquée par le
// navigateur ("Load failed") — c'est exactement ce que ça cassait avant ce fix.
(function() {
  const originalFetch = window.fetch;
  window.fetch = function(input, init) {
    init = init || {};
    let url = '';
    try { url = typeof input === 'string' ? input : input.url; } catch {}
    let sameOrigin = true;
    try { sameOrigin = new URL(url, window.location.href).origin === window.location.origin; } catch {}
    if (sameOrigin) {
      const headers = new Headers(init.headers || (input instanceof Request ? input.headers : undefined));
      if (!headers.has('ngrok-skip-browser-warning')) headers.set('ngrok-skip-browser-warning', 'true');
      init = { ...init, headers };
    }
    return originalFetch(input, init);
  };
})();

const API = window.location.origin;

// ── Shared channel state ──
let allCh = [], selId = '', selName = '';

// ── History & favorites globals ──
let history = JSON.parse(localStorage.getItem('pb-history') || '[]');
let favorites = JSON.parse(localStorage.getItem('pb-favorites') || '[]');
let _histData = JSON.parse(localStorage.getItem('pb-history-data') || '{}');
let schedCards = JSON.parse(localStorage.getItem('pb-sched-cards') || '[]');

// ── Auth ──
let _currentUser = null;

// ── Lazy-load tracking ──
const _tabLoaded = new Set();

// ── SERIES_DB ──
const SERIES_DB = [
  // ── MÉGA-ÉVOLUTION ───────────────────────────────────────────
  { id:'meg04', apiId:'me4',    nameEn:'Chaos Rising',        name:'Chaos Ascendant',           prefix:'meg', total:98,  era:'Méga', channel:'me04-chaos-ascendant' },
  { id:'meg03', apiId:'me3',    nameEn:'Perfect Order',       name:'Équilibre Parfait',         prefix:'meg', total:122, era:'Méga', channel:'me03-équilibre-parfait' },
  { id:'meg05', apiId:'me2pt5', nameEn:'Ascended Heroes',     name:'Héros Transcendants',       prefix:'meg', total:69,  era:'Méga', channel:'me02-5-héros-transcendants' },
  { id:'meg02', apiId:'me2',    nameEn:'Phantasmal Flames',   name:'Flammes Fantasmagoriques',  prefix:'meg', total:119, era:'Méga', channel:'me02-flammes-fantasmagoriques' },
  { id:'meg01', apiId:'me1',    nameEn:'Mega Evolution',      name:'Méga-Évolution',            prefix:'meg', total:132, era:'Méga', channel:'me01-méga-évolution' },

  // ── ÉCARLATE & VIOLET ────────────────────────────────────────
  { id:'ev01',   apiId:'sv1', nameEn:'Scarlet & Violet',     name:'Écarlate et Violet',              prefix:'ev', total:198, channel:'ev01-ecarlate-et-violet',          era:'EV' },
  { id:'ev02',   apiId:'sv2', nameEn:'Paldea Evolved',     name:'Évolutions à Paldea',             prefix:'ev', total:193, channel:'ev02-evolutions-a-paldea',          era:'EV' },
  { id:'ev03',   apiId:'sv3', nameEn:'Obsidian Flames',     name:'Flammes Obsidiennes',             prefix:'ev', total:197, channel:'ev03-flammes-obsidiennes',          era:'EV' },
  { id:'ev03.5', apiId:'sv3pt5', nameEn:'151',  name:'Écarlate et Violet 151',          prefix:'ev', total:165, channel:'ev03-5-151',                        era:'EV' },
  { id:'ev04',   apiId:'sv4', nameEn:'Paradox Rift',     name:'Faille Paradoxe',                 prefix:'ev', total:182, channel:'ev04-faille-paradoxe',              era:'EV' },
  { id:'ev04.5', apiId:'sv4pt5', nameEn:'Paldean Fates',  name:'Destinées de Paldea',             prefix:'ev', total:91,  channel:'ev04-5-destinees-de-paldea',        era:'EV' },
  { id:'ev05',   apiId:'sv5', nameEn:'Temporal Forces',     name:'Forces Temporelles',              prefix:'ev', total:162, channel:'ev05-forces-temporelles',           era:'EV' },
  { id:'ev06',   apiId:'sv6', nameEn:'Twilight Masquerade',     name:'Mascarade Crépusculaire',         prefix:'ev', total:167, channel:'ev06-mascarade-crepusculaire',      era:'EV' },
  { id:'ev06.5', apiId:'sv6pt5', nameEn:'Twilight Masquerade',  name:'Fable Nébuleuse',                 prefix:'ev', total:193, channel:'ev06-5-fable-nebuleuse',            era:'EV' },
  { id:'ev07',   apiId:'sv7', nameEn:'Stellar Crown',     name:'Couronne Stellaire',              prefix:'ev', total:175, channel:'ev07-couronne-stellaire',           era:'EV' },
  { id:'ev08',   apiId:'sv8', nameEn:'Surging Sparks',     name:'Étincelles Déferlantes',          prefix:'ev', total:191, channel:'ev08-etincelles-deferlantes',       era:'EV' },
  { id:'ev08.5', apiId:'sv8pt5', nameEn:'Prismatic Evolutions',  name:'Évolutions Prismatiques',         prefix:'ev', total:131, channel:'ev08-5-evolutions-prismatiques',    era:'EV' },
  { id:'ev09',   apiId:'sv9', nameEn:'Journey Together',     name:'Aventures Ensemble',              prefix:'ev', total:131, channel:'ev09-aventures-ensemble',           era:'EV' },
  { id:'ev10',   apiId:'sv10', nameEn:'Destined Rivals',    name:'Rivaux Prédestinés',              prefix:'ev', total:131, channel:'ev10-rivaux-predestines',           era:'EV' },
  { id:'ev10.5', apiId:'sv10pt5', nameEn:'White Flare', namesEn:['White Flare','Black Bolt'], name:'Foudre Noire et Flamme Blanche',  prefix:'ev', total:131, channel:'ev10-5-foudre-noire-et-flamme-b',  era:'EV' },

  // ── ÉPÉE & BOUCLIER ─────────────────────────────────────────
  { id:'eb12.5', apiId:'swsh125', nameEn:'Crown Zenith',      name:'Zénith Suprême',       prefix:'eb', total:189, tgTotal:30, era:'EB', channel:'eb12-5-zénith-suprême' },
  { id:'eb12',   apiId:'swsh12',  nameEn:'Silver Tempest',    name:'Tempête Argentée',     prefix:'eb', total:195, tgTotal:30, era:'EB', channel:'eb12-tempête-argentée' },
  { id:'eb11',   apiId:'swsh11',  nameEn:'Lost Origin',       name:'Origine Perdue',       prefix:'eb', total:196, tgTotal:30, era:'EB', channel:'eb11-origine-perdue' },
  { id:'eb10',   apiId:'swsh10',  nameEn:'Astral Radiance',   name:'Astres Radieux',       prefix:'eb', total:189, tgTotal:30, era:'EB', channel:'eb10-astres-radieux' },
  { id:'eb09',   apiId:'swsh9',   nameEn:'Brilliant Stars',   name:'Stars Étincelantes',   prefix:'eb', total:172, tgTotal:30, era:'EB', channel:'eb09-stars-étincelantes' },
  { id:'eb08',   apiId:'swsh8',   nameEn:'Fusion Strike',     name:'Poing de Fusion',      prefix:'eb', total:264, tgTotal:30, era:'EB', channel:'eb08-poing-de-fusion' },
  { id:'eb07.5', apiId:'swsh75',  nameEn:'Celebrations',      name:'Célébrations',         prefix:'eb', total:50,  era:'EB',   channel:'eb07-5-célébrations' },
  { id:'eb07',   apiId:'swsh7',   nameEn:'Evolving Skies',    name:'Évolution Céleste',    prefix:'eb', total:203, era:'EB',   channel:'eb07-évolution-céleste' },
  { id:'eb06',   apiId:'swsh6',   nameEn:'Chilling Reign',    name:'Règne de Glace',       prefix:'eb', total:198, era:'EB',   channel:'eb06-règne-de-glace' },
  { id:'eb05',   apiId:'swsh5',   nameEn:'Battle Styles',     name:'Styles de Combat',     prefix:'eb', total:163, era:'EB',   channel:'eb05-styles-de-combat' },
  { id:'eb04.5', apiId:'swsh45',  nameEn:'Shining Fates',     name:'Destinées Radieuses',  prefix:'eb', total:73,  era:'EB',   channel:'eb04-5-destinées-radieuses' },
  { id:'eb04',   apiId:'swsh4',   nameEn:'Vivid Voltage',     name:'Voltage Éclatant',     prefix:'eb', total:185, era:'EB',   channel:'eb04-voltage-éclatant' },
  { id:'eb03.5', apiId:'swsh35',  nameEn:"Champion's Path",   name:'La Voie du Maître',    prefix:'eb', total:73,  era:'EB',   channel:'eb03-5-la-voie-du-maître' },
  { id:'eb03',   apiId:'swsh3',   nameEn:'Darkness Ablaze',   name:'Ténèbres Embrasées',   prefix:'eb', total:189, era:'EB',   channel:'eb03-ténèbres-embrasées' },
  { id:'eb02',   apiId:'swsh2',   nameEn:'Rebel Clash',       name:'Clash des Rebelles',   prefix:'eb', total:192, era:'EB',   channel:'eb02-clash-des-rebelles' },
  { id:'eb01',   apiId:'swsh1',   nameEn:'Sword & Shield',    name:'Épée et Bouclier',     prefix:'eb', total:202, era:'EB',   channel:'eb01-épée-et-bouclier' },
  { id:'pgo',    apiId:'pgo',                                 name:'Pokémon GO',           prefix:'eb', total:88,  era:'EB',   channel:'eb10-5-pokémon-go' },

  // ── SOLEIL & LUNE ───────────────────────────────────────────
  { id:'sl12',   apiId:'sm12',  nameEn:'Cosmic Eclipse',    name:'Éclipse Cosmique',       prefix:'sl', total:236, era:'SL', channel:'sl12-éclipse-cosmique' },
  { id:'sl11.5', apiId:'sm115', nameEn:'Hidden Fates',      name:'Destinées Occultes',     prefix:'sl', total:68,  era:'SL', channel:'sl11-5-destinées-occultes' },
  { id:'sl11',   apiId:'sm11',  nameEn:'Unified Minds',     name:'Harmonie des Esprits',   prefix:'sl', total:202, era:'SL', channel:'sl11-harmonie-des-esprits' },
  { id:'sl10',   apiId:'sm10',  nameEn:'Unbroken Bonds',    name:'Alliance Infaillible',   prefix:'sl', total:210, era:'SL', channel:'sl10-alliance-infaillible' },
  { id:'sl09',   apiId:'sm9',   nameEn:'Team Up',           name:'Duo de Choc',            prefix:'sl', total:181, era:'SL', channel:'sl09-duo-de-choc' },
  { id:'sl08',   apiId:'sm8',   nameEn:'Lost Thunder',      name:'Tonnerre Perdu',         prefix:'sl', total:214, era:'SL', channel:'sl08-tonnerre-perdu' },
  { id:'sl07.5', apiId:'sm75',  nameEn:'Dragon Majesty',    name:'Majesté des Dragons',    prefix:'sl', total:70,  era:'SL', channel:'sl07-5-majesté-des-dragons' },
  { id:'sl07',   apiId:'sm7',   nameEn:'Celestial Storm',   name:'Tempête Céleste',        prefix:'sl', total:168, era:'SL', channel:'sl07-tempête-céleste' },
  { id:'sl06',   apiId:'sm6',   nameEn:'Forbidden Light',   name:'Lumière Interdite',      prefix:'sl', total:131, era:'SL', channel:'sl06-lumière-interdite' },
  { id:'sl05',   apiId:'sm5',   nameEn:'Ultra Prism',       name:'Ultra-Prisme',           prefix:'sl', total:156, era:'SL', channel:'sl05-ultra-prisme' },
  { id:'sl04',   apiId:'sm4',   nameEn:'Crimson Invasion',  name:'Invasion Carmin',        prefix:'sl', total:111, era:'SL', channel:'sl04-invasion-carmin' },
  { id:'sl03.5', apiId:'sm35',  nameEn:'Shining Legends',   name:'Légendes Brillantes',    prefix:'sl', total:73,  era:'SL', channel:'sl03-5-légendes-brillantes' },
  { id:'sl03',   apiId:'sm3',   nameEn:'Burning Shadows',   name:'Ombres Ardentes',        prefix:'sl', total:147, era:'SL', channel:'sl03-ombres-ardentes' },
  { id:'sl02',   apiId:'sm2',   nameEn:'Guardians Rising',  name:'Gardiens Ascendants',    prefix:'sl', total:145, era:'SL', channel:'sl02-gardiens-ascendants' },
  { id:'sl01',   apiId:'sm1',   nameEn:'Sun & Moon',        name:'Soleil et Lune',         prefix:'sl', total:149, era:'SL', channel:'sl01-soleil-et-lune' },

  // ── XY ───────────────────────────────────────────────────────
  { id:'xy11',  apiId:'xy11', name:'Évolutions',           prefix:'xy', total:108, era:'XY', channel:'xy12-évolutions' },
  { id:'xy10',  apiId:'xy10', name:'Impact des Destins',   prefix:'xy', total:124, era:'XY', channel:'xy10-impact-des-destins' },
  { id:'xy09',  apiId:'xy9',  name:'Offensive Vapeur',     prefix:'xy', total:114, era:'XY', channel:'xy11-offensive-vapeur' },
  { id:'xy08',  apiId:'xy8',  name:'Impulsion TURBO',      prefix:'xy', total:162, era:'XY', channel:'xy08-impulsion-turbo' },
  { id:'xy07',  apiId:'xy7',  name:'Rupture Turbo',        prefix:'xy', total:122, era:'XY', channel:'xy09-rupture-turbo' },
  { id:'xy07b', apiId:'xy7b', name:'Origines Antiques',    prefix:'xy', total:98,  era:'XY', channel:'xy07-origines-antiques' },
  { id:'xy06',  apiId:'xy6',  name:'Ciel Rugissant',       prefix:'xy', total:108, era:'XY', channel:'xy06-ciel-rugissant' },
  { id:'xy05',  apiId:'xy5',  name:'Primo-Choc',           prefix:'xy', total:160, era:'XY', channel:'xy05-primo-choc' },
  { id:'xy04',  apiId:'xy4',  name:'Vigueur Spectrale',    prefix:'xy', total:119, era:'XY', channel:'xy04-vigueur-spectrale' },
  { id:'xy03',  apiId:'xy3',  name:'Poings Furieux',       prefix:'xy', total:111, era:'XY', channel:'xy03-poings-furieux' },
  { id:'xy02',  apiId:'xy2',  name:'Étincelles',           prefix:'xy', total:97,  era:'XY', channel:'xy02-étincelles' },
  { id:'xy01',  apiId:'xy1',  name:'XY',                   prefix:'xy', total:146, era:'XY', channel:'xy01-xy' },
  { id:'gen01', apiId:'g1',   name:'Générations',          prefix:'xy', total:83,  era:'XY', channel:'xy10-5-générations' },
  { id:'dc01',  apiId:'dc1',  name:'Double Danger',        prefix:'xy', total:34,  era:'XY', channel:'xy05-5-double-danger' },

  // ── NOIR & BLANC ────────────────────────────────────────────
  { id:'bw11',  apiId:'bw11', nameEn:'Legendary Treasures',  name:'Legendary Treasures',   prefix:'bw', total:113, era:'BW' },
  { id:'bw10',  apiId:'bw10', nameEn:'Plasma Blast',         name:'Explosion Plasma',       prefix:'bw', total:101, era:'BW' },
  { id:'bw09',  apiId:'bw9',  nameEn:'Plasma Freeze',        name:'Glaciation Plasma',      prefix:'bw', total:116, era:'BW' },
  { id:'bw08',  apiId:'bw8',  nameEn:'Plasma Storm',         name:'Tempête Plasma',         prefix:'bw', total:135, era:'BW' },
  { id:'bw07',  apiId:'bw7',  nameEn:'Boundaries Crossed',   name:'Frontières Franchies',   prefix:'bw', total:149, era:'BW' },
  { id:'bw06.5',apiId:'dv1',  nameEn:'Dragon Vault',         name:'Coffre des Dragons',     prefix:'bw', total:21,  era:'BW' },
  { id:'bw06',  apiId:'bw6',  nameEn:'Dragons Exalted',      name:'Dragons Exaltés',        prefix:'bw', total:124, era:'BW' },
  { id:'bw05',  apiId:'bw5',  nameEn:'Dark Explorers',       name:'Explorateurs Obscurs',   prefix:'bw', total:111, era:'BW' },
  { id:'bw04',  apiId:'bw4',  nameEn:'Next Destinies',       name:'Destinées Futures',      prefix:'bw', total:99,  era:'BW' },
  { id:'bw03',  apiId:'bw3',  nameEn:'Noble Victories',      name:'Nobles Victoires',       prefix:'bw', total:102, era:'BW' },
  { id:'bw02',  apiId:'bw2',  nameEn:'Emerging Powers',      name:'Pouvoirs Émergents',     prefix:'bw', total:98,  era:'BW' },
  { id:'bw01',  apiId:'bw1',  nameEn:'Black & White',        name:'Noir & Blanc',           prefix:'bw', total:114, era:'BW' },

  // ── HGSS ─────────────────────────────────────────────────────
  { id:'col01',  apiId:'col1',  name:"L'Appel des Légendes",        prefix:'col',  total:95,  era:'HGSS' },
  { id:'hgss04', apiId:'hgss4', name:'Triomphe',                    prefix:'hgss', total:102, era:'HGSS' },
  { id:'hgss03', apiId:'hgss3', name:'Indomptable',                 prefix:'hgss', total:90,  era:'HGSS' },
  { id:'hgss02', apiId:'hgss2', name:'Déchaînement',                prefix:'hgss', total:95,  era:'HGSS' },
  { id:'hgss01', apiId:'hgss1', name:'HeartGold SoulSilver',        prefix:'hgss', total:123, era:'HGSS' },

  // ── PLATINE ──────────────────────────────────────────────────
  { id:'pl04', apiId:'pl4', name:'Arceus',                          prefix:'pl', total:99,  era:'Platine' },
  { id:'pl03', apiId:'pl3', name:'Vainqueurs Suprêmes',             prefix:'pl', total:147, era:'Platine' },
  { id:'pl02', apiId:'pl2', name:'Rivaux Émergeants',               prefix:'pl', total:111, era:'Platine' },
  { id:'pl01', apiId:'pl1', name:'Platine',                         prefix:'pl', total:127, era:'Platine' },

  // ── DIAMANT & PERLE ─────────────────────────────────────────
  { id:'dp07', apiId:'pl4', name:'Éveil des Légendes',              prefix:'dp', total:146, era:'DP' },
  { id:'dp06', apiId:'dp6', name:'Duels au Sommet',                 prefix:'dp', total:100, era:'DP' },
  { id:'dp05', apiId:'dp5', name:'Tempête',                         prefix:'dp', total:100, era:'DP' },
  { id:'dp04', apiId:'dp4', name:'Aube Majestueuse',                prefix:'dp', total:100, era:'DP' },
  { id:'dp03', apiId:'dp3', name:'Merveilles Secrètes',             prefix:'dp', total:132, era:'DP' },
  { id:'dp02', apiId:'dp2', name:'Trésors Mystérieux',              prefix:'dp', total:123, era:'DP' },
  { id:'dp01', apiId:'dp1', name:'Diamant et Perle',                prefix:'dp', total:130, era:'DP' },

  // ── EX ───────────────────────────────────────────────────────
  { id:'ex16', apiId:'ex16', name:'EX Gardiens du Pouvoir',         prefix:'ex', total:108, era:'EX' },
  { id:'ex15', apiId:'ex15', name:'EX Île des Dragons',             prefix:'ex', total:101, era:'EX' },
  { id:'ex14', apiId:'ex14', name:'EX Gardiens de Cristal',         prefix:'ex', total:100, era:'EX' },
  { id:'ex13', apiId:'ex13', name:'EX Fantômes Holon',              prefix:'ex', total:110, era:'EX' },
  { id:'ex12', apiId:'ex12', name:"EX Créateurs de Légendes",       prefix:'ex', total:92,  era:'EX' },
  { id:'ex11', apiId:'ex11', name:'EX Espèces Delta',               prefix:'ex', total:113, era:'EX' },
  { id:'ex10', apiId:'ex10', name:'EX Forces Cachées',              prefix:'ex', total:115, era:'EX' },
  { id:'ex09', apiId:'ex9',  name:'EX Émeraude',                    prefix:'ex', total:106, era:'EX' },
  { id:'ex08', apiId:'ex8',  name:'EX Deoxys',                      prefix:'ex', total:107, era:'EX' },
  { id:'ex07', apiId:'ex7',  name:'EX Team Rocket Returns',         prefix:'ex', total:109, era:'EX' },
  { id:'ex06', apiId:'ex6',  name:'EX Rouge Feu Vert Feuille',      prefix:'ex', total:116, era:'EX' },
  { id:'ex05', apiId:'ex5',  name:'EX Légendes Oubliées',           prefix:'ex', total:101, era:'EX' },
  { id:'ex04', apiId:'ex4',  name:'EX Team Magma vs Aqua',          prefix:'ex', total:95,  era:'EX' },
  { id:'ex03', apiId:'ex3',  name:'EX Dragon',                      prefix:'ex', total:97,  era:'EX' },
  { id:'ex02', apiId:'ex2',  name:'EX Tempête de Sable',            prefix:'ex', total:100, era:'EX' },
  { id:'ex01', apiId:'ex1',  name:'EX Rubis & Saphir',              prefix:'ex', total:109, era:'EX' },

  // ── WIZARDS ──────────────────────────────────────────────────
  { id:'wi04',  apiId:'ecard3', name:'Skyridge',                    prefix:'base', total:182, era:'Wizards' },
  { id:'wi03',  apiId:'ecard2', name:'Aquapolis',                   prefix:'base', total:186, era:'Wizards' },
  { id:'wi02',  apiId:'ecard1', name:'Expédition',                  prefix:'base', total:165, era:'Wizards' },
  { id:'wi01',  apiId:'base6',  name:'Légendaire',                  prefix:'base', total:110, era:'Wizards' },
  { id:'neo4',  apiId:'neo4',   name:'Neo Destiny',                 prefix:'neo',  total:105, era:'Wizards' },
  { id:'neo3',  apiId:'neo3',   name:'Neo Revelation',              prefix:'neo',  total:64,  era:'Wizards' },
  { id:'neo2',  apiId:'neo2',   name:'Neo Discovery',               prefix:'neo',  total:75,  era:'Wizards' },
  { id:'neo1',  apiId:'neo1',   name:'Neo Genesis',                 prefix:'neo',  total:111, era:'Wizards' },
  { id:'base6', apiId:'gym2',   name:'Gym Challenge',               prefix:'base', total:132, era:'Wizards' },
  { id:'base5', apiId:'gym1',   name:'Gym Heroes',                  prefix:'base', total:132, era:'Wizards' },
  { id:'base4', apiId:'base4',  name:'Team Rocket',                 prefix:'base', total:82,  era:'Wizards' },
  { id:'base3', apiId:'base3',  name:'Fossile',                     prefix:'base', total:62,  era:'Wizards' },
  { id:'base2', apiId:'base2',  name:'Jungle',                      prefix:'base', total:64,  era:'Wizards' },
  { id:'base1', apiId:'base1',  name:'Série de Base',               prefix:'base', total:102, era:'Wizards' },
];

const SERIE_KEYWORDS = {
  'wi01':   ['légendaire','legendary collection'],
  'wi02':   ['expédition','expedition'],
  'wi03':   ['aquapolis'],
  'wi04':   ['skyridge'],
  'ex01':   ['rubis saphir','ruby sapphire'],
  'ex02':   ['tempête de sable','sandstorm'],
  'ex03':   ['ex dragon'],
  'ex04':   ['magma aqua','team magma','team aqua'],
  'ex05':   ['légendes oubliées','hidden legends'],
  'ex06':   ['rouge feu','vert feuille','firered','leafgreen'],
  'ex07':   ['team rocket returns','rocket returns'],
  'ex08':   ['deoxys'],
  'ex09':   ['émeraude','emerald'],
  'ex10':   ['forces cachées','unseen forces'],
  'ex11':   ['espèces delta','delta species'],
  'ex12':   ['créateurs de légendes','legend maker'],
  'ex13':   ['fantômes holon','holon phantoms'],
  'ex14':   ['gardiens de cristal','crystal guardians'],
  'ex15':   ['île des dragons','dragon frontiers'],
  'ex16':   ['gardiens du pouvoir','power keepers'],
  'dp03':   ['merveilles secrètes','mysterious treasures','secret wonders'],
  'dp06':   ['duels au sommet','great encounters'],
  'pl01':   ['platine','platinum'],
  'pl02':   ['rivaux émergeants','rising rivals'],
  'pl03':   ['vainqueurs suprêmes','supreme victors'],
  'pl04':   ['arceus'],
  'col01':  ["appel des légendes","call of legends"],
  'bw07':   ['explosion plasma','plasma blast'],
  'bw08':   ['explorateurs obscurs','dark explorers'],
  'bw09':   ['dragons exaltés','dragons exalted'],
  'bw10':   ['coffre des dragons','dragon vault'],
  'bw11':   ['frontières franchies','boundaries crossed'],
  'bw12':   ['legendary treasures'],
  'xy06':   ['ciel rugissant','roaring skies'],
  'xy09':   ['offensive vapeur','steam siege'],
  'xy10':   ['impact des destins','fates collide'],
  'xy11':   ['évolutions','evolutions'],
  'gen01':  ['générations','generations'],
  'dc01':   ['double danger','double crisis'],
  'cri01':  ['chaos ascendant','breakpoint'],
  'por01':  ['équilibre parfait','breakthrough'],
  'asc01':  ['héros transcendants','ancient origins'],
  'pfl01':  ['flammes fantasmagoriques','phantom forces'],
  'meg01':  ['méga-évolution','mega evolution','radiant'],
  'meg02':  ['méga-évolution énergies','primal clash'],
  'sl03.5': ['légendes brillantes','shining legends'],
  'sl07.5': ['majesté des dragons','dragon majesty'],
  'sl11.5': ['destinées occultes','hidden fates'],
  'sl01':   ['soleil et lune','sun moon'],
  'sl02':   ['gardiens ascendants','guardians rising'],
  'sl03':   ['ombres ardentes','burning shadows'],
  'sl04':   ['invasion carmin','crimson invasion'],
  'sl05':   ['ultra-prisme','ultra prism'],
  'sl06':   ['lumière interdite','forbidden light'],
  'sl07':   ['tempête céleste','celestial storm'],
  'sl08':   ['tonnerre perdu','lost thunder'],
  'sl09':   ['duo de choc','team up'],
  'sl10':   ['alliance infaillible','unbroken bonds'],
  'sl11':   ['harmonie des esprits','unified minds'],
  'sl12':   ['éclipse cosmique','cosmic eclipse'],
  'eb03.5': ['voie du maître',"champion's path"],
  'eb04.5': ['destinées radieuses','shining fates'],
  'eb06':   ['règne de glace','chilling reign'],
  'eb07.5': ['célébrations','celebrations','25th'],
  'eb12':   ['tempête argentée','silver tempest'],
  'eb12.5': ['zénith suprême','crown zenith'],
  'pgo':    ['pokémon go'],
  'eb01':   ['épée et bouclier','sword shield'],
  'eb02':   ['clash des rebelles','rebel clash'],
  'eb03':   ['ténèbres embrasées','darkness ablaze'],
  'eb04':   ['voltage éclatant','vivid voltage'],
  'eb05':   ['styles de combat','battle styles'],
  'eb07':   ['évolution céleste','evolving skies'],
  'eb08':   ['poing de fusion','fusion strike'],
  'eb09':   ['stars étincelantes','brilliant stars'],
  'eb10':   ['astres radieux','astral radiance'],
  'eb11':   ['origine perdue','lost origin'],
  'ev03.5': ['151','kanto'],
  'ev04.5': ['destinées de paldea','paldean fates'],
  'ev06.5': ['couronne stellaire','stellar crown'],
  'ev07':   ['fable nébuleuse','twilight masquerade'],
  'ev07.5': ['étincelles déferlantes','surging sparks'],
  'ev08':   ['rivalités destinées','journey together'],
  'ev08.5': ['aventures ensemble','breaker points'],
  'ev09':   ['évolutions prismatiques','prismatic evolutions'],
  'ev09.5': ['foudre noire','flamme blanche','black lightning','white flame'],
  'ev01':   ['écarlate et violet','scarlet violet'],
  'ev02':   ['évolutions à paldea','paldea evolved'],
  'ev03':   ['flammes obsidiennes','obsidian flames'],
  'ev04':   ['faille paradoxe','paradox rift'],
  'ev05':   ['forces temporelles','temporal forces'],
  'ev06':   ['mascarade crépusculaire'],
  'xy01':   ['xy'],
  'bw01':   ['noir blanc','black white'],
};

/* ── ESCAPE HTML (anti-XSS) ── */
// Indice de confiance de l'estimation (cote.js : nombre de ventes, écart des prix, fraîcheur)
const CONFIDENCE_COLOR = { haute: 'var(--green)', moyenne: 'var(--fire2)', faible: 'var(--red)' };
function confidenceText(est) {
  const c = est?.confidence;
  if (!c) return '';
  const why = c.reason ? ` (${c.reason})` : c.spread != null ? ` (prix à ±${Math.round(c.spread / 2)} %)` : '';
  return `<span style="color:${CONFIDENCE_COLOR[c.level] || 'var(--t2)'}">Confiance ${c.level}${why}</span>`;
}

// Cote sur moins de 5 ventes (8 déc. 2026) : « peu fiable » affiché clairement partout où la cote apparaît
const COTE_MIN_SALES = 5;
function lowSalesHtml(est, long = false) {
  const n = est?.count || 0;
  if (!n || n >= COTE_MIN_SALES) return '';
  return `<span class="ct-warn" title="Moins de ${COTE_MIN_SALES} ventes : la cote peut être loin du vrai prix">${long ? `Cote peu fiable : ${n} vente${n > 1 ? 's' : ''} seulement` : 'peu fiable'}</span>`;
}
// Ventes d'annonces eBay qui acceptaient les offres : le prix payé a pu être plus bas (eBay ne le publie pas)
function offersText(est) {
  const n = est?.offers || 0;
  return n ? `${n} vente${n > 1 ? 's' : ''} avec offre possible ou acceptée (prix affiché gardé, prix payé peut-être plus bas)` : '';
}

// Ancienneté de la dernière vente prise dans la cote (8 déc. 2026) : « aujourd'hui », « hier », « il y a 5 j »
function lastSaleText(at) {
  if (!at) return '';
  const d0 = new Date(); d0.setHours(0, 0, 0, 0);
  const days = Math.max(0, Math.ceil((d0.getTime() - at) / 86400000));
  return days === 0 ? 'aujourd\'hui' : days === 1 ? 'hier' : `il y a ${days} j`;
}

// Valeur texte passée en argument d'un onclick="..." : escHtml seul ne suffit pas
// (le navigateur redécode &#039; en ' avant d'exécuter le code) → chaîne JSON échappée.
function jsArg(v) { return escHtml(JSON.stringify(String(v ?? ''))); }

// Prix au format français partout : 13,00 € (avant : €13.00, 13.00 €, 13,00 € selon les pages).
// d = nombre de décimales ; une autre devise que l'euro garde son symbole devant.
function fmtEur(v, cur, d = 2) {
  if (v == null || v === '' || isNaN(Number(v))) return '—';
  const n = Number(v).toLocaleString('fr-FR', { minimumFractionDigits: d, maximumFractionDigits: d });
  return !cur || cur === '€' || cur === 'EUR' ? n + ' €' : cur + n;
}

function escHtml(str) {
  return String(str||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#039;');
}

// Numéros de carte (règle du user, 21 oct. 2026) : numéro à préfixe de lettres → lettres
// gardées, « /total » retiré (TG20/30 → TG20, GG35/GG70 → GG35, SV107/SV122 → SV107,
// « SVP 044 » → SVP044) ; les numéros classiques restent « 152/128 ». Même règle côté serveur.
function normCardNumber(num) {
  const s = String(num || '').trim();
  const m = s.match(/^([A-Za-z]{1,5})[\s-]*(\d{1,4}[a-z]?)(?:\s*\/\s*[A-Za-z]*\d+)?$/);
  return m ? m[1].toUpperCase() + m[2] : s;
}
// Numéro d'une carte du catalogue TCGdex. Séries de promos (svp, mep, swshp… : pas de total
// sur la carte) : jamais de « /total » (« Salamèche 044/225 » n'existe pas : c'est SVP044).
const PROMO_SET_PREFIX = { svp: 'SVP', mep: 'MEP' };
function cardNumberFor(localId, setId, setName, total) {
  const id = String(localId ?? '').trim();
  const sid = String(setId || '').toLowerCase();
  if (/promo/i.test(setName || '') || /^[a-z]+p$/.test(sid)) {
    return PROMO_SET_PREFIX[sid] && /^\d+$/.test(id) ? PROMO_SET_PREFIX[sid] + id : id;
  }
  if (/^[A-Za-z]+\d/.test(id)) return id; // galerie TG20, GG35, SV107, RC5… : sans total
  return total ? id + '/' + total : id;
}

/* ── TOAST ── */
function toast(msg, type='ok') {
  const t = document.getElementById('toast');
  t.textContent = msg; t.className = 'toast show';
  t.style.borderColor = type === 'err' ? 'rgba(248,113,113,0.4)' : 'var(--bd2)';
  t.style.color = type === 'err' ? 'var(--red)' : 'var(--ice1)';
  setTimeout(() => t.classList.remove('show'), 3000);
}

/* ── CONFIRMATION MODALE (remplace confirm() natif, non stylable) ── */
function confirmModal(message, opts = {}) {
  return new Promise(resolve => {
    const existing = document.getElementById('confirmOverlay');
    if (existing) existing.remove();

    const overlay = document.createElement('div');
    overlay.className = 'auth-overlay open';
    overlay.id = 'confirmOverlay';
    overlay.innerHTML = `
      <div class="auth-modal confirm-modal">
        <div class="confirm-modal-msg">${escHtml(message).replace(/\n/g, '<br>')}</div>
        <div class="confirm-modal-actions">
          <button class="btn-ghost" id="confirmModalCancel">${escHtml(opts.cancelLabel || 'Annuler')}</button>
          <button class="${opts.danger ? 'btn-danger' : 'btn-primary'}" id="confirmModalOk">${escHtml(opts.okLabel || 'Confirmer')}</button>
        </div>
      </div>`;
    document.body.appendChild(overlay);

    function close(result) {
      overlay.remove();
      document.removeEventListener('keydown', onKey);
      resolve(result);
    }
    function onKey(e) {
      if (e.key === 'Escape') close(false);
      if (e.key === 'Enter') close(true);
    }
    overlay.addEventListener('click', e => { if (e.target === overlay) close(false); });
    document.getElementById('confirmModalCancel').onclick = () => close(false);
    document.getElementById('confirmModalOk').onclick = () => close(true);
    document.addEventListener('keydown', onKey);
    document.getElementById('confirmModalOk').focus();
  });
}

/* ── TABS ── */
function switchTab(id, btn) {
  document.querySelectorAll('.tab-pane').forEach(p => p.classList.remove('active'));
  document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
  document.getElementById('tab-' + id)?.classList.add('active');
  // btn est optionnel : le <select> mobile appelle switchTab sans bouton réel
  if (!btn) btn = Array.from(document.querySelectorAll('.tab-btn')).find(b => b.getAttribute('onclick')?.includes(`'${id}'`));
  btn?.classList.add('active');
  if (id === 'historique' || id === 'idle-hist') refreshHistoryPanel();
  syncMobileTabSelect();
}

// Construit/rafraîchit le <select> d'onglets mobile à partir des boutons .tab-btn
// actuellement rendus (reflète automatiquement les onglets admin masqués, etc.)
function syncMobileTabSelect() {
  const tabsEl = document.querySelector('.tabs');
  if (!tabsEl) return;
  let sel = document.getElementById('mobileTabSelect');
  if (!sel) {
    sel = document.createElement('select');
    sel.id = 'mobileTabSelect';
    sel.className = 'mobile-tabs-select';
    tabsEl.parentNode.insertBefore(sel, tabsEl);
  }
  // Réassigné à chaque appel (pas juste à la création) pour ne jamais garder une
  // référence périmée aux boutons — on déclenche un vrai clic sur le bouton
  // desktop correspondant plutôt que de dupliquer sa logique : ça reproduit
  // exactement switchTab() ET le chargement des données (loadGoals(), etc.),
  // que la simple redirection vers switchTab() seule oubliait complètement.
  sel.onchange = () => {
    if (sel.value === '__cartes__') { openCartesDrawer(); return; }
    const btn = Array.from(tabsEl.querySelectorAll('.tab-btn'))
      .find(b => (b.getAttribute('onclick') || '').match(/switchTab\('([^']+)'/)?.[1] === sel.value);
    if (btn) btn.click(); else switchTab(sel.value);
  };
  const buttons = Array.from(tabsEl.querySelectorAll('.tab-btn'));
  sel.innerHTML = buttons.map(b => {
    if (getComputedStyle(b).display === 'none') return '';
    const onclickAttr = b.getAttribute('onclick') || '';
    const isCartes = onclickAttr.includes('openCartesDrawer');
    const m = onclickAttr.match(/switchTab\('([^']+)'/);
    const val = isCartes ? '__cartes__' : (m ? m[1] : '');
    if (!val) return '';
    const selected = b.classList.contains('active') ? 'selected' : '';
    return `<option value="${val}" ${selected}>${escHtml(b.textContent.trim())}</option>`;
  }).join('');
}

/* ── THÈME ── */
function applyTheme(t) {
  document.documentElement.classList.remove('dark', 'light');
  document.documentElement.classList.add(t);
  document.getElementById('themeIcon').innerHTML = t === 'dark'
    ? '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>'
    : '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>';
}
function toggleTheme() {
  const next = document.documentElement.classList.contains('dark') ? 'light' : 'dark';
  applyTheme(next); localStorage.setItem('pb-theme', next);
}

/* ── SIDEBAR REPLIABLE (mobile) ── */
// Sur mobile, la recherche démarre repliée pour laisser voir le contenu direct.
// Sur desktop, le <details> reste toujours ouvert (aucun JS requis pour ça).
function initMobileSidebarState() {
  if (window.innerWidth <= 600) document.getElementById('sidebarPanel')?.removeAttribute('open');
}
function collapseMobileSidebarAfterSearch() {
  if (window.innerWidth <= 600) document.getElementById('sidebarPanel')?.removeAttribute('open');
}

/* ── STATUS ── */
async function checkStatus() {
  try {
    const d = await fetch(`${API}/api/discord-status`).then(r => r.json());
    document.getElementById('statusDot').className = d.ready ? 'dot on' : 'dot off';
    document.getElementById('statusText').textContent = d.ready ? (d.tag || 'Connecté') : 'Déconnecté';
  } catch {
    document.getElementById('statusDot').className = 'dot off';
    document.getElementById('statusText').textContent = 'Hors ligne';
  }
}

/* ── DETECT SERIE (local) ── */
function detectSerie(cardName, numStr) {
  const nameNorm = (cardName||'').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g,'');
  let candidates = SERIES_DB;

  if (numStr) {
    const m = numStr.match(/^([A-Za-z]*)(\d+)\s*\/\s*([A-Za-z]*)(\d+)$/);
    if (m) {
      const prefix  = m[1].toUpperCase();
      const total   = parseInt(m[4]);
      if (prefix === 'TG') {
        const byTg = SERIES_DB.filter(s => s.tgTotal === total);
        if (byTg.length) candidates = byTg;
      } else if (prefix === '') {
        const byTotal = SERIES_DB.filter(s => s.total === total);
        if (byTotal.length) candidates = byTotal;
      }
    }
  }

  if (candidates.length === 1) return candidates[0];

  if (nameNorm) {
    const scored = candidates.map(s => {
      const kws = SERIE_KEYWORDS[s.id] || [];
      const score = kws.filter(kw => nameNorm.includes(kw.normalize('NFD').replace(/[̀-ͯ]/g,''))).length;
      return { serie: s, score };
    }).filter(x => x.score > 0).sort((a,b) => b.score - a.score);
    if (scored.length > 0) return scored[0].serie;
  }

  return candidates.length > 1 ? candidates : null;
}

/* ── IDLE WITH TABS ── */
// Barre d'onglets commune à l'accueil et aux résultats (ids préfixés « idle- » à l'accueil).
// data-sec rattache chaque onglet à une section (voir nav.js).
function navTabsHtml(idle) {
  const p = idle ? 'idle-' : '';
  const tab = (sec, id, label, load, cls = '') => {
    const pid = p + id;
    const loader = load ? `;if(!_tabLoaded.has('${pid}')){_tabLoaded.add('${pid}');${load}()}` : '';
    return `<button class="tab-btn ${cls}" data-sec="${sec}" onclick="switchTab('${pid}',this)${loader}">${label}</button>`;
  };
  // Réorganisation du 5 déc. 2026 : Accueil, Cartes (data-sec « prix »), Veille, Mes cartes
  // (data-sec « collection »), Réglages (menu du compte). Voir nav.js.
  const set = (id, label, fn, cls = '') =>
    `<button class="tab-btn ${cls}" data-sec="reglages" data-tab="${id}" onclick="${fn}">${label}</button>`;
  return `<div class="tabs" role="tablist">
      ${tab('prix', idle ? 'main' : 'analyse', 'Analyser', '', 'active')}
      <button class="tab-btn" data-sec="accueil" data-tab="accueil" onclick="switchTab('${p}accueil',this);loadAccueil()">Accueil</button>
      <button class="tab-btn" data-sec="prix" data-tab="cotes" onclick="openCotesCatalogue(this)">Cotes et catalogue</button>
      ${tab('prix', 'marche', 'Marché', 'loadMarketTab', 'tab-btn-admin')}
      ${tab('prix', 'lot', 'Calculateur de lot', 'loadLotTab', 'tab-btn-admin')}
      <button class="tab-btn" data-sec="prix" data-tab="analyses" onclick="openMesAnalyses(null,this)">Mes analyses</button>
      ${tab('veille', 'suivi', 'Cartes suivies', 'loadTracking', 'tab-btn-admin')}
      ${tab('veille', 'detected', 'Ventes détectées', 'loadDetectedTab', 'tab-btn-admin')}
      ${tab('veille', 'deals', 'Sous la cote', 'loadDealsTab', 'tab-btn-admin')}
      ${tab('veille', 'verif', 'Cotes à vérifier', 'loadVerifTab', 'tab-btn-admin')}
      ${tab('veille', 'vinted', 'Alertes Vinted', 'loadVintedTab', 'tab-btn-admin')}
      ${tab('veille', 'radar', 'Radar restock', 'loadRadarTab', 'tab-btn-admin')}
      ${tab('veille', 'taches', 'Analyses programmées', 'loadTasks', 'tab-btn-admin')}
      ${tab('collection', 'goals', 'Objectifs', 'loadGoals', 'tab-btn-admin')}
      ${tab('collection', 'stock', 'Mon stock', 'loadStockTab', 'tab-btn-admin')}
      ${tab('collection', 'ventes', 'Outils Vinted', 'loadVentesTab', 'tab-btn-admin')}
      ${set('sante', 'Santé des tâches', 'openHealthPanel()')}
      ${set('serveur', 'Serveur', 'openServerPanel()')}
      ${set('comptes', 'Comptes', 'openAdminAccounts()')}
      ${set('discord', 'Discord', 'openDiscordSettings()')}
    </div>`;
}

// Volet « Catalogue » : le catalogue lui-même s'ouvre dans le tiroir latéral
// (+ volets « Ventes détectées », « Cotes » et « Mes tableaux », communs à l'accueil et aux résultats)
function cataloguePaneHtml(idle) {
  return `<div class="tab-pane" id="tab-${idle ? 'idle-' : ''}catalogue">
      <div class="idle" style="min-height:300px"><div class="idle-headline">
        <div class="idle-title">Catalogue des cartes</div>
        <div class="idle-sub">Parcours les séries et leurs cartes, puis choisis-en une<br>pour l'analyser, la suivre ou l'ajouter à un objectif.</div>
        <button class="btn-primary" style="margin-top:16px" onclick="openCartesDrawer()">Ouvrir le catalogue</button>
      </div></div>
    </div>
    <div class="tab-pane" id="tab-${idle ? 'idle-' : ''}detected">
      <div id="detectedContent"><div class="no-res">Chargement…</div></div>
    </div>
    <div class="tab-pane" id="tab-${idle ? 'idle-' : ''}deals">
      <div id="dealsContent"><div class="no-res">Chargement…</div></div>
    </div>
    <div class="tab-pane" id="tab-${idle ? 'idle-' : ''}verif">
      <div id="verifContent"><div class="no-res">Chargement…</div></div>
    </div>
    <div class="tab-pane" id="tab-${idle ? 'idle-' : ''}cotes">
      <div id="cotesContent"><div class="no-res">Chargement…</div></div>
    </div>
    <div class="tab-pane" id="tab-${idle ? 'idle-' : ''}lot">
      <div id="lotContent"><div class="no-res">Chargement…</div></div>
    </div>
    <div class="tab-pane" id="tab-${idle ? 'idle-' : ''}marche">
      <div id="marketContent"><div class="no-res">Chargement…</div></div>
    </div>
    <div class="tab-pane" id="tab-${idle ? 'idle-' : ''}stock">
      <div id="stockContent"><div class="no-res">Chargement…</div></div>
    </div>
    <div class="tab-pane" id="tab-${idle ? 'idle-' : ''}tableau">
      <div id="sheetContent"><div class="no-res">Chargement…</div></div>
    </div>
    <div class="tab-pane" id="tab-${idle ? 'idle-' : ''}accueil">
      <div id="accueilContent"><div class="no-res">Chargement…</div></div>
    </div>
    <div class="tab-pane" id="tab-${idle ? 'idle-' : ''}discord">
      <h2 class="goals-title page-title">Réglages Discord</h2>
      <p class="discord-modal-sub">Salon où envoyer les résultats d'analyse avec le bouton « Envoyer sur Discord ».</p>
      <div id="discordPaneSlot"></div>
      <div id="setReportsContent"></div>
    </div>`;
}

function showIdleWithTabs() {
  document.getElementById('contentArea').innerHTML = `
    ${navTabsHtml(true)}
    <div class="tab-pane active" id="tab-idle-main">
      <div class="idle" style="min-height:360px">
        <div class="idle-headline"><div class="idle-title">Aucune analyse pour l'instant</div><div class="idle-sub">Tape le nom d'une carte (et son numéro) dans la barre de recherche, puis lance l'analyse pour voir ses prix de vente récents sur eBay.</div></div>
      </div>
    </div>
    <div class="tab-pane" id="tab-idle-hist">
      <div style="display:flex;justify-content:flex-end;margin-bottom:10px">
        <button class="btn-test" onclick="showClearHistoryConfirm(this)" style="font-size:11px;padding:5px 12px;letter-spacing:2px">Vider l'historique</button>
      </div>
      <div class="hist-section" id="histSection">${renderHistorySection()}</div>
    </div>
    <div class="tab-pane" id="tab-idle-bdd">
      <div id="bddContent"><div class="no-res">Chargement…</div></div>
    </div>
    <div class="tab-pane" id="tab-idle-comptes">
      <div id="adminAccountsContent"><div class="no-res">Chargement…</div></div>
    </div>
    <div class="tab-pane" id="tab-idle-serveur">
      <div id="serverPanelContent"><div class="no-res">Chargement…</div></div>
    </div>
    <div class="tab-pane" id="tab-idle-suivi">
      <div id="trackingContent"><div class="no-res">Chargement…</div></div>
    </div>
    <div class="tab-pane" id="tab-idle-taches">
      <div id="tasksContent"><div class="no-res">Chargement…</div></div>
    </div>
    <div class="tab-pane" id="tab-idle-goals">
      <div id="goalsContent"><div class="no-res">Chargement…</div></div>
    </div>
    <div class="tab-pane" id="tab-idle-vinted">
      <div id="vintedContent"><div class="no-res">Chargement…</div></div>
    </div>
    <div class="tab-pane" id="tab-idle-ventes">
      <div id="ventesContent"><div class="no-res">Chargement…</div></div>
    </div>
    ${cataloguePaneHtml(true)}
    <div class="tab-pane" id="tab-idle-radar">
      <div id="radarContent"><div class="no-res">Chargement…</div></div>
    </div>
    `;
  syncMobileTabSelect();
}

/* ── INIT ── */
applyTheme(localStorage.getItem('pb-theme') || 'dark');

// Intercepter les erreurs 401/429 globales
const _origFetch = window.fetch;
window.fetch = function(url, opts = {}) {
  const urlStr = typeof url === 'string' ? url : (url?.url || '');
  if (!urlStr.startsWith('http') || urlStr.startsWith(window.location.origin) || urlStr.startsWith('/')) {
    opts.headers = { 'ngrok-skip-browser-warning': 'true', ...(opts.headers || {}) };
  }
  return _origFetch(url, opts).then(async res => {
    if (res.status === 401) { _currentUser = null; applyAuthUI(); }
    if (res.status === 429) {
      const data = await res.clone().json().catch(() => ({}));
      if (data.guestLimit) document.getElementById('guestLimitOverlay')?.classList.add('open');
    }
    return res;
  });
};

// ─── COTE 90 J & VERDICT ──────────────────────────────────────────────────────
// Données calculées côté serveur (cote.js) à partir des ventes eBay stockées.
const VERDICT_COLORS = { good: 'var(--green)', fair: '#FBBF24', expensive: 'var(--red)', insufficient: 'var(--t3)' };

function renderVerdictBadge(v) {
  if (!v) return '';
  const seg = v.segment && v.segment !== 'raw' ? ` · ${escHtml(v.segment)}` : '';
  const tip = v.verdict === 'insufficient'
    ? `${v.count} vente(s) eBay sur 90 j — il en faut au moins 5`
    : `${v.ratio} % de la médiane eBay 90 j (${fmtEur(v.median)}, ${v.count} ventes)`;
  // Écart à la médiane : "−28 %" (moins cher) / "+20 %" (plus cher)
  const diff = v.verdict === 'insufficient' ? null : v.ratio - 100;
  const pct = diff == null ? '' : ` ${diff > 0 ? '+' : diff < 0 ? '−' : ''}${Math.abs(diff)} %`;
  return `<span title="${escHtml(tip)}" style="font-size:11px;padding:2px 6px;border:1px solid ${VERDICT_COLORS[v.verdict]};color:${VERDICT_COLORS[v.verdict]};border-radius:3px;white-space:nowrap">${v.emoji} ${escHtml(v.label)}${pct}${seg}</span>`;
}

function fmtTrend(t, label) {
  if (t == null) return `<span style="color:var(--t3)">${label} —</span>`;
  const color = t > 0 ? 'var(--green)' : t < 0 ? 'var(--red)' : 'var(--t2)';
  return `<span style="color:${color}">${label} ${t > 0 ? '+' : ''}${t}%</span>`;
}

// Une ligne : "Cote 90 j · min 10 € · méd. 16 € · max 73 € · 45 ventes · 7 j +3% · 30 j −2%"
function renderCoteLine(s, label = 'Cote 90 j') {
  if (!s || !s.count) return `<span style="color:var(--t3)">${label} : aucune vente enregistrée</span>`;
  const warn = s.enough ? '' : ' <span style="color:var(--t3)">(pas assez de ventes)</span>';
  const src = s.sources || {};
  const extra = [src.vinted ? `${src.vinted} Vinted` : '', src.ebaypi ? `${src.ebaypi} eBay relevée${src.ebaypi > 1 ? 's' : ''} par le Pi` : ''].filter(Boolean).join(', ');
  return `${label} · min ${fmtEur(s.min)} · méd. <b>${fmtEur(s.median)}</b> · max ${fmtEur(s.max)} · ${s.count} vente${s.count > 1 ? 's' : ''}${extra ? ` (dont ${extra})` : ''}${warn} · ${fmtTrend(s.trend7, '7 j')} · ${fmtTrend(s.trend30, '30 j')}`;
}

// Bloc complet (onglet Analyse) : raw + une ligne par organisme/note gradée
// Bloc complet (onglet Analyse) : raw + une ligne par organisme/note gradée,
// et la liste des ventes derrière la cote (pour vérifier et retirer une vente fausse)
function renderCoteBlock(cote, name = '', number = '') {
  if (!cote) return '';
  const salesBtn = name
    ? `<button class="btn-ghost" style="font-size:12px;padding:3px 10px" data-name="${escHtml(name)}" data-number="${escHtml(number)}" onclick="toggleCoteSales(this)">Voir les ventes</button>`
    : '';
  return `<div class="cote-block an-c90">
    <div class="cote-lines">${coteLinesHtml(cote, salesBtn)}</div>
    <div class="an-note">Ventes eBay et Vinted enregistrées par PokéBot · verdict : bonne affaire &lt; 85 % de la médiane, trop cher &gt; 115 %</div>
    <div class="cote-sales"></div>
  </div>`;
}

// Lignes de cote (raw + gradées), séparées pour être recalculées après « Retirer » / « Remettre »
// (étape 2 lisibilité, 4 déc. 2026) : un tableau état × min / méd. / max / ventes / 7 j / 30 j
// au lieu d'une longue ligne ; sur téléphone, chaque état devient une petite grille.
function coteLinesHtml(cote, salesBtn = '') {
  const graded = Object.entries(cote.graded || {}).sort((a, b) => b[1].count - a[1].count);
  const trend = t => t == null ? '<span class="c90-nil">—</span>' : `<span style="color:${t > 0 ? 'var(--green)' : t < 0 ? 'var(--red)' : 'var(--t2)'}">${t > 0 ? '+' : ''}${t}%</span>`;
  const cell = (k, v) => `<div class="c90-c"><span class="c90-k">${k}</span>${v}</div>`;
  const row = (s, label) => {
    if (!s || !s.count) return `<div class="c90-row"><div class="c90-lab">${label}</div><div class="c90-none">aucune vente enregistrée</div></div>`;
    const src = s.sources || {};
    const extra = [src.vinted ? `${src.vinted} Vinted` : '', src.ebaypi ? `${src.ebaypi} eBay relevée${src.ebaypi > 1 ? 's' : ''} par le Pi` : ''].filter(Boolean).join(', ');
    const sub = [extra ? `dont ${extra}` : '', s.enough ? '' : 'pas assez de ventes'].filter(Boolean).join(' · ');
    return `<div class="c90-row"><div class="c90-lab">${label}${sub ? `<small>${sub}</small>` : ''}</div>
      ${cell('Min', fmtEur(s.min))}${cell('Méd.', `<b>${fmtEur(s.median)}</b>`)}${cell('Max', fmtEur(s.max))}
      ${cell('Ventes', s.count)}${cell('7 j', trend(s.trend7))}${cell('30 j', trend(s.trend30))}</div>`;
  };
  return `<div class="c90-head"><span class="c90-title">Cote 90 j</span>${salesBtn}</div>
    <div class="c90">
      <div class="c90-row c90-th"><div>État</div><div>Min</div><div>Méd.</div><div>Max</div><div>Ventes</div><div>7 j</div><div>30 j</div></div>
      ${row(cote.raw, 'Near Mint / Mint / Excellent')}
      ${graded.map(([seg, s]) => row(s, seg === 'Abîmées' ? 'Abîmées (Very Good, Poor, Bon état…)' : escHtml(seg))).join('')}
    </div>`;
}

const SALE_SOURCE_LABEL = { vinted: 'Vinted', 'ebay-enchere': 'eBay enchère (Pi)', 'ebay-achat': 'eBay achat immédiat (Pi)' };

async function toggleCoteSales(btn) {
  const box = btn.closest('.cote-block').querySelector('.cote-sales');
  if (box.innerHTML) { box.innerHTML = ''; btn.textContent = 'Voir les ventes'; return; }
  box.innerHTML = '<div style="color:var(--t3)">Chargement…</div>';
  const d = await fetch(`/api/cote/sales?name=${encodeURIComponent(btn.dataset.name)}&number=${encodeURIComponent(btn.dataset.number)}`, { credentials: 'include' })
    .then(r => r.json()).catch(() => ({ success: false }));
  if (!d.success) { box.innerHTML = '<div style="color:var(--red)">Impossible de charger les ventes</div>'; return; }
  btn.textContent = 'Masquer les ventes';
  if (!d.sales.length) { box.innerHTML = '<div style="color:var(--t3)">Aucune vente sur 90 jours</div>'; return; }
  box.innerHTML = `<div style="margin-top:6px;max-height:420px;overflow:auto;border-top:1px solid var(--bd)">${d.sales.map(s => `
    <div id="sale-${s.id}" style="display:flex;align-items:center;gap:8px;padding:5px 0;border-bottom:1px solid var(--bd)${s.excluded ? ';opacity:.4' : ''}">
      ${s.img ? `<img src="${escHtml(ebayThumb(s.img))}" loading="lazy" style="width:32px;height:32px;object-fit:cover;border-radius:2px">` : '<div style="width:32px"></div>'}
      <div style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--t1)" title="${escHtml(s.title)}">${escHtml(s.title || s.card_name)}</div>
      <span style="color:var(--t3);white-space:nowrap">${s.condition ? escHtml(s.condition) + ' · ' : ''}${escHtml(SALE_SOURCE_LABEL[s.source] || 'eBay')} · ${new Date(s.at).toLocaleDateString('fr-FR')}</span>
      <b style="white-space:nowrap">${fmtEur(s.price)}</b>
      ${s.link ? `<a href="${escHtml(ebayItemLink(s.link))}" target="_blank" rel="noopener" style="color:var(--t2)">↗</a>` : ''}
      <button class="btn-ghost" style="font-size:11px;padding:2px 6px" onclick="toggleSaleExcluded(${s.id}, ${s.excluded ? 'false' : 'true'}, this)">${s.excluded ? 'Remettre' : 'Retirer'}</button>
    </div>`).join('')}</div>
    <div style="font-size:11px;color:var(--t3);margin-top:4px">Une vente retirée ne compte plus : la cote et la courbe se recalculent aussitôt.</div>`;
}

async function toggleSaleExcluded(id, excluded, btn) {
  btn.disabled = true;
  const r = await fetch(`/api/sold/${id}/exclude`, { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ excluded }) })
    .then(r => r.json()).catch(() => ({ success: false }));
  btn.disabled = false;
  if (!r.success) return toast('Impossible de modifier la vente', 'err');
  const row = document.getElementById('sale-' + id);
  if (row) row.style.opacity = excluded ? '.4' : '';
  btn.textContent = excluded ? 'Remettre' : 'Retirer';
  btn.setAttribute('onclick', `toggleSaleExcluded(${id}, ${excluded ? 'false' : 'true'}, this)`);
  refreshCoteAfterExclude(btn.closest('.cote-block'));
}

// Après « Retirer » / « Remettre » : recalcule la cote (bloc) et la courbe de la carte,
// sans relancer l'Analyse (1 nov. 2026, demande du user)
async function refreshCoteAfterExclude(block) {
  const sb = block?.querySelector('button[data-name]');
  if (!sb) return;
  const name = sb.dataset.name, number = sb.dataset.number || '';
  delete _coteHistMemo[name + '|' + number];
  document.querySelectorAll('.cote-chart').forEach(el => {
    if (el.dataset.name === name && el.dataset.number === number) loadCoteChart(el);
  });
  const d = await fetch(`/api/cote?name=${encodeURIComponent(name)}&number=${encodeURIComponent(number)}`, { credentials: 'include' })
    .then(r => r.json()).catch(() => ({ success: false }));
  const lines = block.querySelector('.cote-lines');
  if (!d.success || !d.cote || !lines) return;
  lines.innerHTML = coteLinesHtml(d.cote, block.querySelector('button[data-name]')?.outerHTML || '');
}

// ─── ÉVOLUTION DE LA COTE (28 oct. 2026) ──────────────────────────────────────
// Courbe de l'estimation jour après jour (mêmes règles que la cote) + les ventes, pour
// n'importe quelle carte : Analyse, Suivi des prix, Historique de ventes. Données : /api/cote/history.
// Usage : coteChartHtml(name, number, segment) dans la page, puis loadCoteCharts().
const _coteHistMemo = {};
const coteSegLabel = seg => seg === 'raw' ? 'Normale' : seg;

function coteChartHtml(name, number = '', segment = 'raw') {
  return `<div class="cote-chart" data-pending="1" data-name="${escHtml(name)}" data-number="${escHtml(number)}" data-seg="${escHtml(segment || 'raw')}"
    style="margin:0 0 14px;padding:12px 16px;border:1px solid var(--bd);border-radius:4px;background:var(--surface)"><div style="font-size:12px;color:var(--t3)">Chargement de la courbe…</div></div>`;
}

function loadCoteCharts(root = document) {
  root.querySelectorAll('.cote-chart[data-pending]').forEach(el => { el.removeAttribute('data-pending'); loadCoteChart(el); });
}

async function loadCoteChart(el) {
  const key = el.dataset.name + '|' + el.dataset.number;
  // Toujours relu sur le serveur (avant : gardé 5 min dans le navigateur, une vente retirée
  // restait dans la courbe même après une nouvelle Analyse). Le mémo sert aux réaffichages.
  const d = await fetch(`/api/cote/history?name=${encodeURIComponent(el.dataset.name)}&number=${encodeURIComponent(el.dataset.number)}`, { credentials: 'include' })
    .then(r => r.json()).catch(() => ({ success: false }));
  if (!el.isConnected) return;
  if (!d.success) { el.innerHTML = '<div style="font-size:12px;color:var(--t3)">Impossible de charger la courbe</div>'; return; }
  _coteHistMemo[key] = d;
  renderCoteChart(el, d);
}

function renderCoteChart(el, d) {
  const segs = Object.keys(d.segments || {});
  let seg = el.dataset.seg;
  if (!d.segments[seg]) seg = segs[0];
  const h = seg ? d.segments[seg] : null;
  const on = 'border-color:var(--ice2);color:var(--ice2)';
  const segBtns = segs.length > 1 ? segs.map(s =>
    `<button class="btn-ghost" style="font-size:11px;padding:2px 8px;${s === seg ? on : ''}" data-seg="${escHtml(s)}" onclick="switchCoteChartSeg(this)">${escHtml(coteSegLabel(s))} · ${d.segments[s].sales.length}</button>`).join('') : '';
  const lines = coteChartLines();
  const chips = `<div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px">${segBtns}
    <button class="btn-ghost" style="font-size:11px;padding:2px 8px;margin-left:auto;${lines ? on : ''}" onclick="toggleCoteChartLines(this)">Relier les points</button></div>`;
  const head = `<div style="display:flex;align-items:baseline;gap:10px;flex-wrap:wrap;margin-bottom:8px">
    <div style="font-size:12px;font-weight:600;color:var(--t1)">Évolution de la cote${seg && seg !== 'raw' ? ' · ' + escHtml(seg) : ''}</div>
    <div style="font-size:12px;color:var(--t2)">${h && h.points.length ? coteChartSummary(h.points) : ''}</div></div>`;
  const body = !h || !h.points.length
    ? '<div style="font-size:12px;color:var(--t3)">Pas encore de vente enregistrée pour cette carte : la courbe se remplira au fil des ventes repérées par le Pi.</div>'
    : buildCoteChartSvg(h, d.minSales || 5, lines) + `<div style="font-size:11px;color:var(--t3);margin-top:6px">${lines ? 'Ligne bleue' : 'Points bleus'} : estimation de chaque jour${lines ? ` (pointillés : moins de ${d.minSales || 5} ventes, peu fiable)` : ''} · points gris : ventes${d.lang === 'toutes' ? ' · toutes langues' : ' · cartes FR'} · prix vendeur hors frais</div>`;
  el.innerHTML = head + chips + body;
}

// Toucher la courbe (téléphone : pas de survol) affiche le point d'estimation le plus proche
function showCoteChartTip(ev, svg) {
  const tip = svg.nextElementSibling;
  if (!tip || !tip.classList.contains('cote-tip')) return;
  const pts = [...svg.querySelectorAll('circle')].filter(c => c.getAttribute('fill') !== 'var(--t2)');
  let best = null, bestD = Infinity;
  pts.forEach(c => { const r = c.getBoundingClientRect(); const d = Math.abs(r.left + r.width / 2 - ev.clientX); if (d < bestD) { bestD = d; best = c; } });
  if (!best) return;
  svg.querySelectorAll('circle.cote-sel').forEach(c => c.classList.remove('cote-sel'));
  best.classList.add('cote-sel');
  tip.textContent = best.querySelector('title')?.textContent || '';
  tip.hidden = !tip.textContent;
}

// Option « Relier les points » (désactivée par défaut, choix gardé dans le navigateur)
function coteChartLines() { try { return localStorage.getItem('pb-cote-lines') === '1'; } catch { return false; } }
function toggleCoteChartLines(btn) {
  try { localStorage.setItem('pb-cote-lines', coteChartLines() ? '0' : '1'); } catch {}
  document.querySelectorAll('.cote-chart').forEach(el => {
    const d = _coteHistMemo[el.dataset.name + '|' + el.dataset.number];
    if (d) renderCoteChart(el, d);
  });
}

function switchCoteChartSeg(btn) {
  const el = btn.closest('.cote-chart');
  el.dataset.seg = btn.dataset.seg;
  const d = _coteHistMemo[el.dataset.name + '|' + el.dataset.number];
  if (d) renderCoteChart(el, d); else loadCoteChart(el);
}

// « 12,50 € aujourd'hui · 30 j : +8 % » (comparé au point le plus proche d'il y a 30 jours)
function coteChartSummary(points) {
  const last = points[points.length - 1];
  const eur = v => fmtEur(v);
  const ref = points.find(p => p.at >= last.at - 30 * 86400000);
  const pct = ref && ref !== last && ref.median ? Math.round((last.median - ref.median) / ref.median * 1000) / 10 : null;
  const color = pct > 0 ? 'var(--green)' : pct < 0 ? 'var(--red)' : 'var(--t2)';
  const since = ref ? Math.round((last.at - ref.at) / 86400000) : 0;
  return `<b style="color:var(--t1)">${eur(last.median)}</b> aujourd'hui${pct != null ? ` · <span style="color:${color}">${pct > 0 ? '+' : ''}${String(pct).replace('.', ',')} %</span> en ${since} j` : ''}`;
}

function buildCoteChartSvg(h, minSales, withLines = false) {
  // Téléphone (7 nov. 2026) : dessin plus étroit pour que les textes restent lisibles une fois réduits à l'écran
  const narrow = window.innerWidth < 600;
  const W = narrow ? 360 : 640, H = narrow ? 220 : 190, PL = narrow ? 40 : 46, PR = narrow ? 8 : 12, PT = 10, PB = narrow ? 22 : 24, FS = narrow ? 11 : 9;
  const pts = h.points;
  const meds = pts.map(p => p.median);
  // Échelle sur la courbe ; les ventes très loin de la courbe sont laissées hors cadre
  const lo = Math.min(...meds) * 0.5, hi = Math.max(...meds) * 2;
  const sales = h.sales.filter(s => s.price >= lo && s.price <= hi);
  const hidden = h.sales.length - sales.length;
  const vals = [...meds, ...sales.map(s => s.price)];
  let minV = Math.min(...vals), maxV = Math.max(...vals);
  if (maxV - minV < 1) { minV -= 1; maxV += 1; }
  const pad = (maxV - minV) * 0.08; minV = Math.max(0, minV - pad); maxV += pad;
  const t0 = Math.min(pts[0].at, ...sales.map(s => s.at)), t1 = pts[pts.length - 1].at;
  const span = Math.max(t1 - t0, 86400000);
  const cx = t => PL + (t - t0) / span * (W - PL - PR);
  const cy = v => PT + (1 - (v - minV) / (maxV - minV)) * (H - PT - PB);
  const eur = v => fmtEur(v);
  const day = t => new Date(t).toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit' });

  const grid = [0, 0.5, 1].map(f => minV + f * (maxV - minV)).map(v => `<line x1="${PL}" y1="${cy(v).toFixed(1)}" x2="${W - PR}" y2="${cy(v).toFixed(1)}" stroke="var(--bd)" stroke-width="0.5" stroke-dasharray="3,3"/>
    <text x="${PL - 6}" y="${(cy(v) + 3).toFixed(1)}" text-anchor="end" font-size="${FS}" fill="var(--t3)">${maxV < 10 ? v.toFixed(2).replace('.', ',') : Math.round(v)} €</text>`).join('');
  const nX = Math.min(narrow ? 4 : 5, Math.max(2, Math.round(span / 86400000) + 1));
  const xl = Array.from({ length: nX }, (_, i) => t0 + i / (nX - 1) * span).map((t, i) =>
    `<text x="${cx(t).toFixed(1)}" y="${H - 6}" text-anchor="${i === 0 ? 'start' : i === nX - 1 ? 'end' : 'middle'}" font-size="${FS}" fill="var(--t3)">${day(t)}</text>`).join('');
  const dots = sales.map(s => `<circle cx="${cx(s.at).toFixed(1)}" cy="${cy(s.price).toFixed(1)}" r="3" fill="var(--t2)" fill-opacity="0.55"><title>${eur(s.price)} · ${new Date(s.at).toLocaleDateString('fr-FR')} · ${s.source === 'vinted' ? 'Vinted' : 'eBay'}</title></circle>`).join('');
  const lines = !withLines ? '' : pts.slice(1).map((p, i) => {
    const a = pts[i], weak = a.count < minSales || p.count < minSales;
    return `<line x1="${cx(a.at).toFixed(1)}" y1="${cy(a.median).toFixed(1)}" x2="${cx(p.at).toFixed(1)}" y2="${cy(p.median).toFixed(1)}" stroke="var(--ice2)" stroke-width="2" stroke-linecap="round"${weak ? ' stroke-dasharray="4,4" stroke-opacity="0.6"' : ''}/>`;
  }).join('');
  const many = withLines && pts.length > 31; // ligne + plus d'un mois de points : la ligne seule, points invisibles (survol)
  const hover = pts.map(p => `<circle cx="${cx(p.at).toFixed(1)}" cy="${cy(p.median).toFixed(1)}" r="${many ? 4 : withLines ? 3 : 3.5}" fill="${many ? 'transparent' : 'var(--ice2)'}" stroke="${many ? 'none' : 'var(--surface)'}" stroke-width="1.5"><title>${new Date(p.at).toLocaleDateString('fr-FR')} : ${eur(p.median)} (${p.count} vente${p.count > 1 ? 's' : ''} sur ${p.days} j)</title></circle>`).join('');
  return `<svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" style="width:100%;height:auto;display:block" onclick="showCoteChartTip(event,this)">${grid}${xl}${dots}${lines}${hover}</svg><div class="cote-tip" hidden></div>`
    + (hidden ? `<div style="font-size:11px;color:var(--t3)">${hidden} vente${hidden > 1 ? 's' : ''} très éloignée${hidden > 1 ? 's' : ''} de la cote non affichée${hidden > 1 ? 's' : ''}</div>` : '');
}

// ─── BANDEAU ÉTAT EBAY (admin) ────────────────────────────────────────────────
// Prévient quand la session eBay a expiré ou qu'eBay bloque, pour se reconnecter
// (login-ebay.js) avant de rater un Suivi. Vérifié toutes les 2 min.
// Désactivé le 18 oct. 2026 (demande du user) : sur le Pi, eBay bloque la page des
// ventes en permanence, le bandeau restait affiché sans rien apporter (l'historique
// passe par l'API eBay). Retirer la ligne suivante pour le réactiver.
const EBAY_STATUS_BANNER_ENABLED = false;
async function refreshEbayStatusBanner() {
  let el = document.getElementById('ebayStatusBanner');
  if (!EBAY_STATUS_BANNER_ENABLED || _currentUser?.role !== 'admin') { if (el) el.remove(); return; }
  const s = await fetch('/api/ebay-status', { credentials: 'include' }).then(r => r.ok ? r.json() : null).catch(() => null);
  if (!s || s.state === 'ok' || s.state === 'unknown') { if (el) el.remove(); return; }
  if (!el) {
    el = document.createElement('div');
    el.id = 'ebayStatusBanner';
    el.style.cssText = 'position:sticky;top:0;z-index:1000;padding:8px 16px;background:rgba(248,113,113,0.12);border-bottom:1px solid var(--red);color:var(--red);font-size:12px;text-align:center';
    document.body.prepend(el);
  }
  const at = new Date(s.lastBlockAt).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  const pause = s.pausedUntil ? ` Recherches eBay en pause jusqu'à ${new Date(s.pausedUntil).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}.` : '';
  el.textContent = (s.state === 'session'
    ? `⚠ Session eBay expirée (${at}) : reconnecte-toi à eBay sur le PC avec login-ebay.js.`
    : `⚠ eBay a bloqué la recherche des ventes à ${at} : annonces actives affichées en attendant.`) + pause;
}
setInterval(() => { if (!document.hidden) refreshEbayStatusBanner(); }, 2 * 60_000); // onglet caché : pas d'appel

// Vignettes eBay servies par PokéBot (/img/ebay) plutôt qu'en lien direct
function ebayThumb(url) {
  return /^https:\/\/i\.ebayimg\.com\//.test(url || '') ? '/img/ebay?u=' + encodeURIComponent(url) : (url || '');
}

// Lien vers une vente eBay terminée : sans nordt=true, eBay redirige souvent une
// annonce terminée vers la fiche produit générique ("Actuellement épuisé").
function ebayItemLink(url) {
  if (!/^https:\/\/www\.ebay\.[a-z.]+\/itm\/\d+/.test(url || '')) return url || '';
  return url + (url.includes('?') ? '&' : '?') + 'nordt=true&orig_cvip=true';
}
