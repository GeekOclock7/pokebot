/* Plan du cours : l'ordre et les métadonnées des chapitres.
 * Chaque chapitre est un fichier chapitres/<fichier> qui appelle COURS.chapitre({...}) (voir FORMAT.md).
 * num (facultatif) : une lettre ou un signe affiché à la place du numéro ; l'entrée ne compte pas dans la numérotation des chapitres.
 * etat : "pret" (rédigé) ou "a-venir" (affiché grisé dans le sommaire). */
window.COURS_PLAN = [
  { partie: "Pour commencer" },
  { id: "bienvenue",   fichier: "ch00-bienvenue.js",   titre: "Bienvenue et mode d'emploi",            etat: "pret" },
  { id: "bases",       fichier: "ch01-bases.js",       titre: "Les notions de base d'un site web",     etat: "pret" },
  { id: "vue-ensemble",fichier: "ch02-vue-ensemble.js",titre: "PokéBot en une heure : la vue d'ensemble", etat: "pret" },
  { id: "terminal",    fichier: "ch20-terminal.js",    titre: "Le terminal : premiers pas",            num: "A", etat: "pret" },
  { id: "lire-code",   fichier: "ch21-lire-code.js",   titre: "Lire le JavaScript de PokéBot",         num: "B", etat: "pret" },

  { partie: "Le cœur du programme" },
  { id: "serveur",     fichier: "ch03-serveur.js",     titre: "Le serveur : Node.js, npm et Express",  etat: "pret" },
  { id: "base",        fichier: "ch04-base.js",        titre: "La base de données SQLite",             etat: "pret" },
  { id: "front",       fichier: "ch05-front.js",       titre: "L'interface : HTML, CSS et JavaScript", etat: "pret" },
  { id: "securite",    fichier: "ch06-securite.js",    titre: "Comptes, sessions et sécurité",         etat: "pret" },
  { id: "cote",        fichier: "ch07-cote.js",        titre: "La cote : comment un prix est calculé", etat: "pret" },

  { partie: "Les données venues de l'extérieur" },
  { id: "ebay",        fichier: "ch08-ebay.js",        titre: "eBay : l'API Browse et le quota",       etat: "pret" },
  { id: "vinted-tcg",  fichier: "ch09-vinted-tcgdex.js",titre: "Vinted, TCGdex et CardMarket",         etat: "pret" },
  { id: "taches",      fichier: "ch10-taches.js",      titre: "Les tâches de fond et la détection des ventes", etat: "pret" },
  { id: "discord",     fichier: "ch11-discord.js",     titre: "Le bot Discord",                        etat: "pret" },
  { id: "images",      fichier: "ch12-images.js",      titre: "La comparaison de photos (OpenCV)",     etat: "pret" },

  { partie: "Faire tourner le tout" },
  { id: "raspberry",   fichier: "ch13-raspberry.js",   titre: "Le Raspberry Pi : Linux, systemd et ses limites", etat: "pret" },
  { id: "cloudflare",  fichier: "ch14-cloudflare.js",  titre: "Cloudflare, le tunnel et le réseau",    etat: "pret" },
  { id: "sauvegardes", fichier: "ch15-sauvegardes.js", titre: "Les sauvegardes",                       etat: "pret" },
  { id: "deploiement", fichier: "ch16-deploiement.js", titre: "GitHub, les PR et le déploiement",      etat: "pret" },
  { id: "migration-pc",fichier: "ch17-migration-pc.js",titre: "La migration vers le PC portable Windows", etat: "pret" },
  { id: "depannage",   fichier: "ch18-depannage.js",   titre: "Exploitation et dépannage",             etat: "pret" },

  { partie: "Annexes" },
  { id: "glossaire",   fichier: "ch19-glossaire.js",   titre: "Glossaire",                             etat: "pret" },

  { partie: "Pour finir" },
  { id: "bilan",       fichier: "ch22-bilan.js",       titre: "Bilan : ce que tu sais faire maintenant", num: "✓", etat: "pret" }
];
