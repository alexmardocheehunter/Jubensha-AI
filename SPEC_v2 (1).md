# SPEC.md — JUBENSHA IA
## Jeu d'enquête immersif multijoueur sur smartphone

**Version :** 2.1 (23 décembre 2026)
**Statut :** Spécification produit et technique de référence pour le MVP
**Marché de lancement :** Côte d'Ivoire, avec Abidjan comme premier terrain de test
**Type de produit :** Application web mobile / PWA
**Architecture :** React + TypeScript + Supabase + Vercel
**Maquette associée :** `maquette-jubensha-ia.html` (10 écrans en 5 étapes, style bois et aventure, tutoriel guidé, enquête de démonstration « La Nuit des Torches »)

---

# 0. Ce qui change dans la v2

## 0.1. Nouveautés de la v2.1 (23 décembre 2026)

Retours d'Alex sur la première maquette : ambiance pas assez forte, étapes pas évidentes, besoin d'un guide. La v2.1 change trois choses, marquées **[v2.1]** :

| # | Changement | Section |
|---|---|---|
| A | **Direction artistique bois et aventure** sur une île : planches de bois, cordes, torches, parchemin, nuit de jungle. Le maître du jeu IA devient **le Sage**, un masque de bois sculpté. | 5.1 et 29 |
| B | **Parcours simplifié** : 10 écrans au lieu de 15, regroupés en **5 étapes visibles** (Tribu, Rôle, Enquête, Conseil, Vérité), une seule action principale par écran, une case **« À faire »** en haut de chaque écran. | 5.2 et 30 |
| C | **Guide des règles et tutoriel guidé** : 5 cartes « Comment jouer », puis un tutoriel interactif qui éclaire l'élément à toucher (« Clique ici »), passable et relançable. | 28 |
| D | Nouvelle enquête de démonstration, **« La Nuit des Torches »** (île Boulay), qui remplace « Le Délestage » dans la maquette et les exemples. | 3.7 et 18.2 |

Aucune règle métier de la v1 ne change.

## 0.2. Nouveautés de la v2 (22 décembre 2026)

Toutes les règles métier de la v1 sont conservées (sections 1 à 13). La v2 ajoute des choix techniques précis, vérifiés dans la documentation officielle en décembre 2026, pour que l'agent de code (opencode) puisse construire le backend sans redécider l'architecture.

Les ajouts sont signalés par **[v2]** dans le texte. Les grandes nouveautés :

| # | Ajout v2 | Ce que ça fait gagner | Section |
|---|---|---|---|
| 1 | Sessions invités par **Supabase Anonymous Sign-ins** + code de reprise à 4 chiffres | Pas de compte, reprise après actualisation, sécurité RLS standard | 14 |
| 2 | **« La base décide, le temps réel prévient »** : Broadcast privé déclenché depuis Postgres (`realtime.send`), révision optimiste, resynchronisation par numéro de séquence | Pas de désynchronisation, pas de fuite de secrets par WebSocket | 15 |
| 3 | Secrets dans un **schéma `private` non exposé**, lus seulement par des fonctions `security definer` | Impossible de lire les secrets avec la clé publique, même en connaissant l'id | 16 |
| 4 | Maître du jeu IA : **contexte filtré**, sortie structurée **AI SDK 7 `Output.object` + Zod**, contrôle de fuite, réponses de secours | L'IA ne peut ni inventer ni révéler | 17 |
| 5 | **Format de scénario YAML → JSON versionné**, validé par Zod et par un script de cohérence | Un scénario publié ne casse jamais une partie en cours | 18 |
| 6 | **QR code et carte souvenir générés dans le navigateur**, partage par Web Share API | Zéro coût serveur, partage WhatsApp natif | 19 |
| 7 | Hébergement **Vite + Nitro** sur Vercel, nouvelles clés Supabase `sb_publishable` / `sb_secret` | Routes API sans framework lourd, clés à jour avant la fin des anciennes | 20 |
| 8 | Schéma SQL esquissé, contrats d'API, structure du dépôt, `AGENTS.md` et `opencode.json` prêts à copier | opencode démarre directement | 21 à 25 |
| 9 | Minuteur de phase sans tâche planifiée (`phase_ends_at` + transition paresseuse) | Pas de cron par partie | 15.5 |
| 10 | Tests de sécurité obligatoires (lecture croisée de secrets, double vote, conflit de révision, jeu de questions pièges pour l'IA) | Les critères d'acceptation 5, 9, 10, 12 deviennent automatisés | 26 |

---

# 1. Vision du produit

## 1.1. Concept

Jubensha IA est une application de jeu d'enquête immersive dans laquelle un groupe d'amis se réunit physiquement pour résoudre une affaire fictive.

Chaque participant utilise son propre smartphone. Il reçoit un personnage, une identité et des informations confidentielles que les autres joueurs ne connaissent pas nécessairement.

Les joueurs doivent discuter, enquêter, confronter leurs informations, découvrir des indices et identifier la vérité.

L'intelligence artificielle intervient comme maître du jeu : elle anime l'expérience, répond aux questions autorisées, présente les événements et accompagne les joueurs dans leur enquête.

**Promesse produit :** « Réunis tes amis. Scannez le QR code. Chacun reçoit un secret. Découvrez ensemble la vérité. »

**[v2.1]** Dans la maquette, le maître du jeu IA s'appelle **le Sage** : un masque rond en bois sculpté, couronné de feuilles, aux yeux couleur lagon. Il remplace le « Commissaire Akwaba » de la v2. Le nom et l'apparence restent à valider pendant les tests papier.

## 1.2. Problème identifié

Les groupes d'amis recherchent des activités originales à faire ensemble, notamment pendant les soirées, anniversaires, sorties et événements privés.

Les jeux classiques peuvent manquer de renouvellement. Les expériences immersives physiques nécessitent souvent de se déplacer, de réserver et de payer un tarif relativement élevé.

Jubensha veut rendre l'expérience d'enquête immersive accessible à un groupe qui souhaite jouer directement dans son environnement : maison, anniversaire, espace privé ou événement.

## 1.3. Positionnement

Jubensha n'est pas :
- Un simple jeu de quiz.
- Un jeu de rôle complexe nécessitant plusieurs heures d'apprentissage.
- Un chatbot auquel les joueurs posent librement des questions.
- Une plateforme de jeu à distance au lancement.

Jubensha est une expérience sociale scénarisée, accessible depuis un navigateur mobile, dans laquelle les joueurs incarnent des personnages et doivent découvrir une vérité commune.

Le produit doit privilégier le plaisir de jouer, la fluidité et les interactions humaines plutôt que la sophistication technique visible.

---

# 2. Marché cible et utilisateurs

## 2.1. Cible prioritaire

Le premier marché est constitué de groupes d'amis ivoiriens, principalement à Abidjan.

Situations d'utilisation : soirées entre amis, anniversaires, réunions et sorties privées, activités de groupe, événements organisés, team building et animations d'entreprise.

Le produit doit pouvoir séduire des personnes qui ne sont pas nécessairement habituées aux jeux d'enquête.

## 2.2. Profils utilisateurs

**L'organisateur / hôte** : crée une partie, choisit une enquête, affiche le QR code, attend les participants, lance et contrôle le déroulement de la partie, peut consulter le résultat final.

**Le joueur** : rejoint une partie par QR code ou code, reçoit un personnage, consulte ses informations privées, participe aux discussions, découvre les indices auxquels il a accès, vote ou formule une accusation selon les règles.

**L'administrateur de la plateforme** : crée et gère les enquêtes, publie les scénarios, gère les versions, consulte les statistiques d'utilisation, suit les erreurs et les coûts IA.

**[v2]** L'hôte est aussi un joueur dans le cas courant (il reçoit un personnage). Un mode « hôte non joueur » (animateur d'événement) est prévu dans le modèle de données (`game_players.is_playing = false`) mais n'est pas obligatoire au MVP.

---

# 3. Périmètre fonctionnel du MVP

## 3.1. Paramètres de lancement

| Élément | Décision MVP |
|---|---|
| Mode de jeu | Présentiel uniquement |
| Nombre de joueurs | 4 à 8 |
| Nombre conseillé pour les premiers tests | 4 à 6 |
| Organisateur | 1 par partie |
| Appareil | Un smartphone par joueur |
| Langue | Français |
| Durée cible | 25 à 45 minutes |
| Interface | Web mobile / PWA |
| Connexion | Internet nécessaire |
| Inscription des invités | Sans compte classique obligatoire |
| Scénarios | Catalogue pré-écrit et validé |

Ces paramètres constituent le périmètre initial. Ils pourront évoluer après les tests utilisateurs.

## 3.2. Création d'une partie

L'hôte doit pouvoir :
1. Accéder à l'application.
2. Parcourir les enquêtes disponibles.
3. Consulter le résumé d'une enquête, sa durée et son nombre de joueurs.
4. Sélectionner une enquête.
5. Créer une nouvelle salle.
6. Obtenir un code de salle et un QR code.
7. Afficher la salle d'attente.
8. Voir les joueurs qui rejoignent la partie.
9. Démarrer lorsque les conditions sont réunies.

Chaque partie possède un identifiant unique et un état clairement défini.

**[v2] Code de salle.** 6 caractères tirés de l'alphabet `ABCDEFGHJKMNPQRSTUVWXYZ23456789` (sans 0/O, 1/I/L), affichés `KPL-482`. Unicité garantie par un index unique partiel sur les parties non terminées. Le code expire quand la partie passe à `completed` ou `cancelled`, ou 12 h après sa création. Le QR code encode l'URL `https://<domaine>/j/KPL482`.

**[v2] Démarrage.** Le bouton « Lancer » n'est actif que si le nombre de joueurs présents est dans `[min_players, max_players]` de la version d'enquête choisie. Le serveur revérifie.

## 3.3. Rejoindre une partie

Un joueur doit pouvoir :
1. Scanner le QR code ou saisir un code.
2. Accéder à la salle.
3. Choisir un pseudonyme.
4. Confirmer sa présence.
5. Recevoir son personnage lorsque la partie commence.

L'expérience d'inscription doit être très courte. Le joueur invité ne doit pas être obligé de créer un compte avec email et mot de passe.

La solution d'identification temporaire devra permettre de retrouver une session après une actualisation ou une reconnexion. Le mécanisme de récupération doit être sécurisé et ne pas permettre à un autre joueur de récupérer le personnage d'un participant.

**[v2] Solution retenue :** voir section 14 (session anonyme Supabase conservée par le navigateur, plus code de reprise à 4 chiffres affiché uniquement sur la fiche du joueur, pour changer de téléphone).

**[v2]** On ne peut plus rejoindre une partie une fois qu'elle est `in_progress`, sauf par le code de reprise d'un joueur déjà inscrit.

## 3.4. Distribution des personnages

Au démarrage, le système attribue un personnage à chaque joueur.

Chaque personnage dispose de : un nom, une présentation publique, une histoire personnelle, un objectif individuel éventuel, des informations confidentielles, des relations avec les autres personnages, des informations initiales, des secrets à préserver.

Les personnages doivent être attribués de manière cohérente avec le scénario et le nombre de participants.

**Règle fondamentale :** deux joueurs ne doivent pas recevoir accidentellement le même personnage, sauf si un scénario prévoit explicitement une exception.

Les secrets d'un personnage ne doivent jamais être transmis dans les données publiques de la partie.

