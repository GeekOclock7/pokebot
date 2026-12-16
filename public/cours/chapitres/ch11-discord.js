COURS.chapitre({
  id: "discord",
  titre: "Le bot Discord",
  resume: "Comment PokéBot se connecte à Discord, quels messages il envoie, comment il retrouve les salons, et comment fonctionnent les boutons et les commandes /cote et /manque.",
  niveau: "intermédiaire",
  duree: "35 min",
  html: `
<p class="chapo">Discord est la « sonnette » de PokéBot : c'est là qu'arrivent les alertes quand tu n'es pas devant le site. Ce chapitre explique comment le bot est branché, ce qu'il dit, et comment il réagit quand tu cliques ou tapes une commande.</p>
<div class="note"><strong>Si tu débutes</strong>, retiens : (1) un <strong>bot</strong> est un compte Discord piloté par un programme, ici par <code>server.js</code> ; (2) il poste les alertes dans tes salons et réagit à tes clics sur ses boutons et aux commandes <code>/cote</code> et <code>/manque</code> ; (3) son mot de passe (le <em>jeton</em>) est dans <code>.env</code>. <strong>Attention au mot « serveur »</strong> : dans ce chapitre, un <em>serveur Discord</em> est ton espace Discord (avec ses salons), à ne pas confondre avec le <em>serveur PokéBot</em> (le programme <code>server.js</code>). Dans le code, un serveur Discord s'appelle une <em>guild</em>.</div>

<h2>Un bot, pas un webhook</h2>
<p>Il existe deux façons d'écrire dans Discord depuis un programme :</p>
<ul>
  <li>un <strong>webhook</strong> : une adresse web secrète qui permet de poster un message dans un salon. Simple, mais à sens unique ;</li>
  <li>un <strong>bot</strong> : un « utilisateur » automatique, avec son jeton, qui reste connecté, peut écrire dans plusieurs salons, recevoir des clics sur des boutons et des commandes.</li>
</ul>
<p>PokéBot utilise un <strong>bot</strong>, avec la bibliothèque <code>discord.js</code> (version 14). Aucun webhook n'est utilisé (GUIDE-DISCORD.md). Le bot est créé sur le portail <em>Discord Developer</em>, avec ton compte, puis invité sur ton serveur.</p>

<h2>La connexion</h2>
<p>Au démarrage, la dernière chose que fait <code>server.js</code> est d'appeler <code>initDiscord()</code> (<a href="#/serveur">chapitre 3</a>) :</p>
<pre data-source="server.js : initDiscord (raccourci)"><code>async function initDiscord() {
  if (!DISCORD_TOKEN) { console.log('⚠️  Pas de token Discord'); return; }
  discordClient = new Client({ intents: [GatewayIntentBits.Guilds] });
  discordClient.once('clientReady', async () =&gt; {
    discordReady = true;
    await refreshChannels();                 // liste des salons du serveur
    registerSlashCommands().catch(…);        // enregistre /cote et /manque
  });
  discordClient.on('interactionCreate', handleVintedTransferButton);
  discordClient.on('interactionCreate', handleVintedReminderDoneButton);
  discordClient.on('interactionCreate', handleSlashCommand);
  await discordClient.login(DISCORD_TOKEN);
}</code></pre>
<p>Trois idées à comprendre :</p>
<ol>
  <li><strong>Les « intents »</strong> déclarent ce que le bot veut recevoir de Discord. Ici seulement <code>Guilds</code> (la structure du serveur : salons, catégories). Pas de lecture des messages des membres : le bot ne fait qu'écrire et répondre aux clics. Moins on demande, moins on expose.</li>
  <li><strong>Les événements</strong> : <code>.on('interactionCreate', fonction)</code> dit « appelle cette fonction à chaque clic de bouton ou commande ». Même principe que les routes Express (<a href="#/serveur">chapitre 3</a>), mais pour Discord.</li>
  <li><strong><code>discordReady</code></strong> est un drapeau : tant que le bot n'est pas connecté, les fonctions d'envoi sortent sans rien faire (<code>if (!discordClient || !discordReady) return;</code>).</li>
</ol>
<div class="securite"><strong>Où sont les secrets ?</strong> Le jeton du bot est <code>DISCORD_TOKEN</code> et le serveur visé <code>DISCORD_GUILD_ID</code>, tous deux dans le fichier <code>.env</code> de la machine qui héberge le site. Un jeton de bot donne le contrôle complet du bot : s'il fuit, on le régénère sur le portail Discord Developer. Les identifiants de salons, de serveur et d'utilisateur Discord n'ont pas leur place dans le code ni dans les messages.</div>
<div class="attention"><strong>Un seul serveur PokéBot à la fois.</strong> Si le site tourne en même temps sur le Pi et sur un PC, le bot se connecte deux fois et chaque message part en double. C'est pourquoi la règle « jamais le serveur sur le PC et le Pi en même temps » est répétée partout.</div>

<h2>Ce que le bot envoie</h2>
<table>
<tr><th>Message</th><th>Fonction</th><th>Salon</th></tr>
<tr><td>Alerte Vinted (photo, prix, verdict, bouton 📤)</td><td><code>sendVintedAlertToDiscord</code></td><td>choisi sur chaque alerte (Veille &gt; Alertes Vinted)</td></tr>
<tr><td>Retour en stock (Radar restock)</td><td><code>sendRestockAlertToDiscord</code></td><td>choisi sur chaque boutique</td></tr>
<tr><td>Cotes qui bougent (plus de 15 % sur 7 jours)</td><td><code>sendMarketAlerts</code></td><td>trouvé par son nom : <code>#cotes-qui-bougent</code>, sinon <code>#seuils-de-prix</code></td></tr>
<tr><td>Rapport hebdomadaire par série</td><td><code>runSetReports</code></td><td>salon de chaque série, trouvé par son nom</td></tr>
<tr><td>Rappels pour relancer tes annonces (bouton ✅ Fait)</td><td><code>checkVintedReminders</code></td><td>choisi sur le rappel</td></tr>
<tr><td>Nouveau lien du site, alertes du Pi (disque, sauvegardes)</td><td><code>postNewPublicLink</code>, <code>alertDiscord</code></td><td><code>PUBLIC_LINK_CHANNEL_ID</code> du <code>.env</code></td></tr>
<tr><td>Analyses de prix, analyses programmées</td><td><code>sendDiscordBot</code></td><td>Réglages &gt; Discord, ou salon de la tâche</td></tr>
</table>
<p>La plupart des salons se choisissent depuis le site, dans des listes déroulantes alimentées par <code>refreshChannels</code>. Le serveur vérifie aussi que le salon envoyé par le navigateur appartient bien à ton serveur (<code>isValidGuildChannel</code>) : sans ça, un identifiant de salon d'un autre serveur aurait été accepté.</p>

<h3>Les « embeds » : des messages mis en forme</h3>
<p>Un message Discord peut être du texte simple ou un <strong>embed</strong> : une carte avec titre, couleur, miniature, champs. Les alertes Vinted en sont un. Un embed se construit en chaînant des méthodes :</p>
<pre data-source="server.js : buildVintedEmbed (raccourci)"><code>const embed = new EmbedBuilder()
  .setTitle('🔔 ' + name)
  .setURL(alert.url)                       // le titre devient un lien vers l'annonce
  .setColor(0x09B1BA)
  .setDescription(prix + verdict + ressemblance de la photo)
  .setTimestamp()
  .setFooter({ text: 'PokéBot • Alerte Vinted' });
if (alert.image) embed.setThumbnail(alert.image);</code></pre>
<p>Cette fonction est « factorisée » (écrite une seule fois et réutilisée à plusieurs endroits, au lieu d'être recopiée) : elle sert à l'envoi initial <em>et</em> au transfert vers le salon définitif, pour que l'aspect soit identique aux deux endroits.</p>

<h2>Les boutons : 📤 Transférer et ✅ Fait</h2>
<p>Un message peut porter des <strong>composants</strong>, dont des boutons. Chaque bouton a un <code>customId</code> : une étiquette que Discord renvoie au bot quand on clique. PokéBot y glisse l'identifiant de la ligne en base :</p>
<pre data-source="server.js : sendVintedAlertToDiscord (raccourci)"><code>new ButtonBuilder()
  .setCustomId('vinted_transfer_' + alert.id)    // ex. vinted_transfer_42 : l'alerte numéro 42
  .setLabel('📤 Transférer')
  .setStyle(ButtonStyle.Primary)</code></pre>
<p>Au clic, <code>handleVintedTransferButton</code> :</p>
<ol>
  <li>repère le bouton au préfixe <code>vinted_transfer_</code> et lit le numéro ;</li>
  <li>vérifie que la personne a la permission <strong>Gérer les messages</strong> (sinon n'importe qui voyant le message pourrait cliquer) ;</li>
  <li>relit l'alerte en base, recalcule son verdict ;</li>
  <li>poste une copie dans ton <strong>salon définitif</strong> (table <code>vinted_transfer_config</code>), marque l'alerte « traitée » (<code>dismissed = 1</code>) et supprime le message d'origine : « transférer » = « déplacer ».</li>
</ol>
<p>Le bouton ✅ Fait des rappels fonctionne pareil (<code>vinted_reminder_done_</code> + numéro) : il repousse l'échéance du rappel, puis grise le bouton.</p>
<p>La mention facultative (le « ping », qui fait sonner ton téléphone) d'une alerte (<code>pingOnAlert</code>) écrit <code>&lt;@identifiant&gt;</code> en tête du message pour te notifier. L'identifiant Discord est celui que tu saisis dans Alertes Vinted &gt; « Ton ID Discord » (table <code>vinted_ping_config</code>), pas une valeur du code.</p>

<h2>Les commandes /cote et /manque</h2>
<p>Ce sont des <strong>commandes slash</strong> : tu tapes « / » dans Discord et le bot propose ses commandes. Elles sont déclarées une fois, au démarrage, sur ton serveur :</p>
<pre data-source="server.js : SLASH_COMMANDS"><code>const SLASH_COMMANDS = [
  { name: 'cote', description: "Cote d'une carte (ex. : Dracaufeu ex 006)",
    options: [{ type: 3, name: 'carte', description: 'Nom et numéro de la carte', required: true }] },
  { name: 'manque', description: "Cartes manquantes d'un objectif et coût pour le compléter",
    options: [{ type: 3, name: 'objectif', description: "Nom de l'objectif (vide = tous)", required: false }] },
];
// registerSlashCommands : guild.commands.set(SLASH_COMMANDS)   (type 3 = texte libre)</code></pre>
<p>Détails à connaître :</p>
<ul>
  <li><strong>Aucun appel eBay ni Vinted.</strong> Les réponses sont lues en base, à partir des cotes précalculées (<code>cardCotesFor</code>) et des objectifs : instantané et gratuit en quota.</li>
  <li><strong>Réponse privée</strong> (<code>ephemeral: true</code>, « éphémère ») : toi seul la vois, même dans un salon public.</li>
  <li><strong>Accès réservé</strong> : <code>discordSiteUser</code> accepte soit le compte Discord renseigné sur le site (administrateur), soit un administrateur du serveur Discord. Un membre ordinaire ne peut pas lire tes données.</li>
  <li><strong><code>deferReply</code></strong> : Discord exige une réponse en 3 secondes. Le bot répond d'abord « je réfléchis » (<code>deferReply</code>), calcule, puis complète avec <code>editReply</code>.</li>
  <li><strong>Limite de 2 000 caractères</strong> par message : <code>dCut</code> raccourcit à 1 900 et ajoute « … ».</li>
</ul>
<p><code>/cote</code> cherche la carte dans le catalogue (<code>findCatalogCards</code>) : le dernier mot contenant un chiffre est pris pour le numéro, le reste pour le nom. Exemple : « Dracaufeu ex 006 » → nom « dracaufeu ex », numéro « 006 ». Il affiche la cote, ses variantes, les 3 dernières ventes, et les autres cartes possibles.</p>

<h2>Retrouver les salons par leur nom</h2>
<p>Pour les messages automatiques (cotes qui bougent, rapports par série), le bot ne connaît pas d'identifiant de salon : il <strong>cherche par le nom</strong>. Avantage : si tu recrées un salon, rien à reconfigurer.</p>
<pre data-source="server.js : marketAlertChannel (raccourci)"><code>const n = x =&gt; String(x || '').toLowerCase().normalize('NFD').replace(/[\\u0300-\\u036f]/g, '').replace(/[^a-z0-9]/g, '');
…
for (const name of MARKET_ALERT_CHANNELS) {                       // ['cotes-qui-bougent', 'seuils-de-prix']
  const c = channels.find(ch =&gt; ch.type === 0 &amp;&amp; n(ch.name) === n(name));
  if (c) return discordClient.channels.fetch(c.id).catch(() =&gt; null);
}
return null;</code></pre>
<p>La fonction <code>n</code> « normalise » un nom : minuscules, accents retirés (<code>normalize('NFD')</code> sépare « é » en « e » + accent, puis on supprime les accents), tout ce qui n'est pas lettre ou chiffre supprimé. « 📈 Cotes-qui-bougent » et « cotes qui bougent » deviennent identiques.</p>
<h3>Le cas des rapports par série</h3>
<p>Le serveur Discord a un salon par série, rangé dans des catégories « Bloc… », nommé « &lt;code&gt;-&lt;nom&gt; » (par exemple <code>#ev03-5-151</code>). <code>rapports-series.js</code> contient des fonctions « pures » (qui se contentent de calculer un résultat à partir de ce qu'on leur donne, sans lire la base ni parler à Discord, ce qui les rend faciles à tester) :</p>
<ul>
  <li><code>matchSetChannels</code> associe chaque série à un salon par ressemblance de nom, en tolérant accents, majuscules, emojis et noms coupés ;</li>
  <li><code>setCode</code> traduit le code TCGdex vers celui des salons (<code>sv03.5</code> → <code>ev3.5</code>, <code>swsh12.5</code> → <code>eb12.5</code>…) ;</li>
  <li><code>buildSetReport</code> compose le contenu à partir des cotes précalculées.</li>
</ul>
<p>Une association faite à la main sur le site (Réglages &gt; Discord) l'emporte toujours (<code>set_report_channels</code>). Le rapport part <strong>le lundi à 9 h</strong>, une fois, quand les cotes du jour sont calculées ; il peut être désactivé, et les séries sans cote ni vente sont sautées. Envoi étalé : un salon toutes les 20 s (<code>SET_REPORT_GAP_MS</code>). Dernier envoi comparé au précédent grâce à <code>set_report_history</code> (l'évolution d'une semaine à l'autre).</p>
<div class="note">La passation du 15/12 signale « confirmer l'envoi réel du rapport par série » : celui du lundi 14/12 n'a pas été constaté, le prochain est le 21/12. Le fonctionnement décrit ici vient du code ; son effet réel sur ton serveur reste à confirmer.</div>

<h2>Cotes qui bougent : éviter de répéter</h2>
<p><code>sendMarketAlerts</code> garde les cartes suivies ou manquantes d'un objectif dont la cote <em>fiable</em> (au moins 5 ventes) a varié d'au moins 15 % sur 7 jours. Pour ne pas répéter, la table <code>market_alerts_sent</code> retient la date de chaque envoi : une même carte n'est annoncée qu'une fois par semaine (<code>MARKET_ALERT_REPEAT_MS</code>). Sans salon trouvé, rien n'est marqué envoyé : l'alerte repartira au calcul suivant.</p>

<h2>Préparer le serveur Discord</h2>
<p>Le guide <code>deploy/GUIDE-DISCORD.md</code> propose une structure (catégories ACCUEIL, ALERTES, ANALYSES, SITE) et le script <code>deploy/preparer-discord.js</code> qui crée les salons manquants. Il est prudent par construction : simulation par défaut, option <code>--appliquer</code> pour créer vraiment, <strong>ne supprime ni ne renomme rien</strong>, lit le jeton dans le <code>.env</code> sans le redemander, et passe par l'API web de Discord (de type REST : de simples demandes HTTP, une par action) sans reconnecter le bot, donc sans doublon. Il demande temporairement au bot les droits « Gérer les salons » et « Gérer les rôles », à retirer ensuite.</p>
<p>Permissions minimales du bot : voir les salons, envoyer des messages, intégrer des liens, voir les anciens messages, utiliser les commandes. Il n'a pas besoin d'être administrateur.</p>

<details class="quiz"><summary>Question : pourquoi le bot ne demande-t-il que l'intent « Guilds » ?</summary>
<p>Parce qu'il n'a pas besoin de lire les messages des membres : il envoie des messages et réagit aux boutons et commandes (qui arrivent comme des « interactions », pas comme des messages). Demander moins de droits réduit ce qu'un incident pourrait exposer.</p></details>
<details class="quiz"><summary>Question : que se passe-t-il si tu lances PokéBot sur ton PC alors que le Pi tourne déjà ?</summary>
<p>Le bot se connecte deux fois avec le même jeton : alertes en double, boutons traités deux fois. Le serveur du PC ne doit tourner que lorsque le Pi est arrêté.</p></details>
<details class="quiz"><summary>Question : comment le bot trouve-t-il le salon des cotes qui bougent sans identifiant en dur ?</summary>
<p>Il parcourt la liste des salons du serveur et compare les noms après normalisation (minuscules, sans accents ni symboles) à une liste de noms attendus, <code>cotes-qui-bougent</code> puis <code>seuils-de-prix</code>.</p></details>
`});
