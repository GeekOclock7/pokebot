// preparer-discord.js : crée les catégories, salons et rôles PokéBot qui MANQUENT sur ton serveur Discord.
//
// - Ne supprime rien, ne renomme rien, ne touche jamais aux salons ou rôles qui existent déjà.
// - Par défaut : simulation (affiche seulement ce qui serait créé). Ajoute --appliquer pour créer.
// - Le token n'est ni demandé ni enregistré : il est lu dans le .env existant (DISCORD_TOKEN, DISCORD_GUILD_ID).
// - Passe uniquement par l'API REST : le bot n'est pas « connecté » une 2e fois, le serveur PokéBot peut tourner.
//
// À lancer depuis le dossier du bot (là où sont .env et node_modules) :
//   node deploy/preparer-discord.js              -> simulation
//   node deploy/preparer-discord.js --appliquer  -> création
//
// Droits nécessaires au bot pendant l'opération : Gérer les salons + Gérer les rôles (à retirer ensuite).

require('dotenv').config();
const { REST, Routes, ChannelType, PermissionFlagsBits: P } = require('discord.js');

const APPLIQUER = process.argv.includes('--appliquer');
const TOKEN = (process.env.DISCORD_TOKEN || '').trim();
const GUILD_ID = (process.env.DISCORD_GUILD_ID || '').trim();
if (!TOKEN || !GUILD_ID) {
  console.error('❌ DISCORD_TOKEN ou DISCORD_GUILD_ID absent du .env : lance le script depuis le dossier du bot.');
  process.exit(1);
}

const ROLE_MEMBRE = 'Membre';

// Visibilité de chaque catégorie :
//   public    : tout le monde voit et écrit
//   lecture   : Membre voit mais n'écrit pas (les boutons du bot restent cliquables), le bot écrit
//   prive     : seul toi (propriétaire/admin) et le bot voyez
// Un salon peut changer la règle de sa catégorie avec "acces".
const STRUCTURE = [
  { categorie: 'ACCUEIL', acces: 'public', salons: [
    { nom: 'annonces',   sujet: "Nouveautés du site et du bot. Écriture réservée à l'admin.", acces: 'annonces' },
    { nom: 'discussion', sujet: 'Discussion libre : cartes, achats, ventes.' },
  ]},
  { categorie: 'ALERTES', acces: 'lecture', salons: [
    { nom: 'vinted-alertes',  sujet: 'Annonces Vinted brutes trouvées par le bot. Bouton « Transférer » pour garder une bonne affaire.' },
    { nom: 'bonnes-affaires', sujet: 'Annonces Vinted gardées (salon définitif du bouton « Transférer »).' },
    { nom: 'restock',         sujet: 'Retours en stock des boutiques surveillées (Radar).' },
    { nom: 'seuils-de-prix',  sujet: 'Cartes suivies passées sous ou au-dessus du seuil choisi.' },
    { nom: 'cotes-qui-bougent', sujet: 'Cartes suivies ou manquantes des objectifs dont la cote bouge de plus de 15 % sur 7 jours.' },
    { nom: 'rappels-ventes',  sujet: 'Rappels pour relancer tes annonces Vinted (bouton « Fait »).' },
  ]},
  { categorie: 'ANALYSES', acces: 'lecture', salons: [
    { nom: 'analyses', sujet: 'Analyses de prix envoyées depuis le site et envois programmés.' },
    { nom: 'commandes', sujet: 'Commandes /cote et /manque (réponse visible de toi seul).', acces: 'public-membre' },
  ]},
  { categorie: 'SITE', acces: 'prive', salons: [
    { nom: 'etat-du-site', sujet: 'Lien du site, alertes du Pi (disque plein, sauvegardes). À mettre dans PUBLIC_LINK_CHANNEL_ID.' },
    { nom: 'test-bot',     sujet: 'Essais du bot (bouton « Tester » du site).' },
  ]},
];

const rest = new REST({ version: '10' }).setToken(TOKEN);
const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]/g, '');
const bits = (...l) => l.reduce((a, b) => a | b, 0n).toString();

const BOT_OK = bits(P.ViewChannel, P.SendMessages, P.EmbedLinks, P.ReadMessageHistory);
const VOIR = bits(P.ViewChannel, P.ReadMessageHistory);
const ECRIRE = bits(P.SendMessages, P.SendMessagesInThreads, P.CreatePublicThreads, P.CreatePrivateThreads);