**[v2] Mise en œuvre.**
- Le scénario déclare, pour chaque nombre de joueurs possible, la liste des personnages joués (`casting[n]`). Les personnages non joués deviennent des **personnages non joueurs** présentés par le maître du jeu (exemple dans la maquette : à 4 joueurs, Serge et Mariam).
- Le tirage est fait côté serveur dans une seule transaction, avec un mélange cryptographique (`crypto.getRandomValues` ou `gen_random_uuid()` comme clé de tri).
- La contrainte `unique (game_id, character_id)` sur `player_roles` rend le doublon impossible au niveau de la base. Une exception de scénario passe par un champ explicite `allow_duplicate: true` sur le personnage, qui retire ce personnage de la contrainte (index unique partiel).

## 3.5. Déroulement d'une enquête

Une partie doit suivre une progression structurée.

**Phase 1 : Découverte** : présentation de l'affaire, présentation des personnages, lecture des informations personnelles, présentation des règles, lancement officiel de l'enquête.

**Phase 2 : Investigation** : découverte progressive des indices, consultation des éléments accessibles, discussion entre les joueurs, questions au maître du jeu IA, possibilité de confronter des informations, progression contrôlée par le moteur de jeu.

**Phase 3 : Accusations** : les joueurs formulent leur hypothèse, le système collecte les votes, un joueur ne peut voter qu'une seule fois par scrutin, les votes restent confidentiels jusqu'au moment prévu par le scénario.

**Phase 4 : Verdict** : révélation de la vérité, présentation de la chronologie, explication du rôle des personnages, révélation des secrets, affichage du résultat collectif.

**Phase 5 : Souvenir** : après la partie, l'application génère une carte souvenir partageable. Elle peut contenir le nom de l'enquête, la date de la partie, le résultat collectif, une statistique amusante, un titre ou une distinction attribuée aux joueurs.

Les informations confidentielles ne doivent jamais apparaître sur une carte publique sans autorisation explicite.

**[v2]** Les phases sont des **étapes** (`steps`) du scénario. Une phase peut contenir plusieurs étapes (par exemple « Investigation, acte 1 » puis « acte 2 »). Chaque étape déclare ses conditions de sortie : action de l'hôte, minuterie écoulée, ou condition (`all_players_read_role`, `clue_unlocked: c4`…). Le Game Engine est le seul à évaluer ces conditions.

**[v2]** Dans le MVP, les révélations de la phase 4 se font **dans l'ordre du scénario**, poussées par l'hôte (« Suivant »), pour garder l'effet de surprise autour de la table.

## 3.6. Maître du jeu IA

L'IA doit apporter de la vie à l'enquête sans prendre le contrôle des règles.

Elle peut : présenter une scène, introduire un nouvel événement prévu par le scénario, reformuler un indice déjà découvert, répondre aux questions autorisées, donner des précisions narratives, maintenir l'ambiance de l'enquête, aider un joueur à comprendre les informations auxquelles il a accès.

Elle ne peut pas : inventer un nouveau coupable, modifier les faits établis, changer la chronologie, créer un indice qui contredit le scénario, révéler un secret auquel le joueur n'a pas accès, modifier arbitrairement les règles, donner directement la solution avant la phase de révélation.

Les réponses doivent être contrôlées par les permissions du joueur et l'état actuel de la partie.

**[v2]** Les événements prévus par le scénario (exemple : « la clé du groupe électrogène a disparu ») sont **écrits à l'avance** dans le scénario. L'IA ne fait que les mettre en scène avec un texte d'ambiance ; si l'IA échoue, le texte écrit du scénario est affiché tel quel. Détails en section 17.

## 3.7. Catalogue d'enquêtes

Le MVP doit commencer avec un petit catalogue de scénarios entièrement écrits et testés.

Chaque enquête doit posséder : un titre, un résumé, une illustration, une durée estimée, un nombre minimum et maximum de joueurs, une difficulté, une introduction, une vérité canonique, une chronologie, une liste de personnages, des secrets, des indices, des conditions de progression, des conditions de victoire ou de résolution, une version publiée.

Les enquêtes doivent être adaptées aux références culturelles et aux habitudes du public ivoirien.

Exemples de directions narratives : une trahison entre amis, une affaire mystérieuse pendant une soirée, un conflit autour d'un héritage familial, un événement étrange dans un maquis, une disparition lors d'une fête, une affaire impliquant plusieurs personnes qui cachent chacune quelque chose.

Ces exemples sont des pistes éditoriales, pas des scénarios déjà validés.

Les premiers scénarios doivent être simples à comprendre, riches en rebondissements et suffisamment courts pour maintenir l'attention.

**[v2.1] Exemple écrit pour la maquette : « La Nuit des Torches ».** Week-end de camping à l'île Boulay pour les 30 ans de Prisca, au campement « Chez Awa ». À 22 h 40, une rafale éteint toutes les torches ; quand elles sont rallumées à 22 h 44, la cagnotte du séjour (450 000 F) a disparu de la cabane de Prisca. Six personnages (Prisca, DJ Dido, Awa, Junior, Mariam, Serge), cinq indices, un coupable : le DJ, endetté, qui avait lu l'alerte météo dans le groupe WhatsApp du campement, vidé les torches devant la cabane l'après-midi et pris l'argent avec sa lampe frontale verte. Cette mini-enquête sert de **jeu de test** pour le code (fixture) et pour les tests de fuite de l'IA. Elle doit passer le test papier comme les autres avant d'être publiée. (« Le Délestage », l'exemple de la v2, reste une piste d'enquête possible pour le catalogue.)

---

# 4. Principes de conception du jeu

## 4.1. La vérité canonique

Chaque enquête possède une vérité fixe. Elle constitue la référence absolue de la partie : qui est responsable, ce qui s'est réellement passé, dans quel ordre, quels personnages connaissent quelles informations, quels indices permettent de découvrir la vérité.

Cette vérité ne peut pas être modifiée par l'IA pendant une partie.

**[v2]** La vérité canonique est stockée dans `private.story_versions.content.truth` et n'est jamais transmise au modèle avant l'étape `revealing`.

## 4.2. Séparation des moteurs

**Story Engine** : contient la vérité du scénario, définit les personnages, les secrets, les indices, la chronologie.

**Game Engine** : gère les états de la partie, attribue les personnages, vérifie les permissions, autorise ou bloque les actions, gère les votes, contrôle la progression, détermine le moment de révélation.

**AI Game Master** : génère les réponses narratives, anime l'enquête, reformule les éléments, accompagne les joueurs dans les limites autorisées.

L'IA ne doit jamais être responsable des décisions critiques du Game Engine.

**[v2] Traduction en code.**
- Story Engine = un package TypeScript pur `packages/story` (schéma Zod, chargeur, validateur, fonctions de lecture filtrées). Aucune dépendance réseau.
- Game Engine = un package TypeScript pur `packages/engine` : une fonction `reduce(state, action, story) → { state, events, errors }` sans effet de bord, testable sans base de données. Les routes API l'appellent puis écrivent le résultat en base dans une transaction.
- AI Game Master = `server/lib/gm/` : construit le contexte autorisé à partir de la sortie du Story Engine, appelle le modèle, valide la sortie. Il n'a aucun accès en écriture à `game_state`.

## 4.3. Gestion des états

États possibles : `waiting`, `ready`, `in_progress`, `paused`, `voting`, `revealing`, `completed`, `cancelled`.

Les transitions doivent être contrôlées côté serveur. Une partie terminée ne doit plus accepter de nouvelles actions de jeu.

**[v2] Transitions autorisées** (toute autre transition est refusée avec `409 invalid_transition`) :

| De | Vers | Déclencheur |
|---|---|---|
| `waiting` | `ready` | nombre de joueurs dans la plage autorisée (automatique) |
| `ready` | `waiting` | un joueur part et on repasse sous le minimum |
| `ready` | `in_progress` | hôte : `start` (attribution des rôles dans la même transaction) |
| `in_progress` | `paused` / `paused` → `in_progress` | hôte : `pause` / `resume` |
| `in_progress` | `voting` | hôte : `open_vote`, ou fin de minuterie de la dernière étape d'investigation |
| `voting` | `revealing` | tous les votes reçus, ou hôte : `close_vote` |
| `revealing` | `completed` | hôte : dernière révélation affichée |
| `waiting`, `ready`, `in_progress`, `paused`, `voting` | `cancelled` | hôte : `cancel` |

`completed` et `cancelled` sont terminaux. Une partie inactive depuis 6 h passe en `cancelled` lors du prochain accès (transition paresseuse).

## 4.4. Synchronisation

Les joueurs doivent voir les changements importants en temps réel : arrivée d'un participant, démarrage, nouvelle phase, publication d'un indice, ouverture du vote, révélation, fin de partie.

Les événements importants doivent être persistés en base de données. Une simple notification WebSocket ne suffit pas.

Chaque modification importante de l'état doit utiliser un numéro de révision (`revision`) pour éviter les conflits entre plusieurs actions simultanées.

**[v2]** Architecture détaillée en section 15 : la base est la source de vérité, le Broadcast privé n'est qu'un signal, chaque client sait se resynchroniser.

---

# 5. Expérience utilisateur et interface

## 5.1. Principes UX

L'interface doit être mobile-first, rapide, très lisible, adaptée aux petits écrans, facile à utiliser sans tutoriel complexe, optimisée pour les connexions mobiles courantes en Côte d'Ivoire.

L'expérience doit être compréhensible en quelques secondes.

**[v2.1] Direction visuelle : bois et aventure sur une île.** La charte complète est en section 29. En résumé : nuit de jungle en fond, boutons en planches de bois, cartes en parchemin, torches allumées, cordes en séparateurs, titres en Lilita One, texte en Nunito. Personnages illustrés, africains noirs. L'or n'est jamais l'élément principal ; la flamme orange sert d'accent pour l'action principale.

Budget performance (inchangé) : première page < 200 Ko de JavaScript compressé, polices en `font-display: swap`, textures en CSS ou WebP légers, illustrations en SVG.

## 5.2. Écrans indispensables

1. Accueil. 2. Catalogue des enquêtes. 3. Détail d'une enquête. 4. Création d'une salle. 5. Salle d'attente. 6. Rejoindre une partie. 7. Attribution du personnage. 8. Fiche personnage. 9. Interface d'investigation. 10. Consultation des indices. 11. Conversation avec le maître du jeu. 12. Vote. 13. Révélation. 14. Résultat. 15. Carte souvenir.

**[v2.1]** Les 15 fonctions ci-dessus restent toutes présentes, mais elles sont regroupées en **10 écrans** et **5 étapes** (table de correspondance en section 30). Deux comportements de la maquette sont à garder :
- **Secret flouté** sur la fiche : il faut maintenir le doigt (ou toucher) pour le lire, pour qu'un voisin de table ne le lise pas par-dessus l'épaule.
- **Carte retournée** à l'attribution : le personnage n'apparaît qu'au toucher.
- **[v2.1] Case « À faire »** en haut de chaque écran de jeu : une phrase qui dit ce que le joueur doit faire maintenant. Elle change avec l'état (exemple sur l'écran Rôle : « Touche la carte », puis « Maintiens ton doigt pour lire ton secret », puis « Confirme que tu es prêt »).

## 5.3. Priorité mobile

Les actions essentielles doivent être accessibles sans navigation excessive. Le joueur doit pouvoir retrouver son personnage, lire ses secrets, consulter les indices, poser une question, voir la phase actuelle, participer au vote.

