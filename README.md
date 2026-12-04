# La Taverne

Jeu de rôle textuel solo, en français, où une IA (l'API Claude d'Anthropic) tient le rôle du maître du jeu. C'est une PWA : un site installable sur PC et sur téléphone, qui fonctionne hors ligne pour relire tes campagnes.

- **Le monde est préparé à l'avance** (bible du monde) : le narrateur le fait vivre sans l'inventer.
- **Les dés sont tirés par l'app**, jamais par l'IA. Tu lances le d20 en le faisant glisser.
- **L'état est tenu par l'app** : PV, objets, PNJ, quêtes, temps. L'IA propose des changements, l'app les vérifie et refuse ceux qui sont illégaux.
- **Un compagnon dès le départ** (facultatif) : un personnage ou un animal choisi à la création, joué par le MJ, qui combat à tes côtés et progresse avec toi. D'autres PNJ peuvent proposer de rejoindre le groupe en cours d'aventure.
- **Combats tactiques sur plateau**, avec initiative, portée, couvert, attaques d'opportunité, sorts de zone. L'écran montre qui joue, ce qu'il te reste ce tour-ci, tes chances contre la cible et l'intention de chaque ennemi ; les rencontres sont équilibrées automatiquement selon ton niveau.
- Tu paies uniquement ta consommation d'API, avec ta propre clé.

---

## 1. Démarrer sur ton PC