function overwrites(acces, everyoneId, membreId, botId) {
  const bot = { id: botId, type: 1, allow: BOT_OK, deny: '0' };
  switch (acces) {
    case 'public':        return [bot];
    case 'annonces':      return [bot, { id: everyoneId, type: 0, allow: '0', deny: ECRIRE }];
    case 'public-membre': return [bot, { id: everyoneId, type: 0, allow: '0', deny: bits(P.ViewChannel) },
                                       { id: membreId, type: 0, allow: VOIR, deny: '0' }];
    case 'lecture':       return [bot, { id: everyoneId, type: 0, allow: '0', deny: bits(P.ViewChannel) },
                                       { id: membreId, type: 0, allow: VOIR, deny: ECRIRE }];
    case 'prive':         return [bot, { id: everyoneId, type: 0, allow: '0', deny: bits(P.ViewChannel) }];
  }
  throw new Error('accès inconnu : ' + acces);
}

(async () => {
  const me = await rest.get(Routes.user());
  const guild = await rest.get(Routes.guild(GUILD_ID));
  const roles = await rest.get(Routes.guildRoles(GUILD_ID));
  const channels = await rest.get(Routes.guildChannels(GUILD_ID));
  console.log(`Serveur : ${guild.name} · bot : ${me.username}`);
  console.log(APPLIQUER ? '➡️  Mode création\n' : '👀 Simulation (rien ne sera créé). Relance avec --appliquer pour créer.\n');

  const creations = [];
  const ids = {};

  // Rôle Membre
  let membre = roles.find(r => norm(r.name) === norm(ROLE_MEMBRE));
  if (membre) console.log(`✓ Rôle « ${membre.name} » existe déjà`);
  else {
    console.log(`+ Rôle « ${ROLE_MEMBRE} »`);
    creations.push('rôle ' + ROLE_MEMBRE);
    membre = APPLIQUER
      ? await rest.post(Routes.guildRoles(GUILD_ID), { body: { name: ROLE_MEMBRE, mentionable: false, hoist: true, color: 0x3b82f6 } })
      : { id: '(nouveau)' };
  }

  for (const cat of STRUCTURE) {
    let parent = channels.find(c => c.type === ChannelType.GuildCategory && norm(c.name) === norm(cat.categorie));
    if (parent) console.log(`\n✓ Catégorie « ${parent.name} » existe déjà`);
    else {
      console.log(`\n+ Catégorie « ${cat.categorie} »`);
      creations.push('catégorie ' + cat.categorie);
      parent = APPLIQUER
        ? await rest.post(Routes.guildChannels(GUILD_ID), { body: {
            name: cat.categorie, type: ChannelType.GuildCategory,
            permission_overwrites: overwrites(cat.acces, GUILD_ID, membre.id, me.id) } })
        : { id: null };
    }
    for (const s of cat.salons) {
      // Un salon du même nom n'importe où sur le serveur compte comme existant (on ne crée pas de doublon).
      const existant = channels.find(c => [ChannelType.GuildText, ChannelType.GuildAnnouncement].includes(c.type) && norm(c.name) === norm(s.nom));
      if (existant) {
        console.log(`  ✓ #${existant.name} existe déjà (laissé tel quel)`);
        ids[s.nom] = existant.id;
        continue;
      }
      console.log(`  + #${s.nom}`);
      creations.push('#' + s.nom);
      if (!APPLIQUER) continue;
      const c = await rest.post(Routes.guildChannels(GUILD_ID), { body: {
        name: s.nom, type: ChannelType.GuildText, topic: s.sujet, parent_id: parent.id,
        permission_overwrites: overwrites(s.acces || cat.acces, GUILD_ID, membre.id, me.id) } });
      ids[s.nom] = c.id;
      await new Promise(r => setTimeout(r, 600)); // pas de rafale
    }
  }

  console.log(`\n${creations.length ? (APPLIQUER ? 'Créé' : 'À créer') + ' : ' + creations.join(', ') : 'Rien à créer, tout est déjà en place.'}`);
  if (ids['etat-du-site']) console.log(`\nÀ mettre dans le .env (puis redémarrer) :\nPUBLIC_LINK_CHANNEL_ID=${ids['etat-du-site']}`);
  if (APPLIQUER && creations.length) console.log('\nRedémarre PokéBot pour que les nouveaux salons apparaissent dans les listes du site.');
})().catch(e => {
  const msg = e?.status === 403 || e?.code === 50013
    ? "le bot n'a pas le droit (ajoute-lui « Gérer les salons » et « Gérer les rôles », et place son rôle au-dessus de « Membre »)"
    : e?.status === 401 ? 'token refusé (DISCORD_TOKEN du .env invalide ?)' : e.message;
  console.error('❌ ' + msg);
  process.exit(1);
});