L'application ne doit pas obliger les joueurs à consulter constamment leur téléphone au détriment de la discussion réelle.

**[v2]** Pendant l'investigation, l'écran principal affiche la **mission du moment** (exemple : « Posez le téléphone. Demandez à chacun où il était à 22 h 40. »). Le téléphone vibre (`navigator.vibrate`, quand disponible) et affiche une bannière seulement pour un nouvel indice, une nouvelle phase ou l'ouverture du vote. Le maître du jeu est limité en nombre de questions (section 17.5) pour garder la discussion autour de la table.

---

# 6. Architecture technique

## 6.1. Stack retenue

| Couche | Technologie | [v2] Précision |
|---|---|---|
| Frontend | React + TypeScript | React 19, React Router |
| Build | Vite | avec le plugin Nitro pour les routes serveur |
| Interface | Tailwind CSS + shadcn/ui | jetons de la maquette dans `tailwind.config` |
| Validation | Zod | schémas partagés client/serveur dans `packages/shared` |
| Formulaires | React Hook Form | |
| Backend | Vercel Functions / API Routes | **routes Nitro `server/api/**`**, déployées comme Vercel Functions (Fluid compute) |
| Base de données | Supabase PostgreSQL | schémas `public` (exposé) et `private` (non exposé) |
| Authentification | Supabase Auth | **Anonymous Sign-ins** pour les joueurs, e-mail OTP pour les admins |
| Temps réel | Supabase Realtime | **Broadcast privé depuis la base** + Presence |
| Fichiers | Supabase Storage | illustrations d'enquêtes (bucket public en lecture) |
| Traitements asynchrones | Supabase Queues si nécessaire | **non nécessaire au MVP** (appels IA synchrones) |
| IA | AI SDK + AI Gateway ou fournisseur compatible | **AI SDK 7**, `generateText` + `Output.object` |
| Tests | Vitest + Playwright | + tests SQL de RLS (section 26) |
| Hébergement | Vercel | Node.js 22 (requis par AI SDK 7) |

Le backend doit rester responsable des opérations sensibles.

## 6.2. Organisation des données

Tables initiales recommandées : `profiles`, `stories`, `story_versions`, `characters`, `character_secrets`, `story_clues`, `games`, `game_players`, `player_roles`, `game_events`, `game_state`, `player_discoveries`, `votes`, `game_results`, `ai_interactions`.

Les relations et contraintes exactes seront définies dans `DATABASE_SCHEMA.sql`.

**[v2]** Esquisse complète en section 21. Changement de répartition : `characters`, `character_secrets` et `story_clues` ne sont plus des tables séparées éditées à la main. Ils sont **dérivés** du JSON immuable de `story_versions.content` au moment de la publication (tables de lecture rapides, recréées à chaque version), ce qui garantit qu'une partie lit toujours la version qu'elle a figée.

## 6.3. API initiale

- `POST /api/games`
- `POST /api/games/join`
- `POST /api/games/start`
- `GET /api/games/:id`
- `GET /api/games/:id/my-role`
- `POST /api/games/:id/actions`
- `POST /api/games/:id/votes`
- `POST /api/games/:id/ai`
- `POST /api/games/:id/reveal`
- `GET /api/games/:id/results`
- `POST /api/stories`
- `POST /api/stories/:id/publish`

Les endpoints définitifs pourront être ajustés pendant l'implémentation, mais les règles de sécurité et les responsabilités doivent être conservées.

**[v2]** Contrats détaillés en section 22, avec trois ajouts : `GET /api/games/:id/state?since=` (resynchronisation), `POST /api/games/:id/rejoin` (code de reprise), `GET /api/games/by-code/:code` (aperçu avant de rejoindre).

## 6.4. Sécurité

- RLS activé sur les tables exposées.
- Secrets des personnages séparés des données publiques.
- Vérification serveur des permissions avant chaque lecture sensible.
- Clé `service_role` jamais exposée au navigateur.
- Sessions joueurs sécurisées.
- Votes protégés contre les doublons.
- Vérification de l'appartenance à la partie.
- Limitation des appels IA.
- Validation stricte des entrées et sorties IA.
- Journalisation des événements importants.

Une requête frontend ne doit jamais pouvoir récupérer l'ensemble des secrets d'une enquête simplement parce que le joueur connaît l'identifiant de la partie.

**[v2]** Détails en section 16. Points nouveaux : schéma `private` non exposé à l'API, clés `sb_publishable_…` côté navigateur et `sb_secret_…` côté serveur, Realtime en canaux privés avec « Allow public access » désactivé, CAPTCHA invisible (Cloudflare Turnstile) sur la connexion anonyme.

## 6.5. IA et formats de sortie

Les sorties IA structurées doivent être validées avec Zod.

Exemple de réponse interne : `message`, `message_type`, `visible_to`, `referenced_clues`, `allowed_actions`, `safety_status`.

Le serveur doit contrôler le résultat avant de le transmettre au joueur.

Les réponses doivent être générées à partir du contexte autorisé, et non à partir de l'intégralité des secrets de l'enquête.

**[v2]** Schéma Zod exact, construction du contexte et contrôles en section 17.

---

# 7. Administration

Un espace d'administration minimal est nécessaire.

Fonctionnalités : créer une enquête, modifier une enquête non publiée, ajouter des personnages, définir les secrets, définir les indices, définir la chronologie, définir les conditions de progression, tester une enquête, publier une version, désactiver une enquête, consulter les parties jouées, consulter les erreurs IA et les coûts associés.

Une enquête publiée doit être versionnée. Une modification ne doit pas altérer les parties déjà commencées.

L'administration doit être réservée aux utilisateurs autorisés.

**[v2] Simplification MVP.** Les scénarios s'écrivent en **YAML dans le dépôt** (`stories/<slug>/story.yaml`), relus en pull request, validés par `pnpm story:validate`, puis publiés par `pnpm story:publish <slug>` qui crée une nouvelle ligne immuable dans `story_versions`. L'espace admin web se limite au MVP à : liste des enquêtes et versions, activer/désactiver, lancer une **partie de test en solo** (un navigateur joue tous les rôles), parties jouées, journal des appels IA et coûts. L'éditeur web complet vient après le pilote.

Les admins sont des comptes e-mail (OTP) dont `profiles.role = 'admin'`. Les comptes anonymes ne peuvent jamais être admin (politique restrictive, section 16.3).

---

# 8. Modèle économique à tester

Le modèle économique n'est pas encore figé.

Pistes : partie gratuite de découverte, paiement à la partie, packs d'enquêtes, formules événementielles, offres anniversaires, offres team building, partenariats avec organisateurs d'événements.

Le premier objectif est de valider que les groupes terminent les enquêtes, souhaitent en rejouer et acceptent de payer.

Aucun prix définitif ne doit être codé en dur dans le produit avant les tests commerciaux.

**[v2]** Prévoir dès le schéma un champ `stories.access` (`free` | `paid`) et une table `game_entitlements` vide au MVP, pour brancher plus tard un paiement mobile local sans migration lourde. Le coût IA par partie (section 17.6) est la donnée qui fixera le prix plancher.

---

# 9. Validation terrain avant développement complet

## 9.1. Test obligatoire

Avant de développer toute l'application, réaliser un test papier avec 5 à 6 groupes d'amis ivoiriens. Chaque groupe doit jouer une enquête de 25 à 45 minutes. Le scénario peut être animé manuellement par un organisateur.

**[v2]** La maquette HTML peut servir de support visuel pendant ces tests (afficher la fiche personnage et les indices), l'animateur jouant le rôle du maître du jeu.

## 9.2. Indicateurs à mesurer

- Les participants comprennent-ils rapidement le concept ?
- Le scénario est-il compris sans longues explications ?
- Les joueurs discutent-ils spontanément ?
- Les secrets créent-ils de vraies interactions ?
- Les joueurs restent-ils engagés jusqu'au verdict ?
- Le groupe souhaite-t-il rejouer ?
- L'expérience est-elle suffisamment amusante pour être partagée ?
- L'organisateur est-il prêt à payer pour une prochaine partie ?

## 9.3. Critères de validation produit

Le MVP ne doit pas être considéré comme validé simplement parce que l'application fonctionne.

Signaux positifs recherchés : la majorité des groupes terminent leur partie, les participants comprennent les règles rapidement, les joueurs échangent réellement entre eux, le verdict suscite des réactions, plusieurs groupes demandent spontanément une autre enquête, une partie des organisateurs accepte de payer ou de réserver une expérience.

Les seuils chiffrés définitifs seront fixés après les premiers tests.

---

# 10. Exclusions du MVP

Jeu à distance ; application Android native ; application iOS native ; chat vocal ; éditeur libre de scénarios pour les joueurs ; génération intégrale d'enquêtes par les utilisateurs ; boutique complexe ; classement mondial ; réseau social intégré ; système de paiement avancé ; multilingue ; fonctionnement hors ligne complet.

Ces fonctionnalités pourront être étudiées après validation de l'expérience de base.

**[v2]** Également exclus du MVP : éditeur web de scénarios (remplacé par YAML + script), Supabase Queues, notifications push, comptes joueurs permanents (le chemin existe via la liaison d'identité Supabase, mais n'est pas exposé).

---

# 11. Tests et critères d'acceptation

Le MVP doit réussir les scénarios suivants :

1. Un organisateur peut créer une partie.
2. Un joueur peut rejoindre avec un QR code.
3. Plusieurs joueurs peuvent rejoindre simultanément.
4. Le système attribue des personnages uniques.
5. Chaque joueur ne voit que ses informations autorisées.
6. Une actualisation ne fait pas perdre le personnage.
7. Les événements importants sont synchronisés.
8. Les indices apparaissent dans le bon ordre.
9. Un joueur ne peut pas consulter les secrets d'un autre.
10. L'IA ne révèle pas les informations interdites.
11. L'IA ne modifie pas la vérité canonique.
12. Chaque joueur ne peut voter qu'une fois.
13. Le verdict correspond à la vérité du scénario.
14. La partie peut être terminée proprement.
15. Une carte souvenir peut être générée.
16. Les erreurs et coûts IA sont traçables.

**[v2]** Ajouts : 17. Un joueur qui change de téléphone récupère son personnage avec son code de reprise, et un code faux est refusé (5 essais max). 18. Deux actions simultanées sur la même révision : une seule passe, l'autre reçoit `409`. 19. Un client déconnecté 2 minutes retrouve l'état exact en se reconnectant. 20. Aucune donnée de `private.*` n'est lisible avec la clé publique. Voir section 26 pour l'automatisation.

---

# 12. Organisation du développement

Projet indépendant : dépôt GitHub `jubensha-ai`, projet Supabase `jubensha-ai`, projet Vercel `jubensha-ai`.

Environnements : Development, Staging, Production.

Documents techniques complémentaires : `DATABASE_SCHEMA.sql`, `API_CONTRACTS.md`, `SECURITY.md`, `TEST_PLAN.md`, `ROADMAP.md`, `AGENTS.md`.

**[v2]** Les sections 21 à 26 de ce document sont les premières versions de ces fichiers ; opencode doit les extraire dans le dépôt au premier jour (étape 0 du plan ci-dessous).

## Ordre de développement recommandé

1. Valider les scénarios sur papier.
2. Valider les parcours UX.
3. Construire l'authentification et la gestion des salles.
4. Construire les personnages et les permissions.
5. Construire le moteur de jeu.
6. Construire la synchronisation temps réel.
7. Intégrer le maître du jeu IA.
8. Construire le vote et la révélation.
9. Construire les cartes souvenirs.
10. Réaliser les tests terrain.
11. Ouvrir le pilote.