Prérequis : [Node.js](https://nodejs.org) 20 ou plus récent.

Sous Windows : double-clique sur `C:\TaverneV3\lancer-app.bat`.

Sinon, dans un terminal :

```bash
cd app
npm install
npm run dev
```

Ouvre ensuite http://localhost:5173, va dans **Réglages** et colle ta clé API (créée sur https://console.anthropic.com, rubrique *API Keys*). Clique sur **Tester la clé**.

Puis, dans la Taverne : **⚡ Aventure rapide** (personnage tiré au hasard, monde Sombrecloche, partie lancée tout de suite) ou **Nouvelle aventure** (choix du monde et création du personnage).

Chaque partie commence ailleurs : l'app tire au sort une accroche de quête de la bible, son lieu de départ et son commanditaire, une situation d'ouverture, l'heure et la météo.

## 2. Ta clé API

- Elle est stockée **uniquement sur l'appareil** (localStorage du navigateur), n'est envoyée qu'à `api.anthropic.com`, n'est jamais affichée en entier et n'est **jamais incluse** dans les sauvegardes ni dans la synchro.
- L'app appelle l'API directement depuis le navigateur (en-tête `anthropic-dangerous-direct-browser-access`). C'est acceptable pour un usage personnel. **Ne déploie jamais l'app avec ta clé dans le code** : chacun saisit la sienne dans ses Réglages.
- Conseil : crée une clé dédiée à la Taverne et fixe une limite de dépense mensuelle dans la console Anthropic.

## 3. Coûts estimés

Modèles par défaut (modifiables dans les Réglages) :

| Rôle | Modèle | Pourquoi |
|---|---|---|
| Narrateur (récit, moments forts des combats) | `claude-sonnet-5-5` | qualité d'écriture |
| Arbitre (actions simples) | `claude-haiku-5-5` | rapide, très économique |
| Résumés, contrôle de continuité, tactique ennemie, fin de combat | `claude-haiku-5-5` | appels fréquents et courts |

Avec le monde Sombrecloche, environ 7 000 jetons de contexte fixe (résumé et index du monde) sont **mis en cache** et relus à 1/20 du prix. L'historique récent est découpé en un bloc par tour : à chaque tour, seul le nouveau bloc est écrit, les précédents sont relus depuis le cache.

Mesuré sur des tours réels (`npm run cout-tour`) : **environ 0,023 $ par tour** en mode « Qualité » (récit par Sonnet), **environ 0,004 $ par tour** en mode « Économique » (récit par Haiku), soit 2,50 $ ou 0,40 $ pour 100 tours. Les deux boutons sont en haut de **Réglages › Modèles et coût**. Le coût de la campagne est affiché en haut de l'écran de partie, et le détail (jetons, cache) dans le menu ☰. Le mode développeur montre le coût de chaque tour.

En partie réelle, la campagne d'Anselme (V3.0.2) est revenue à **0,053 $ par tour**, deux fois la mesure : entre deux tours, on dépasse souvent 5 minutes (lecture, jet de dé, pause), le cache expirait et tout le contexte (15 000 à 36 000 jetons) était réécrit au prix fort, un tour sur trois. Depuis la V3.0.3, sans changer de modèle :

- le cache dure **1 heure** par défaut (l'écriture coûte un peu plus, mais le contexte n'est plus réécrit après chaque pause) ;
- la **réflexion étendue du narrateur est coupée** (Sonnet 5.5, `thinking: between_tools`) : le récit n'en a pas besoin et elle se facturait en jetons de sortie, les plus chers. Réactivable dans les Réglages ;
- **Sonnet n'écrit plus que le récit, le lieu et les 3 suggestions.** Les souvenirs et les tournures sont extraits par Haiku, dans le même appel que le contrôle de continuité (schéma `ReviewSchema`) ; si le contrôle est désactivé, Haiku extrait quand même les souvenirs. Environ 230 jetons de sortie Sonnet en moins par tour ;
- **le narrateur relit un contexte plus léger** (−19 %, de 4 600 à 3 800 jetons sur la partie d'Anselme) : fiche du personnage sans caractéristiques ni détail technique des objets, PNJ sans statistiques de combat et avec leurs 6 dernières connaissances, 3 fiches de la bible au lieu de 4, et plus de souvenirs des tours qu'il relit déjà en entier dans l'historique. L'arbitre garde le contexte complet.

Mesuré (`npm run cout-tour`, 5 tours enchaînés sans pause) : **0,023 $ par tour**, contre 0,028 $ avant les deux derniers points. Le gain principal se fait sur les pauses : appliqué aux 24 tours de la campagne d'Anselme, le cache d'une heure aurait évité 6 des 8 réécritures complètes (les 2 autres suivaient une pause de plus d'une heure). Estimation en partie réelle : **environ 0,025 $ par tour au lieu de 0,053 $**.

Pour réduire encore la facture : longueur « Courte », tactique ennemie « Script local », ou désactiver la passe de contrôle de continuité. Le narrateur sur Opus (`claude-opus-5-5`) coûte environ deux fois plus.

## 4. Installer sur ton téléphone

L'installation d'une PWA exige une adresse **https** : déploie d'abord l'app (section 5).

- **Android (Chrome)** : ouvre l'adresse, menu ⋮ › *Ajouter à l'écran d'accueil* (ou *Installer l'application*).
- **iPhone (Safari)** : ouvre l'adresse, bouton Partager › *Sur l'écran d'accueil*.

Ensuite, saisis ta clé dans les Réglages **sur le téléphone** (chaque appareil garde la sienne).

Pour un simple essai sur le Wi-Fi de la maison : `npm run dev -- --host`, puis ouvre l'adresse « Network » affichée sur le téléphone. Dans ce mode, l'installation et le hors-ligne ne sont pas disponibles.

## 5. Déploiement gratuit

### GitHub Pages

1. Crée un dépôt GitHub et pousse le contenu du dossier `app` à sa racine.
2. Dans le dépôt : *Settings › Pages › Build and deployment › Source* : **GitHub Actions**.
3. Le workflow `.github/workflows/pages.yml` construit et publie l'app à chaque push sur `main`, à l'adresse `https://<ton-pseudo>.github.io/<nom-du-depot>/`.

### Netlify

1. Sur https://app.netlify.com : *Add new site › Import an existing project*, choisis le dépôt.
2. Les réglages viennent de `netlify.toml` (`npm run build`, dossier `dist`). L'app est servie à la racine du domaine.

## 6. Sauvegarder, restaurer, passer d'un appareil à l'autre

- **Réglages › Sauvegarder** télécharge un fichier JSON (campagnes, personnages, mondes importés).
- **Réglages › Restaurer** le recharge sur un autre appareil. La version la plus récente de chaque campagne est conservée.
- Une partie est enregistrée **à chaque action**, combat compris : tu peux fermer l'app en plein combat et reprendre au même endroit.

### Parties centralisées : synchro automatique entre appareils (facultative)

Un petit Cloudflare Worker + KV (gratuit) garde une copie de tes parties en ligne. Une fois réglé, tout est **automatique** : l'app se synchronise à l'ouverture, quand tu reviens dessus, toutes les 2 minutes quand elle est affichée et quelques secondes après chaque tour. Rien n'est écrasé : la copie en ligne et celle de l'appareil sont **fusionnées** (la version la plus récente de chaque partie gagne, et une partie supprimée l'est partout). La clé API n'est jamais envoyée.

Mise en place, une seule fois :

```bash
cd worker
npx wrangler login                            # ouvre Cloudflare dans le navigateur : « Allow »
npx wrangler kv namespace create TAVERNE      # copie l'id renvoyé dans wrangler.toml
npx wrangler deploy                           # affiche l'URL du Worker
npx wrangler secret put SYNC_TOKEN            # choisis un long jeton secret
```

1. Sur un premier appareil : **Réglages › Synchro entre appareils**, indique l'URL du Worker et le jeton. « ✓ Synchronisé à … » s'affiche.
2. Touche **Copier pour un autre appareil**, envoie le texte copié (`taverne-sync:…`) sur l'autre appareil (AirDrop, Notes…) et colle-le dans le champ d'adresse de ses Réglages. C'est tout.

Si deux appareils jouent la **même** partie en même temps, c'est le dernier tour joué qui gagne : joue une partie donnée sur un appareil à la fois.

## 7. Créer ton propre monde

Le monde se construit **à part**, avec Claude, puis s'importe dans l'app :

1. Ouvre `C:\TaverneV3\MONDE\PROMPT_CREATION_MONDE.md` et donne-le à Claude (ou lance Claude Code dans le dossier `MONDE`). Il suit le modèle `MODELE_MONDE.md`, étape par étape, avec ta validation.
2. Il écrit les fichiers dans `MONDE/<nom_du_monde>/` (`00-identite.md` … `13-ton-narrateur.md`) et un `monde.json`.
3. Vérifie-le en ligne de commande : `npm run monde:verifier -- ../MONDE/<nom_du_monde>`.
4. Dans l'app : **Mondes › Importer un dossier de monde**. Un rapport liste les liens cassés, champs vides, doublons, lieux sans distance, PNJ sans lieu, factions sans chef, monstres sans région et seuils de complétude. Les erreurs bloquantes empêchent l'import.

Format attendu : `## [type:identifiant] Nom` puis des lignes `- champ: valeur`. Les liens entre éléments se font par identifiant (`ville:crosshaven`). Un champ secret commence par `SECRET` : le narrateur ne le voit pas tant que la condition de découverte n'est pas remplie.

Après l'import, le monde est **verrouillé et versionné**. L'**éditeur de monde** (bouton *Éditer*) permet de modifier les fiches, de demander à l'IA de **compléter** une catégorie (propositions à valider une par une), de lancer un **contrôle de cohérence** et de valider les **ajouts de campagne** (mode Souple). Chaque enregistrement crée une nouvelle version ; les campagnes en cours gardent la leur.

Mondes fournis :

| Monde | Genre | État |
|---|---|---|
| **Sombrecloche** | fantasy sombre, marais et cloches | complet : 26 PNJ, 21 monstres, 62 objets, 10 secrets, 12 quêtes, 5 menaces, 3 plans |
| Station Hélix | science-fiction, huis clos | esquisse (à compléter avec l'éditeur) |
| Poussière-Rouge | western horrifique | esquisse (à compléter avec l'éditeur) |

## 8. Comment se joue un tour

1. Tu écris une action ou tu touches une suggestion. L'étiquette colorée indique la compétence qui sera lancée.
2. L'**arbitre** décide en JSON strict : jet nécessaire ou non, compétence, niveau de difficulté (trivial 5, facile 8, moyen 12, difficile 15, très difficile 18, quasi impossible 22), conséquences en cas de réussite et d'échec. Si l'action est ambiguë, il pose **une** question ; si elle est impossible (« Ton personnage ne possède pas de corde »), il refuse et propose une alternative.
3. Tu **lances le d20** en le faisant glisser. Avantage et désavantage, 20 et 1 naturels sont gérés.
4. L'app **applique** les changements légaux (PV, objets, lieu, temps, attitudes, horloges…) et refuse les autres.
5. Le **narrateur** raconte ce résultat figé, sans pouvoir le modifier, puis propose 3 suggestions : une prudente, une audacieuse, une inattendue. Chacune affiche sa difficulté, son DD et tes chances (« facile · DD 8 · 75 % ») : c'est **exactement** le jet qui sera lancé si tu la choisis, l'arbitre ne peut plus le changer.
6. La **passe de contrôle** vérifie la continuité (morts qui parlent, objet absent, mauvaise arme, lieu incohérent, langue étrangère…). Une contradiction n'est retenue que si le contrôleur cite le passage exact ; seule la phrase fautive est alors corrigée, par le modèle économique (plus de réécriture complète automatique).

Sous chaque tour : **Annuler**, **Éditer mon action**, **Régénérer**, **Corriger** (réécrit le tour en signalant l'erreur, sans relancer les dés) et **Signaler** une incohérence.

L'onglet **Maître du jeu** du panneau personnage est un chat hors fiction, gratuit en tours : résumé, correction de souvenir, modification du personnage, des quêtes, des PNJ, réécriture d'un passage.

Mémoire : tous les 10 tours, un résumé cumulatif est produit et les fiches des PNJ sont mises à jour (humeur, ce qu'ils savent, ce qu'ils pensent de toi). Les **souvenirs** (menu › Souvenirs) sont retrouvés par mots-clés et par personnage à chaque tour. Après plus de 12 heures d'absence, un résumé « Précédemment… » s'affiche.

## 9. Musique d'ambiance (facultative)

Place des fichiers audio libres de droits dans `public/audio/` et décris-les dans `public/audio/playlist.json` :

```json
[
  { "titre": "Feu de cheminée", "fichier": "taverne.mp3", "ambiance": "recit" },
  { "titre": "Tambours", "fichier": "combat.mp3", "ambiance": "combat" }
]
```

Active ensuite **Réglages › Musique d'ambiance automatique**. Sources possibles : la bibliothèque audio de YouTube Studio, Freesound, incompetech (vérifie la licence de chaque piste). Les sons de dés sont synthétisés et ne demandent aucun fichier.

## 10. Tests

| Commande | Ce qu'elle fait | Coût |
|---|---|---|
| `npm run verifier` | vérification des types (app et scripts) + 60 tests unitaires du moteur (dés et leur physique, règles, registre d'état, import du monde, combat et équilibrage, corrections de la V3.0.3) | gratuit |
| `npm run monde:verifier -- <dossier>` | rapport d'import d'un monde | gratuit |
| `npm run cout-tour -- --tours 5` | joue 5 tours et détaille le coût de chaque appel (arbitre, narrateur, contrôle) ; `--narrateur claude-haiku-5-5`, `--cache 5m` ou `--reflexion oui` pour comparer | 2 à 15 centimes |
| `npm run scenarios` | 6 scénarios de cohérence : PNJ mort qu'on interroge, objet absent, changement d'arme, voyage rapide, PNJ qui cache un secret, échec critique | moins de 0,30 $ |
| `npm run joueur-test -- --tours 50 --profils prudent,bourrin,bavard,voleur` | joue automatiquement et produit `reports/rapport-<date>.md` : contradictions, taux de réussite des jets, répétitions, refus, coût, comparaison avec le rapport précédent | 0,4 à 2,5 centimes par tour |

Les deux derniers ont besoin de ta clé, au choix :

- dans le fichier `app/.env.local`, sur une ligne `ANTHROPIC_API_KEY=sk-ant-...` (ce fichier est ignoré par git et n'est jamais intégré au site) ;
- ou dans la variable d'environnement : `$env:ANTHROPIC_API_KEY = "sk-ant-..."; npm run scenarios`.

Relance-les après chaque modification d'un prompt (`src/ai/prompts.ts`). Si le joueur de test signale une hausse des contradictions, annule la modification.

## 11. Organisation du code

```
app/
  src/
    engine/          moteur pur, sans interface (réutilisable pour un futur multijoueur)
      types.ts       personnage, campagne, bible, tours…
      dice.ts        dés (RNG local, générateur déterministe pour les tests)
      rules.ts       difficultés, compétences, progression, niveaux, CA
      content.ts     classes, historiques, sorts, création de personnage
      schemas.ts     contrats JSON des sorties de l'IA (arbitre, fin de tour, contrôle…)
      state.ts       registre d'état : application validée des changements
      world.ts       import Markdown/JSON, contrôle d'import, recherche des fiches pertinentes
      context.ts     contexte envoyé à l'IA (fiches pertinentes, souvenirs, rythme)
      campaign.ts    création, instantanés (annuler), réinitialisation
      combat/        plateau, règles de combat, options légales et IA scriptée
    ai/              client API (streaming, sorties structurées, cache, coûts, erreurs) et prompts système
    game/            boucle de jeu (arbitre → dés → application → narrateur → contrôle), combat, MJ hors fiction
    screens/ ui/     interface React
    worlds/          mondes fournis (Markdown au format du modèle)
    sw.ts            service worker (hors ligne, rappels)
  scripts/           vérification de monde, joueur de test, scénarios, icônes
  worker/            synchro Cloudflare (facultative)
```

## 12. Limites connues

- **Hors périmètre**, comme prévu : multijoueur, crédits et boutique, mondes communautaires, énigmes quotidiennes. Le moteur est séparé de l'interface pour permettre le multijoueur plus tard.
- **Images générées** (portraits, galerie) : non incluses, elles demandent un autre service que l'API Claude. Le portrait est un emoji ou des initiales.
- **Rappels** : ils utilisent la synchronisation périodique du navigateur, disponible seulement sur Chrome et Edge pour Android et PC avec l'app installée. Pas de rappel sur iPhone.
- **Export PDF** : passe par l'impression du navigateur (menu › Exporter en PDF, puis « Enregistrer au format PDF »).
- Les **coûts affichés** sont des estimations calculées à partir des jetons renvoyés par l'API et des tarifs inscrits dans `src/ai/client.ts`.