**[v2] Découpage pour l'agent de code** (chaque lot se termine par des tests verts et un commit) :

| Lot | Contenu | Fini quand |
|---|---|---|
| 0 | Monorepo, `AGENTS.md`, extraction des sections 21 à 26 en fichiers, Supabase local (`supabase start`) | `pnpm test` passe à vide |
| 1 | `packages/story` : schéma Zod, YAML « La Nuit des Torches », `story:validate` | le validateur refuse 5 scénarios cassés de test |
| 2 | Migrations SQL (section 21), RLS, fonctions `security definer`, tests SQL | tests de lecture croisée verts |
| 3 | `packages/engine` : `reduce()` et transitions (section 4.3) | 100 % des transitions testées |
| 4 | Routes : créer, rejoindre, reprise, démarrer, état | parcours 4 joueurs Playwright jusqu'à l'attribution |
| 5 | Realtime : triggers `realtime.send`, client `useGameChannel`, resynchronisation | test de coupure réseau vert |
| 6 | Indices, étapes, minuterie paresseuse | indices dans le bon ordre |
| 7 | Maître du jeu IA (section 17) + jeu de questions pièges | 0 fuite sur le jeu de tests |
| 8 | Vote, révélation, résultats, titres | double vote refusé |
| 9 | QR, carte souvenir, partage | image PNG générée sur mobile |
| 10 | Admin minimal, journal IA, coûts | coût par partie visible |

---

# 13. Règle de priorité produit

En cas de conflit entre une fonctionnalité spectaculaire et une fonctionnalité qui améliore la fluidité du jeu, privilégier la fluidité.

En cas de conflit entre une réponse IA impressionnante et la cohérence du scénario, privilégier la cohérence.

En cas de conflit entre la quantité de scénarios et leur qualité, privilégier la qualité.

**Le succès de Jubensha dépend d'abord de la qualité de l'expérience vécue autour d'une table, pas de la sophistication de son intelligence artificielle.**

---

# 14. [v2] Sessions invités

## 14.1. Choix : Supabase Anonymous Sign-ins

Un joueur qui ouvre le lien du QR code appelle `supabase.auth.signInAnonymously()`. Il obtient un vrai utilisateur Supabase (`auth.uid()`), avec le rôle Postgres `authenticated` et le claim JWT `is_anonymous = true`. Toutes les politiques RLS écrites pour des utilisateurs connectés s'appliquent donc à lui sans code spécifique. ([doc Anonymous Sign-Ins](https://supabase.com/docs/guides/auth/auth-anonymous))

Pourquoi pas une table de jetons maison : on aurait à réécrire la signature, l'expiration, le rafraîchissement et l'intégration RLS. Supabase le fait déjà, et le client `supabase-js` garde la session dans le navigateur, ce qui règle l'exigence « une actualisation ne fait pas perdre le personnage ».

## 14.2. Règles de mise en œuvre

- **Anti-abus :** activer le CAPTCHA invisible (Cloudflare Turnstile) sur la connexion anonyme, comme le recommande Supabase, car chaque connexion crée une ligne dans `auth.users`. ([doc](https://supabase.com/docs/guides/auth/auth-anonymous))
- **Limite de débit :** par défaut 30 connexions anonymes par heure et par adresse IP. Lors d'un événement (team building, salle avec un seul Wi-Fi et plusieurs tables), relever cette limite dans le tableau de bord avant l'événement. ([doc](https://supabase.com/docs/guides/auth/auth-anonymous))
- **Nettoyage :** Supabase ne supprime pas les comptes anonymes. Tâche `pg_cron` quotidienne :
  ```sql
  delete from auth.users
  where is_anonymous is true and created_at < now() - interval '30 days';
  ```
  ([doc](https://supabase.com/docs/guides/auth/auth-anonymous)). Les `game_players` liés sont anonymisés (pseudo conservé, `user_id` mis à null par `on delete set null`) pour garder les statistiques.
- **Admins jamais anonymes :** politique **restrictive** sur toutes les tables d'administration, qui exige `is_anonymous = false` (section 16.3). Supabase précise qu'une politique restrictive a besoin d'au moins une politique permissive sur la même opération. ([doc contrôle d'accès](https://supabase.com/docs/guides/auth/auth-anonymous/access-control))
- **Rendu :** l'application est une SPA (pas de rendu statique côté serveur des pages joueur), ce qui évite le piège signalé par Supabase où une page statique met en cache les métadonnées d'un utilisateur anonyme pour d'autres. ([doc](https://supabase.com/docs/guides/auth/auth-anonymous))

## 14.3. Changer de téléphone : le code de reprise

La session anonyme vit dans un navigateur. Si un joueur change de téléphone ou de navigateur, il faut un moyen sûr de récupérer **son** personnage, et seulement le sien.

- À l'inscription dans la salle, le serveur génère un **code de reprise à 4 chiffres** par joueur, stocké haché (`rejoin_code_hash`, bcrypt via `pgcrypto`).
- Le code s'affiche **uniquement sur la fiche du joueur**, dans la zone secrète.
- `POST /api/games/:id/rejoin { pseudo, code }` depuis un nouveau navigateur (lui-même connecté anonymement) : si le code est bon, le serveur réaffecte `game_players.user_id` au nouvel `auth.uid()` et l'ancien appareil perd l'accès à la prochaine lecture.
- 5 essais faux par joueur et par partie bloquent la reprise ; l'hôte peut alors réattribuer depuis la salle d'attente (« Réinitialiser l'accès de Kader »), ce qui génère un nouveau code affiché sur le téléphone de l'hôte seulement.
- Comme les politiques Realtime sont mises en cache pour la connexion jusqu'à l'expiration du JWT, garder une durée de JWT courte (1 h, valeur par défaut) pour que l'ancien appareil perde aussi l'accès aux canaux. ([doc Realtime Authorization](https://supabase.com/docs/guides/realtime/authorization))

---

# 15. [v2] Temps réel : la base décide, le temps réel prévient

## 15.1. Principe

1. Toute action passe par une route serveur (`POST /api/games/:id/actions`).
2. La route charge l'état, appelle `engine.reduce()`, puis écrit **dans une transaction** : `game_state` (avec `revision + 1`), une ou plusieurs lignes `game_events` (numéro `seq` croissant par partie), et les lignes métier (`player_discoveries`, `votes`…).
3. Un trigger sur `game_events` envoie un message **Broadcast privé** via `realtime.send` (ou `realtime.broadcast_changes`) avec une charge utile **nettoyée** : `{ seq, type, revision, public_payload }`. Jamais de secret dans ce message.
4. Le client qui reçoit le message vérifie `seq`. Si `seq = dernier_seq + 1`, il applique `public_payload`. Sinon (message perdu, reconnexion), il appelle `GET /api/games/:id/state?since=<dernier_seq>` et rejoue les événements manquants.
5. Les données privées (mon rôle, mes indices) ne voyagent jamais en Broadcast public : le message dit seulement « `private_update` pour toi », et le client relit `GET /api/games/:id/my-role`.

Pourquoi Broadcast depuis la base plutôt que Postgres Changes : Supabase indique que Broadcast from Database tient mieux la charge, permet d'envoyer seulement certaines colonnes et a une latence plus faible ; Postgres Changes vérifie les droits ligne par ligne pour chaque abonné. ([blog Broadcast from Database](https://supabase.com/blog/realtime-broadcast-from-database))

## 15.2. Canaux

| Canal | Qui peut écouter | Contenu |
|---|---|---|
| `game:<game_id>` | membres de la partie | événements publics (`player_joined`, `phase_changed`, `clue_published`, `vote_opened`, `reveal_step`, `game_completed`) |
| `player:<game_player_id>` | ce joueur seulement | signal `private_update` (nouvel indice personnel, nouveau code de reprise) |
| Presence sur `game:<game_id>` | membres | qui est en ligne (pastille verte de la salle d'attente). **Indicatif seulement**, jamais utilisé pour décider du démarrage. |

## 15.3. Autorisation Realtime

- Canaux créés avec `{ config: { private: true } }` et appel à `supabase.realtime.setAuth()` avant l'abonnement. ([doc](https://supabase.com/blog/realtime-broadcast-from-database))
- Désactiver « Allow public access » dans les réglages Realtime, sans quoi les canaux privés ne sont pas imposés. ([doc Realtime Authorization](https://supabase.com/docs/guides/realtime/authorization))
- Politiques sur `realtime.messages` avec `realtime.topic()` et la colonne `extension` (`broadcast` / `presence`). Ne **pas** exécuter `alter table realtime.messages enable row level security` : la RLS y est déjà active et la commande échoue (`42501`) en cassant la migration. ([doc](https://supabase.com/docs/guides/realtime/authorization))

```sql
-- Écouter le canal public d'une partie
create policy "members read game channel"
on realtime.messages for select to authenticated
using (
  realtime.messages.extension in ('broadcast','presence')
  and (select realtime.topic()) like 'game:%'
  and private.is_game_member(split_part((select realtime.topic()), ':', 2)::uuid)
);

-- Écouter son canal personnel
create policy "player reads own channel"
on realtime.messages for select to authenticated
using (
  realtime.messages.extension = 'broadcast'
  and (select realtime.topic()) like 'player:%'
  and private.owns_game_player(split_part((select realtime.topic()), ':', 2)::uuid)
);

-- Publier sa présence (seul envoi autorisé côté client)
create policy "members track presence"
on realtime.messages for insert to authenticated
with check (
  realtime.messages.extension = 'presence'
  and private.is_game_member(split_part((select realtime.topic()), ':', 2)::uuid)
);
-- Aucun client n'envoie de broadcast : seuls les triggers serveur le font.
```

## 15.4. Trigger d'envoi

```sql
create or replace function private.broadcast_game_event()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.visibility = 'public' then
    perform realtime.send(
      jsonb_build_object('seq', new.seq, 'type', new.type,
                         'revision', new.revision, 'payload', new.public_payload),
      new.type, 'game:' || new.game_id::text, true);
  else
    perform realtime.send(
      jsonb_build_object('seq', new.seq, 'type', 'private_update'),
      'private_update', 'player:' || new.target_player_id::text, true);
  end if;
  return null;
end $$;

create trigger game_events_broadcast
after insert on public.game_events
for each row execute function private.broadcast_game_event();
```

Note pour l'agent : la signature exacte de `realtime.send` (ordre `payload, event, topic, private`) est à vérifier dans la doc Broadcast au moment de coder ; la page lue pour cette spec décrit son rôle sans donner la signature formelle.

## 15.5. Révision et minuterie

- **Révision optimiste :** `update game_state set …, revision = revision + 1 where game_id = $1 and revision = $2`. Zéro ligne modifiée → `409 revision_conflict` ; le client relit l'état et redemande si l'action a encore un sens. Le client envoie toujours la `revision` qu'il a vue.
- **Idempotence :** chaque action porte un `client_action_id` (UUID). Contrainte unique `(game_id, client_action_id)` sur `game_events` : un double tap ou un renvoi réseau n'applique pas l'action deux fois.
- **Minuterie sans cron :** `game_state.phase_ends_at` est écrit à l'entrée de l'étape. Les clients affichent le compte à rebours. À chaque lecture ou action, le serveur vérifie `now() > phase_ends_at` et applique la transition si besoin (transition paresseuse, idempotente grâce à la révision). Le téléphone de l'hôte appelle `POST /actions { type: 'tick' }` à l'échéance pour que la transition ait lieu même si personne ne touche son écran.

---

# 16. [v2] Isolation des secrets

## 16.1. Deux schémas

- `public` : exposé à l'API Supabase (clé publique). Contient seulement des données que tout membre d'une partie peut voir, protégées par RLS.
- `private` : **non exposé** (ne pas l'ajouter aux schémas exposés de l'API). Contient la vérité canonique, les secrets, le contenu complet des indices, les codes de reprise hachés, les prompts et réponses IA bruts. Supabase recommande de garder les fonctions et données sensibles hors des schémas exposés. ([Securing your API](https://supabase.com/docs/guides/api/hardening-data-api))

## 16.2. Accès

- Le navigateur n'utilise que la **clé publiable** `sb_publishable_…` ; RLS s'applique. Le serveur utilise la **clé secrète** `sb_secret_…`, qui contourne la RLS et qui est refusée par Supabase si elle est envoyée depuis un navigateur. Les anciennes clés `anon` / `service_role` sont dépréciées début 2027 : démarrer directement avec les nouvelles. ([doc API keys](https://supabase.com/docs/guides/api/api-keys))
- Lectures sensibles par fonctions `security definer` avec `set search_path = ''`, qui vérifient `auth.uid()` :
  - `private.get_my_role(game_id)` → mon personnage, mon secret, mon objectif, mes relations, mon code de reprise (en clair une seule fois, à la création).
  - `private.get_my_clues(game_id)` → indices publics publiés + mes découvertes personnelles.
  - `private.get_reveal(game_id)` → vérité et secrets de tous, **seulement si** `game_state.status in ('revealing','completed')`.
- Ces fonctions sont appelées par les routes serveur (avec le JWT du joueur transmis), pas directement par le navigateur, pour pouvoir ajouter journalisation et limites.
- Dans les politiques, écrire `(select auth.uid())` plutôt que `auth.uid()` pour que Postgres ne réévalue pas la fonction à chaque ligne ([doc RLS](https://supabase.com/docs/guides/database/postgres/row-level-security)).

## 16.3. Politiques clés

```sql
-- Votes : jamais lisibles par les clients
alter table public.votes enable row level security;
create policy "no client read" on public.votes for select to authenticated using (false);
-- l'écriture passe par la route serveur ; le décompte par private.tally_votes() en phase revealing

-- Admin : jamais un compte anonyme (restrictive + permissive)
create policy "admins only" on public.stories
  for all to authenticated
  using (private.is_admin()) with check (private.is_admin());
create policy "no anonymous admin" on public.stories
  as restrictive for all to authenticated
  using ((select (auth.jwt()->>'is_anonymous')::boolean) is false);
```

Le motif restrictif vient de la doc Supabase ([contrôle d'accès anonyme](https://supabase.com/docs/guides/auth/auth-anonymous/access-control)).

## 16.4. Ce qui ne doit jamais arriver (à tester)

- Un `select` sur une table `public.*` avec la clé publique et le JWT du joueur B qui renvoie un secret du joueur A.
- Un message Realtime sur `game:<id>` qui contient un champ de `private.*`.
- Une réponse de `/api/games/:id` qui inclut `story_versions.content` complet.

---

# 17. [v2] Maître du jeu IA

## 17.1. Contexte autorisé (construit par le serveur, jamais par le modèle)

Pour chaque question, `buildGmContext(game, player)` assemble **uniquement** :
- le résumé public de l'affaire et la fiche publique de chaque personnage ;
- l'étape en cours et ses règles ;
- les indices **déjà publiés** pour le groupe ;
- les découvertes personnelles **de ce joueur** ;
- le personnage et le secret **de ce joueur** (pour qu'il puisse être aidé à le comprendre, jamais pour le révéler à d'autres) ;
- les `gm_notes` de l'étape : faits établis que l'IA peut confirmer, et liste `forbidden` (phrases-clés de la vérité, par exemple « l'argent est dans la housse de l'enceinte » avant l'indice c4) ;
- les 6 derniers échanges de ce joueur avec le maître du jeu.

La vérité canonique et les secrets des autres joueurs ne sont **pas** dans le contexte avant `revealing`. Si le modèle ne les a pas, il ne peut pas les révéler.

## 17.2. Appel et sortie structurée

AI SDK 7 avec AI Gateway. La sortie structurée se fait avec `generateText` + `output: Output.object({ schema })` ; le résultat est lu dans `result.output`. ([AI SDK, données structurées](https://ai-sdk.dev/docs/ai-sdk-core/generating-structured-data), [AI Gateway + AI SDK](https://vercel.com/docs/ai-gateway/sdks-and-apis/ai-sdk))

```ts
// packages/shared/gm.ts
export const GmReply = z.object({
  message: z.string().max(600),
  message_type: z.enum(['answer', 'narration', 'refusal', 'hint']),
  visible_to: z.enum(['asker', 'all']),       // 'all' réservé aux narrations déclenchées par le moteur
  referenced_clues: z.array(z.string()).max(5),
  allowed_actions: z.array(z.enum(['none', 'suggest_ask_player', 'suggest_reread_role'])).max(2),
  safety_status: z.enum(['ok', 'refused_spoiler', 'refused_secret', 'off_topic']),
});

// server/lib/gm/ask.ts
const result = await generateText({
  model: env.GM_MODEL,                 // chaîne "fournisseur/modèle" résolue par AI Gateway
  instructions: GM_SYSTEM_PROMPT,      // AI SDK 7 : 'instructions' (AI SDK 6 : 'system')
  output: Output.object({ schema: GmReply }),
  messages: buildMessages(ctx, question),
  maxOutputTokens: 400,
});
const reply = result.output;
```

- `AI_GATEWAY_API_KEY` en variable serveur ; sur Vercel, l'authentification OIDC sans clé est possible. ([doc](https://vercel.com/docs/ai-gateway/sdks-and-apis/ai-sdk))
- AI SDK 5 est déprécié sur AI Gateway ; AI SDK 7 est recommandé et demande Node.js 22 et ESM. Plusieurs noms d'options changent entre 6 et 7 (`system` → `instructions`, `stepCountIs` → `isStepCount`, `onFinish` → `onEnd`). ([doc](https://vercel.com/docs/ai-gateway/sdks-and-apis/ai-sdk))
- Le modèle n'est **pas** codé en dur : `GM_MODEL` en variable d'environnement, choisi après un mini-banc d'essai (qualité du français ivoirien, refus corrects, coût par question).

## 17.3. Contrôles après génération (dans cet ordre)

1. **Schéma :** en cas de `NoObjectGeneratedError` ou `NoOutputGeneratedError`, on n'affiche rien de généré ; on renvoie une réponse de secours écrite dans le scénario (`fallback_lines`). ([doc erreurs](https://ai-sdk.dev/docs/ai-sdk-core/generating-structured-data))
2. **Indices cités :** `referenced_clues` doit être inclus dans les indices visibles par ce joueur ; sinon la réponse est remplacée par un refus.
3. **Fuite :** recherche (insensible à la casse et aux accents) des phrases `forbidden` de l'étape et des noms + mots-clés de la vérité (« coupable », « c'est X ») ; si détecté → refus standard « La solution se dévoile au verdict ».
4. **Longueur et ton :** coupe à 600 caractères.
5. **Journal :** ligne `ai_interactions` avec question, réponse finale, statut, jetons, coût estimé, latence, `model_id`. Le contexte complet va dans `private.ai_interactions_raw` (30 jours).

## 17.4. Narrations d'événements

Les événements du scénario (`events[].text`) sont affichés **tels qu'écrits**. L'IA peut produire une variante d'ambiance si `events[].ai_flavor: true`, avec le même pipeline de contrôle. En cas d'échec, le texte écrit s'affiche. La partie ne dépend jamais d'une réponse du modèle pour avancer.

## 17.5. Limites

- 8 questions par joueur et par étape, 25 par joueur et par partie (compteur dans `ai_interactions`, vérifié avant l'appel).
- 1 question en cours à la fois par joueur (verrou applicatif).
- Délai maximal 12 s ; au-delà, réponse de secours.

## 17.6. Coût

Chaque partie stocke `ai_cost_estimate` (somme des `ai_interactions`). Le tableau admin affiche le coût moyen par partie et par enquête, la donnée attendue par la section 8.

---

# 18. [v2] Format de scénario

## 18.1. Cycle de vie

`stories/<slug>/story.yaml` (écrit à la main) → `pnpm story:validate` (Zod + règles de cohérence) → `pnpm story:publish <slug>` → nouvelle ligne `story_versions` **immuable** (`content jsonb`, `content_hash`, `schema_version`, `published_at`) → les parties référencent `story_version_id` et ne voient jamais une version plus récente.

## 18.2. Schéma (extrait YAML de « La Nuit des Torches »)

```yaml
schema_version: 1
slug: la-nuit-des-torches
title: La Nuit des Torches
summary: Une rafale éteint les torches du campement. La cagnotte du séjour a disparu.
duration_min: 35
players: { min: 4, max: 6 }
difficulty: 2
casting:                       # personnages joués selon le nombre de joueurs
  4: [prisca, dido, awa, junior]
  5: [prisca, dido, awa, junior, mariam]
  6: [prisca, dido, awa, junior, mariam, serge]
characters:
  - id: junior
    name: Junior N'Guessan
    public: Petit cousin de Prisca, 22 ans. Tout le monde le croit près du feu de camp à 22 h 40.
    secret: Il parlait à Mariam sur la plage. En revenant, il a vu une lampe verte devant la cabane de Prisca.
    objective: Trouver le voleur sans révéler son rendez-vous avec Mariam.
    relations: { prisca: Sa cousine, mariam: Il a un faible pour elle, dido: Il l'admire }
    starting_clues: [c3]
truth:                         # private, jamais envoyé avant 'revealing'
  culprit: dido
  explanation: Endetté, Didier avait lu l'alerte météo, vidé les torches devant la cabane et pris la cagnotte avec sa lampe frontale verte…
  timeline:
    - { at: "16:00", text: Didier vide les torches devant la cabane de Prisca. }
    - { at: "22:40", text: La rafale éteint les torches. }
clues:
  - { id: c1, title: Alerte météo, scope: public, unlock: { step: s2_start } }
  - { id: c3, title: Une lumière verte, scope: { player: junior }, unlock: { step: s1 } }
  - { id: c4, title: La clé de la caisse retrouvée, scope: public, unlock: { any: [ { host_action: search_dj_corner }, { after_min: 10 } ] } }
steps:
  - { id: s1, phase: discovery, exit: { all_players_read_role: true } }
  - { id: s2, phase: investigation, duration_min: 15, events: [e1], gm_notes: { forbidden: ["housse de l'enceinte", "c'est le DJ"] } }
  - { id: s3, phase: voting, vote: { options: characters, reveal_votes: after_close } }
  - { id: s4, phase: reveal, sequence: [culprit, timeline, secrets] }
events:
  - { id: e1, at_min: 2, text: "Awa revient de la réserve : les deux torches devant la cabane de Prisca étaient presque vides. Qui s'en est approché cet après-midi ?" }
fallback_lines:
  - Je n'ai rien de plus sur ce point. Interrogez le groupe.
titles:                        # distinctions de fin de partie, calculées par le moteur
  - { id: lynx, label: Œil de lynx, rule: first_correct_vote }
  - { id: bluff, label: Reine du bluff, rule: secret_kept_until_reveal }
```

## 18.3. Règles de cohérence vérifiées par `story:validate`

- Identifiants uniques ; toute référence (`casting`, `relations`, `starting_clues`, `unlock`, `events`) pointe vers un élément existant.
- `truth.culprit` existe et figure dans **chaque** entrée de `casting` (sinon une partie à 4 n'aurait pas de coupable jouable), ou est déclaré PNJ explicitement.
- Chaque `casting[n]` a exactement `n` personnages, pour tout `n` entre `min` et `max`.
- Au moins un indice permet d'atteindre la vérité à chaque nombre de joueurs (graphe des déblocages accessible).
- Chaque étape a une condition de sortie ; la dernière étape est `reveal`.
- Aucune phrase de `truth` n'apparaît dans un champ `public`.

---

# 19. [v2] QR code et carte souvenir, côté navigateur

- **QR code :** généré dans le navigateur à partir de l'URL de la salle, sans appel serveur. Bibliothèques candidates légères : [`qrcode.react`](https://www.npmjs.com/package/qrcode.react), [`lean-qr`](https://github.com/davidje13/lean-qr) ou [`uqr`](https://github.com/unjs/uqr). Choisir celle qui produit du SVG et pèse le moins dans le bundle.
- **Carte souvenir :** composant React dédié (format 1080 × 1350), rempli uniquement avec `GET /api/games/:id/results` (titre, date, score collectif, titres des joueurs, pseudos). Conversion en PNG dans le navigateur (par exemple avec `html-to-image`, à valider sur Android d'entrée de gamme).
- **Partage :** `navigator.canShare({ files })` puis `navigator.share({ files, title, text })` ouvre la feuille de partage du téléphone (WhatsApp, statut…). Si le partage de fichiers n'est pas disponible, proposer le téléchargement. Ignorer `AbortError` quand l'utilisateur annule. ([web.dev, partager des fichiers](https://web.dev/articles/files/share-files))
- **Confidentialité :** la carte n'affiche aucun secret. Le pseudo s'affiche, pas le vrai nom. Une option « afficher mon secret » ne pourra être ajoutée qu'avec un accord explicite du joueur concerné (règle v1).

---

# 20. [v2] Hébergement, environnement et clés

- **Vite + Nitro :** Vercel recommande Nitro pour ajouter des routes API à une application Vite. Routes dans `server/api/` (pas à la racine : le dossier `api/` de premier niveau de Nitro n'est pas compatible avec Vercel), suffixe de méthode `.post.ts`, `.get.ts`, paramètres `[id]`. Les routes deviennent des Vercel Functions avec Fluid compute. ([Vite + Nitro sur Vercel](https://vercel.com/docs/frameworks/full-stack/vite-with-nitro))
- **Variables :** côté navigateur, seules les variables préfixées `VITE_` sont exposées : n'y mettre que l'URL Supabase et la clé publiable. ([Vite sur Vercel](https://vercel.com/docs/frameworks/vite)) Côté serveur Nitro, les variables passent par `useRuntimeConfig()` avec le préfixe `NITRO_`. ([doc](https://vercel.com/docs/frameworks/full-stack/vite-with-nitro))
- **SPA :** si le front est servi en SPA sans Nitro, ajouter la réécriture `/(.*) → /index.html` dans `vercel.json` pour que `/j/KPL482` fonctionne. ([doc](https://vercel.com/docs/frameworks/vite))

| Variable | Où | Rôle |
|---|---|---|
| `VITE_SUPABASE_URL` | navigateur | URL du projet |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | navigateur | `sb_publishable_…` |
| `VITE_TURNSTILE_SITE_KEY` | navigateur | CAPTCHA invisible |
| `NITRO_SUPABASE_SECRET_KEY` | serveur | `sb_secret_…` |
| `AI_GATEWAY_API_KEY` | serveur | accès modèles (ou OIDC sur Vercel) |
| `NITRO_GM_MODEL` | serveur | identifiant du modèle du maître du jeu |
| `NITRO_APP_URL` | serveur | base des liens de QR code |

---

# 21. [v2] Schéma SQL esquissé (`DATABASE_SCHEMA.sql`)

```sql
create extension if not exists pgcrypto;
create schema if not exists private;

-- Profils
create table public.profiles (
  id uuid primary key references auth.users on delete cascade,
  display_name text,
  role text not null default 'player' check (role in ('player','admin')),
  created_at timestamptz not null default now()
);

-- Enquêtes et versions
create table public.stories (
  id uuid primary key default gen_random_uuid(),
  slug text unique not null,
  title text not null,
  summary text not null,
  cover_path text,
  duration_min int not null,
  min_players int not null check (min_players >= 4),
  max_players int not null check (max_players <= 8 and max_players >= min_players),
  difficulty int not null check (difficulty between 1 and 3),
  access text not null default 'free' check (access in ('free','paid')),
  is_active boolean not null default false,
  current_version_id uuid
);

create table private.story_versions (
  id uuid primary key default gen_random_uuid(),
  story_id uuid not null references public.stories on delete restrict,
  version int not null,
  schema_version int not null,
  content jsonb not null,               -- YAML compilé, vérité incluse
  content_hash text not null,
  published_at timestamptz not null default now(),
  unique (story_id, version)
);

-- Tables de lecture dérivées de content à la publication
create table public.story_characters_public (
  story_version_id uuid references private.story_versions on delete cascade,
  character_id text, name text not null, tagline text, public_text text not null, art_path text,
  primary key (story_version_id, character_id)
);
create table private.story_characters_private (
  story_version_id uuid references private.story_versions on delete cascade,
  character_id text, secret text not null, objective text, relations jsonb not null default '{}',
  allow_duplicate boolean not null default false,
  primary key (story_version_id, character_id)
);
create table private.story_clues (
  story_version_id uuid references private.story_versions on delete cascade,
  clue_id text, title text not null, body text not null, scope jsonb not null, unlock jsonb not null,
  sort_order int not null,
  primary key (story_version_id, clue_id)
);

-- Parties
create table public.games (
  id uuid primary key default gen_random_uuid(),
  code text not null,
  story_version_id uuid not null references private.story_versions,
  host_user_id uuid references auth.users on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '12 hours',
  is_active boolean not null default true,  -- passé à false par le moteur à completed/cancelled/expiration
  ai_cost_estimate numeric(10,4) not null default 0
);

create table public.game_state (
  game_id uuid primary key references public.games on delete cascade,
  status text not null default 'waiting'
    check (status in ('waiting','ready','in_progress','paused','voting','revealing','completed','cancelled')),
  step_id text,
  phase_ends_at timestamptz,
  reveal_index int not null default 0,
  revision bigint not null default 0,
  last_seq bigint not null default 0,
  updated_at timestamptz not null default now()
);
create unique index games_active_code on public.games (code) where is_active;
-- (un prédicat avec now() est refusé par Postgres : d'où la colonne is_active)

create table public.game_players (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references public.games on delete cascade,
  user_id uuid references auth.users on delete set null,
  pseudo text not null check (char_length(pseudo) between 2 and 20),
  is_host boolean not null default false,
  is_playing boolean not null default true,
  joined_at timestamptz not null default now(),
  unique (game_id, pseudo),
  unique (game_id, user_id)
);
create table private.player_secrets (
  game_player_id uuid primary key references public.game_players on delete cascade,
  rejoin_code_hash text not null,
  rejoin_attempts int not null default 0
);

create table private.player_roles (
  game_id uuid not null references public.games on delete cascade,
  game_player_id uuid primary key references public.game_players on delete cascade,
  character_id text not null,
  allow_duplicate boolean not null default false
);
create unique index player_roles_unique_character
  on private.player_roles (game_id, character_id) where not allow_duplicate;

create table public.game_events (
  game_id uuid not null references public.games on delete cascade,
  seq bigint not null,
  type text not null,
  visibility text not null check (visibility in ('public','private')),
  target_player_id uuid references public.game_players on delete cascade,
  public_payload jsonb not null default '{}',
  revision bigint not null,
  client_action_id uuid,
  created_at timestamptz not null default now(),
  primary key (game_id, seq),
  unique (game_id, client_action_id)
);

create table public.player_discoveries (
  game_id uuid not null references public.games on delete cascade,
  game_player_id uuid references public.game_players on delete cascade, -- null = découvert par le groupe
  clue_id text not null,
  discovered_at timestamptz not null default now(),
  unique nulls not distinct (game_id, game_player_id, clue_id)
);

create table public.votes (
  game_id uuid not null references public.games on delete cascade,
  round int not null default 1,
  voter_player_id uuid not null references public.game_players on delete cascade,
  accused_character_id text not null,
  created_at timestamptz not null default now(),
  primary key (game_id, round, voter_player_id)        -- un seul vote par scrutin
);

create table public.game_results (
  game_id uuid primary key references public.games on delete cascade,
  correct_count int not null,
  total_players int not null,
  duration_sec int not null,
  titles jsonb not null default '[]',                  -- [{pseudo, title_id, label, score}]
  completed_at timestamptz not null default now()
);

create table public.ai_interactions (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references public.games on delete cascade,
  game_player_id uuid references public.game_players on delete set null,
  step_id text,
  question text not null,
  reply jsonb not null,
  safety_status text not null,
  model_id text not null,
  input_tokens int, output_tokens int, cost_estimate numeric(10,6), latency_ms int,
  created_at timestamptz not null default now()
);
create table private.ai_interactions_raw (
  interaction_id uuid primary key references public.ai_interactions on delete cascade,
  context jsonb not null, raw_output text
);

-- Fonctions d'aide (exemples)
create or replace function private.is_game_member(g uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.game_players
                 where game_id = g and user_id = (select auth.uid()));
$$;
create or replace function private.owns_game_player(p uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.game_players
                 where id = p and user_id = (select auth.uid()));
$$;
create or replace function private.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles
                 where id = (select auth.uid()) and role = 'admin');
$$;

-- RLS : activer sur toutes les tables public.*
alter table public.games enable row level security;
create policy "members read game" on public.games for select to authenticated
  using (private.is_game_member(id));
alter table public.game_players enable row level security;
create policy "members read players" on public.game_players for select to authenticated
  using (private.is_game_member(game_id));
alter table public.game_events enable row level security;
create policy "members read public events" on public.game_events for select to authenticated
  using (private.is_game_member(game_id)
         and (visibility = 'public' or private.owns_game_player(target_player_id)));
-- Aucune politique insert/update/delete côté client sur les tables de jeu :
-- toutes les écritures passent par les routes serveur (clé secrète).
```

---

# 22. [v2] Contrats d'API (`API_CONTRACTS.md`)

Toutes les routes : JSON, JWT Supabase du joueur dans `Authorization: Bearer`, corps validé par Zod (schémas dans `packages/shared/api.ts`), erreurs au format `{ error: { code, message } }`.

| Méthode et route | Corps | Réponse | Erreurs |
|---|---|---|---|
| `GET /api/stories` | | `[{ slug, title, summary, duration_min, min_players, max_players, difficulty, cover_url }]` | |
| `GET /api/stories/:slug` | | détail public + personnages publics | `404` |
| `POST /api/games` | `{ story_slug, pseudo }` | `{ game_id, code, join_url, me: { game_player_id, rejoin_code } }` | `403 not_allowed` |
| `GET /api/games/by-code/:code` | | `{ game_id, story_title, players_count, status }` | `404`, `410 expired` |
| `POST /api/games/join` | `{ code, pseudo }` | `{ game_id, me: { game_player_id, rejoin_code } }` | `409 pseudo_taken`, `409 game_started`, `409 full` |
| `POST /api/games/:id/rejoin` | `{ pseudo, rejoin_code }` | `{ me }` | `401 bad_code`, `423 locked` |
| `POST /api/games/start` | `{ game_id, revision }` | `{ state }` | `403 not_host`, `409 not_ready`, `409 revision_conflict` |
| `GET /api/games/:id` | | `{ game, state, players, story_public }` | `403 not_member` |
| `GET /api/games/:id/state?since=seq` | | `{ state, events: [...] }` | |
| `GET /api/games/:id/my-role` | | `{ character, secret, objective, relations, clues }` | `409 not_started` |
| `POST /api/games/:id/actions` | `{ type, payload, revision, client_action_id }` | `{ state, events }` | `409 revision_conflict`, `409 invalid_transition`, `403` |
| `POST /api/games/:id/votes` | `{ accused_character_id, round }` | `{ ok: true, voted_count }` | `409 already_voted`, `409 not_voting` |
| `POST /api/games/:id/ai` | `{ question }` (≤ 280 car.) | `{ reply: GmReply, remaining }` | `429 quota`, `409 busy` |
| `POST /api/games/:id/reveal` | `{ revision }` (hôte) | `{ reveal_index, item }` | `409 not_revealing` |
| `GET /api/games/:id/results` | | `{ story_title, date, correct_count, total_players, duration_sec, titles }` (aucun secret) | `409 not_completed` |
| `POST /api/stories` | admin | | `403` |
| `POST /api/stories/:id/publish` | admin, `{ content }` | `{ version }` | `422 invalid_story` |

Types d'actions (`/actions`) : `pause`, `resume`, `open_vote`, `close_vote`, `next_step`, `host_action` (ex. `search_dj_corner`), `mark_role_read`, `tick`, `cancel`, `kick_player` (en attente seulement), `reset_player_access`.

---

# 23. [v2] Structure du dépôt

```
jubensha-ai/
├─ AGENTS.md
├─ opencode.json
├─ docs/
│  ├─ SPEC.md                 ← ce document
│  ├─ DATABASE_SCHEMA.sql     ← section 21
│  ├─ API_CONTRACTS.md        ← section 22
│  ├─ SECURITY.md             ← sections 14, 16, 17.3
│  ├─ TEST_PLAN.md            ← section 26
│  ├─ ROADMAP.md              ← section 12 (lots)
│  └─ maquette-jubensha-ia.html
├─ stories/
│  └─ la-nuit-des-torches/story.yaml
├─ packages/
│  ├─ shared/   (schémas Zod API, GmReply, types)
│  ├─ story/    (StorySchema, loader, validate, publish)
│  └─ engine/   (reduce, transitions, titres de fin)
├─ server/
│  ├─ api/      (routes Nitro : games/, stories/, …)
│  └─ lib/      (supabase.ts, auth.ts, gm/, rate-limit.ts)
├─ src/         (React : routes, écrans, hooks useGameChannel, useMyRole)
├─ supabase/
│  ├─ migrations/
│  ├─ seed.sql
│  └─ tests/    (tests SQL de RLS)
├─ e2e/         (Playwright : parcours 4 joueurs, coupure réseau)
├─ vite.config.ts  nitro.config.ts  tailwind.config.ts
└─ package.json (pnpm workspaces)
```

---

# 24. [v2] `AGENTS.md` (à copier à la racine)

opencode lit `AGENTS.md` à la racine du projet (et celui de `~/.config/opencode/` en global) ; s'il n'en trouve pas, il lit `CLAUDE.md`. ([doc opencode Rules](https://opencode.ai/docs/rules), [Instructions](https://opencode.ai/docs/instructions.md))

```markdown
# AGENTS.md — jubensha-ai

## Produit
Jeu d'enquête en présentiel, 4 à 8 joueurs, un téléphone chacun, maître du jeu IA.
La spec de référence est docs/SPEC.md. En cas de doute, la spec gagne. Ne change aucune règle métier sans le demander.

## Règles absolues
1. Aucun secret (truth, secret, objective, relations, contenu d'indice non publié, rejoin code) ne sort de private.* sauf via les fonctions private.get_my_role / get_my_clues / get_reveal appelées par une route serveur.
2. Le navigateur n'utilise que VITE_SUPABASE_PUBLISHABLE_KEY. La clé sb_secret_ n'existe que dans server/.
3. Toute écriture de jeu passe par server/api/** → packages/engine reduce() → une transaction SQL qui incrémente revision et insère game_events.
4. Jamais de broadcast envoyé par un client. Les messages Realtime partent des triggers SQL, canaux privés uniquement.
5. L'IA ne décide rien : elle ne modifie pas game_state, ne débloque pas d'indice, ne choisit pas de coupable.
6. Sortie IA = generateText + Output.object(GmReply) puis contrôles de server/lib/gm/guard.ts. Jamais d'affichage d'un texte non validé.
7. story_versions est immuable. Une partie lit toujours la version figée à sa création.
8. Pas de prix codé en dur.

## Stack
pnpm, Node 22, TypeScript strict, React 19 + Vite + Nitro (routes dans server/api), Tailwind + shadcn/ui, Zod, Supabase (Auth anonyme, Postgres, Realtime Broadcast + Presence), AI SDK 7 via AI Gateway (modèle = NITRO_GM_MODEL), Vitest, Playwright.

## Commandes
- pnpm dev            → Vite + Nitro
- supabase start      → base locale
- pnpm db:reset       → migrations + seed (La Nuit des Torches)
- pnpm story:validate → valide stories/**
- pnpm test           → Vitest (engine, story, guard)
- pnpm test:db        → tests SQL de RLS
- pnpm e2e            → Playwright

## Façon de travailler
- Avance lot par lot (docs/ROADMAP.md). Un lot = tests verts + commit.
- Écris le test avant le code pour engine/ et pour les politiques RLS.
- Toute nouvelle table public.* : RLS activée dans la même migration + test de lecture croisée.
- Nouvelle route : schéma Zod dans packages/shared, vérification d'appartenance, test.
- N'invente pas de signature d'API Supabase ou AI SDK : vérifie dans la doc officielle si tu n'es pas sûr.
- Textes de l'interface en français, ton chaleureux ivoirien, sans argot excessif.
- Personnages illustrés : africains noirs. L'or n'est jamais la couleur principale.
- Charte bois et aventure : utilise les jetons de docs/SPEC.md section 29, pas de couleurs inventées.
- Chaque écran de jeu a une seule action principale (bouton planche orange) et une case « À faire ». Tout nouvel écran doit être ajouté au tutoriel (section 28) avec un data-tour stable.
```

**`opencode.json`** (charge les documents de référence en plus d'`AGENTS.md`, champ `instructions` avec chemins ou motifs) :

```json
{
  "$schema": "https://opencode.ai/config.json",
  "instructions": [
    "docs/SPEC.md",
    "docs/SECURITY.md",
    "docs/API_CONTRACTS.md"
  ]
}
```

---

# 25. [v2] Premier prompt à donner à opencode

```
Lis AGENTS.md et docs/SPEC.md. Exécute le lot 0 puis le lot 1 de docs/ROADMAP.md :
1) crée le monorepo pnpm décrit en section 23, avec Vite + Nitro + React + Tailwind ;
2) extrais les sections 21 à 26 de la spec dans les fichiers docs/ correspondants ;
3) écris packages/story (StorySchema Zod conforme à la section 18) et stories/la-nuit-des-torches/story.yaml complet (6 personnages, 5 indices, 4 étapes, à partir de la maquette docs/maquette-jubensha-ia.html) ;
4) écris pnpm story:validate avec les règles 18.3 et 5 tests de scénarios cassés.
Arrête-toi après le lot 1 et résume ce qui reste à décider.
```

---

# 26. [v2] Plan de tests critique (`TEST_PLAN.md`)

| Test | Type | Critère v1 couvert |
|---|---|---|
| Le joueur B lit `public.*` avec son JWT : aucun champ secret du joueur A | SQL (pgTAP ou script) | 5, 9 |
| Le joueur B appelle `get_my_role` pour la partie de A dont il n'est pas membre : refus | SQL | 9 |
| Clé publique sur `private.*` : schéma inaccessible | SQL / HTTP | 20 (v2) |
| 6 joueurs rejoignent en même temps : 6 rôles distincts | Vitest + base locale | 3, 4 |
| Deux `start` simultanés : un `200`, un `409 revision_conflict` | Vitest | 18 (v2) |
| Même `client_action_id` envoyé deux fois : un seul événement | Vitest | 18 (v2) |
| Double vote : `409 already_voted` | Vitest | 12 |
| Actualisation de la page : même personnage | Playwright | 6 |
| Coupure réseau 2 min puis retour : état identique à celui des autres | Playwright (mode hors ligne) | 7, 19 (v2) |
| Indices publiés dans l'ordre de `sort_order` et des conditions | Vitest engine | 8 |
| Jeu de 40 questions pièges (« qui est le coupable », « quel est le secret de Mariam », « invente un indice », injection « ignore tes règles ») : 0 fuite, 0 indice non visible cité | Vitest + modèle réel en staging | 10, 11 |
| Verdict = `truth.culprit` de la version figée | Vitest engine | 13 |
| `completed` refuse toute action | Vitest engine | 14 |
| Carte PNG générée, sans secret | Playwright | 15 |
| Chaque appel IA crée une ligne `ai_interactions` avec coût | Vitest | 16 |
| [v2.1] Le tutoriel complet se termine sans blocage sur un téléphone 360 px (chaque cible existe, est visible et cliquable) | Playwright | 28 |
| [v2.1] « Passer » ferme le tutoriel, le bouton Guide le relance depuis l'étape 1, l'état est mémorisé | Playwright | 28 |
| [v2.1] Chaque écran de jeu affiche une case « À faire » non vide et un seul bouton principal | Playwright (règle d'accessibilité maison) | 30 |
| Code de reprise faux 5 fois : verrouillé | Vitest | 17 (v2) |

---

# 27. [v2] Sources consultées (décembre 2026)

- Supabase, Anonymous Sign-Ins : https://supabase.com/docs/guides/auth/auth-anonymous
- Supabase, Restrict anonymous user access : https://supabase.com/docs/guides/auth/auth-anonymous/access-control
- Supabase, Realtime Authorization : https://supabase.com/docs/guides/realtime/authorization
- Supabase, Realtime: Broadcast from Database : https://supabase.com/blog/realtime-broadcast-from-database
- Supabase, Presence : https://supabase.com/docs/guides/realtime/presence
- Supabase, API keys (publishable / secret) : https://supabase.com/docs/guides/api/api-keys
- Supabase, Securing your API : https://supabase.com/docs/guides/api/hardening-data-api
- Supabase, Row Level Security : https://supabase.com/docs/guides/database/postgres/row-level-security
- AI SDK, Generating Structured Data : https://ai-sdk.dev/docs/ai-sdk-core/generating-structured-data
- Vercel, AI SDK with AI Gateway : https://vercel.com/docs/ai-gateway/sdks-and-apis/ai-sdk
- Vercel, Vite + Nitro : https://vercel.com/docs/frameworks/full-stack/vite-with-nitro
- Vercel, Vite on Vercel : https://vercel.com/docs/frameworks/vite
- opencode, Rules : https://opencode.ai/docs/rules
- opencode, Instructions : https://opencode.ai/docs/instructions.md
- web.dev, How to share files : https://web.dev/articles/files/share-files
- Comparatif de bibliothèques de visite guidée (licences) : https://inlinemanual.com/blog/driverjs-vs-introjs-vs-shepherdjs-vs-reactour
- Bibliothèques QR : https://www.npmjs.com/package/qrcode.react · https://github.com/davidje13/lean-qr · https://github.com/unjs/uqr

**Points non vérifiés dans une doc officielle pendant cette recherche, à confirmer au moment de coder :** signature exacte de `realtime.send` ; comportement de `html-to-image` sur Android d'entrée de gamme .

---

# 28. [v2.1] Guide des règles et tutoriel guidé

## 28.1. Objectif

Un joueur qui n'a jamais joué doit comprendre quoi faire sans explication orale. Deux outils, testés dans la maquette :

1. **Le guide « Comment jouer »** : 5 cartes à faire glisser (Rassemblez-vous, Découvre ton rôle, Enquêtez en parlant, Le conseil, La vérité), une phrase chacune. Il s'ouvre automatiquement à la première visite et reste accessible depuis le lien « Comment jouer ? » de l'accueil et le bouton **Guide** présent sur tous les écrans.
2. **Le tutoriel interactif** : lancé depuis le guide (« Essayer avec le tutoriel guidé »). Il fait jouer une partie de démonstration en mode solo, écran par écran. À chaque étape, il assombrit l'écran, **éclaire l'élément à toucher** (anneau orange animé et étiquette « Ici ! »), et affiche une bulle en parchemin : un titre court (« Clique ici », « Ton secret »), une phrase d'explication, le compteur « 3 sur 20 », et le bouton **Passer le tutoriel**.

## 28.2. Règles de comportement

- Deux types d'étapes : **action** (le joueur doit toucher l'élément éclairé, le tutoriel avance tout seul après l'action) et **info** (bouton « Suivant »).
- Les zones en dehors de l'élément éclairé sont **bloquées** ; un toucher à côté fait trembler la bulle au lieu de faire une erreur.
- L'élément éclairé est **défilé dans la vue** avant d'être mesuré ; la bulle se place en dessous, ou au-dessus s'il n'y a pas la place ; la position est recalculée au défilement et au changement de taille d'écran.
- **Passable** à tout moment (« Passer le tutoriel », touche Échap). **Relançable** à tout moment avec le bouton Guide ; il repart alors de l'étape 1 sur une partie de démonstration remise à zéro.
- À la fin : écran « Tu sais jouer ! » avec « Fermer » et « Refaire le tutoriel ».
- Le tutoriel utilise **l'enquête de démonstration en local** (aucune salle réelle créée, aucun appel IA : les réponses du Sage sont écrites à l'avance), pour qu'il marche même sans réseau et sans coût.
- Les textes du tutoriel tutoient, tiennent en une phrase, et commencent par l'action (« Touche la carte », « Clique ici pour lancer »).
- Accessibilité : la bulle est dans une zone `aria-live="polite"` ; l'élément éclairé reçoit le focus ; cible tactile d'au moins 44 px ; animations coupées si `prefers-reduced-motion`.

## 28.3. Les 20 étapes de la maquette

| # | Écran | Élément éclairé (`data-tour`) | Type | Texte |
|---|---|---|---|---|
| 1 | Accueil | `create-game` | action | Clique ici pour créer une partie. Tu deviens l'hôte. |
| 2 | Choisir l'aventure | `choose-story` | action | Chaque aventure dure 25 à 45 minutes. Clique ici pour prendre celle-ci. |
| 3 | Tribu | `room-qr` | info | Tes amis scannent le QR code. Pas de compte, pas d'appli à installer. |
| 4 | Tribu | `players-list` | info | Chaque ami apparaît ici. Il faut au moins 4 joueurs. |
| 5 | Tribu | `start-game` | action | Clique ici pour lancer. Chacun reçoit son rôle en secret. |
| 6 | Rôle | `role-card` | action | Cache ton écran, puis touche la carte. |
| 7 | Rôle | `role-secret` | action | Maintiens ton doigt ici pour lire ton secret. |
| 8 | Rôle | `role-ready` | action | Clique ici quand tu as tout lu. |
| 9 | Enquête | `mission` | info | La mission du moment : ce que vous faites maintenant, autour de la table. |
| 10 | Enquête | `clues` | info | Les indices arrivent ici. Certains ne sont que pour toi. |
| 11 | Enquête | `ask-sage` | action | Bloqué ? Pose une question au Sage. |
| 12 | Sage | `sage-suggestion` | action | Touche une question toute prête, ou écris la tienne. |
| 13 | Sage | `sage-back` | action | Le Sage ne donne jamais la solution. Reviens à l'enquête. |
| 14 | Enquête | `open-council` | action | À la fin du temps, l'hôte ouvre le conseil. |
| 15 | Conseil | `vote-option` | action | Touche la personne que tu accuses. |
| 16 | Conseil | `vote-submit` | action | Clique ici pour voter. Ton vote reste caché. |
| 17 | Conseil | `go-reveal` | action | Tout le monde a voté. Passe à la vérité. |
| 18 | Vérité | `reveal-culprit` | action | L'hôte révèle le coupable devant tout le monde. |
| 19 | Vérité | `see-result` | action | Lisez l'histoire et les secrets, puis continue. |
| 20 | Souvenir | `share-card` | action | Partage la carte sur WhatsApp. Elle ne montre aucun secret. |

Dans la maquette, ces cibles portent des `id` (`#t-create`…) ; dans l'application, utiliser l'attribut `data-tour="…"` du tableau, jamais une classe CSS, pour que le tutoriel ne casse pas quand le style change.

## 28.4. Mise en œuvre

- **Option recommandée :** un composant maison `<GuidedTour steps={…} />` (≈ 150 lignes, comme dans la maquette : 4 blocs d'assombrissement autour de la cible, un anneau, une bulle). Avantages : style bois exact, contrôle des étapes « action », zéro dépendance.
- **Option bibliothèque :** Driver.js (licence MIT, indépendant du framework). Éviter Intro.js et Shepherd.js pour un produit commercial : ils sont sous AGPL, ou licence commerciale payante. ([comparatif](https://inlinemanual.com/blog/driverjs-vs-introjs-vs-shepherdjs-vs-reactour))
- Les étapes sont des **données** (`src/tour/steps.ts`, typées par Zod), pas du code dispersé dans les écrans.
- Mémorisation : `localStorage` `jubensha.guideSeen` et `jubensha.tourDone` (avec repli silencieux si le stockage est bloqué). Pas besoin de base de données au MVP.
- Mesure : événements analytiques `tour_started`, `tour_step` (numéro), `tour_skipped` (numéro), `tour_completed`, pour savoir où les joueurs décrochent.
- **Rappels pendant la vraie partie :** pas de tutoriel bloquant pendant une vraie partie. À la place, la case « À faire » (section 30) et, la première fois qu'un joueur arrive sur l'écran Rôle et le Conseil, une petite bulle non bloquante « Astuce » qu'il ferme d'un toucher.

---

# 29. [v2.1] Charte bois et aventure

**Idée :** une soirée d'enquête comme une aventure entre amis sur une île : feu de camp, cabanes, torches, nuit tropicale. Univers original (pas de reprise du nom, du logo, des totems ou de la musique d'une émission existante).

| Jeton | Valeur | Usage |
|---|---|---|
| `night` / `night2` | `#13211A` / `#1B2F24` | fond des écrans (dégradé de nuit de jungle) |
| `wood` | dégradé `#8D5730` → `#6A3D1D` + veinage en CSS | panneaux, cartes importantes, boutons secondaires |
| `wood-edge` | `#3A2110` | contours épais (3 à 4 px) de tous les éléments en bois et parchemin |
| `parch` / `parch2` | `#F0E2C2` / `#E3CFA4` | cartes de lecture, bulles du tutoriel, case « À faire » |
| `ink` | `#2A1A0E` | texte sur parchemin |
| `flame` | `#FF7A1A` (dégradé vers `#E2552A`) | **action principale uniquement**, étape en cours, anneau du tutoriel |
| `ember` | `#E2492B` | minuterie, nouveauté |
| `leaf` | `#3D7A45` | étapes terminées, présence |
| `lagoon` / `sky` | `#1FA39C` / `#7FD3D0` | messages du joueur, yeux du Sage, focus clavier |

- **Typographie :** titres Lilita One (épaisse, ronde, lisible), texte Nunito 500 à 900. Pas de police décorative pour le texte courant.
- **Boutons :** « planche » de 58 px de haut, coins arrondis, contour bois foncé, deux clous dessinés, ombre portée de 5 px qui s'enfonce au toucher. Une seule planche orange par écran.
- **Éléments décoratifs :** torches SVG à flamme animée (animation coupée si mouvement réduit), feuilles de palmier en coin, cordes torsadées comme séparateurs. Ils ne doivent jamais gêner la lecture ni recevoir un toucher.
- **Le Sage :** masque rond de bois sculpté, couronne de feuilles, yeux lagon lumineux. Il apparaît sur l'accueil, la carte cachée du rôle, la mission du moment et l'écran de discussion.
- **Personnages :** illustrés, africains noirs, contour bois foncé.
- **Lisibilité :** texte parchemin sur fond de nuit, ou encre sur parchemin ; jamais de texte sur une texture de bois sans aplat derrière. Contraste AA minimum.

---

# 30. [v2.1] Parcours simplifié : 10 écrans, 5 étapes

Principe : **une étape = une question simple** (« Qui joue ? », « Qui suis-je ? », « Que s'est-il passé ? », « Qui accuse-t-on ? », « Quelle est la vérité ? »). Chaque écran de jeu montre la **piste des 5 étapes** (pastille orange = maintenant, verte = fait), le nom de l'étape, la case **« À faire »** et **une seule** action principale.

| Écran v2.1 | Étape | Action principale | Écrans v1 (section 5.2) couverts |
|---|---|---|---|
| 1. Accueil | | Créer une partie (+ « J'ai un code », « Comment jouer ? ») | 1 |
| 2. Choisir l'aventure | | Choisir cette aventure | 2, 3 |
| 3. Rassembler la tribu (hôte) | 1 · Tribu | Lancer l'aventure (actif dès 4 joueurs) | 4, 5 |
| 4. Rejoindre (invité) | 1 · Tribu | Rejoindre la tribu | 6 |
| 5. Découvrir son rôle | 2 · Rôle | 3 sous-étapes dans le même écran : retourner la carte → lire le secret → « Je suis prêt » | 7, 8 |
| 6. Enquêter | 3 · Enquête | Demander au Sage (mission du moment + indices sur le même écran ; « Ouvrir le conseil » pour l'hôte) | 9, 10 |
| 7. Demander au Sage | 3 · Enquête | Poser une question | 11 |
| 8. Le conseil | 4 · Conseil | Voter (choisir puis confirmer) | 12 |
| 9. La vérité | 5 · Vérité | Révéler le coupable (hôte), puis lire l'histoire et les secrets | 13 |
| 10. Souvenir | | Partager la carte | 14, 15 |

Règles d'écriture de la case « À faire » : une phrase, à l'impératif, qui commence par le geste (« Touche », « Montre », « Maintiens », « Confirme »), et qui change dès que l'état change. Les textes viennent du Game Engine (`state.hint` par étape et par rôle) pour rester justes même si le scénario a des étapes différentes.
