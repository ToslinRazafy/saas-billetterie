# Billetterie QR — SaaS multi-organisations (100 % navigateur)

Plateforme de billetterie à QR code : organisations (tenants), rôles, plans d'abonnement avec limites,
création d'événements et de billets, PDF avec modèles, contrôle à l'entrée par scanner, assistant IA, console super-admin.

**Il n'y a plus ni Firebase, ni serveur, ni base distante.** Tout fonctionne avec du JavaScript et le
`localStorage` du navigateur, avec des mock data JSON (`data/seed.json`) chargées au premier chargement.

## Lancer

```bash
npm run dev          # http://localhost:3000  (serveur statique sans dépendance)
npm run lint         # vérification syntaxique des modules JS
npm test             # tests Node (logique métier, données JSON + « serveur » local)
npm run build        # vérification + tests
```

Il faut passer par un serveur (pas d'ouverture directe du fichier : les pages utilisent des modules ES).
`localhost` suffit, même pour la caméra du scanner ; sur un téléphone, il faut du HTTPS.
Internet reste nécessaire au **premier** chargement pour les polices Google et les bibliothèques QR / PDF.
Les pages principales sont ensuite mises en cache par le service worker.

## Hors-ligne, installation et sauvegarde

- **PWA / hors-ligne** : `sw.js` met en cache l'app shell (pages, styles, modules, données JSON). Après une
  première visite en ligne, le scanner et l'administration restent utilisables sans réseau ; une page de secours
  s'affiche pour les navigations non mises en cache. En cas de nouvelle version, une notification propose de
  recharger (`js/pwa.js`).
- **Installation** : le manifeste (`manifest.json`) et les boutons « Installer l'app » permettent d'ouvrir
  l'application en plein écran sur Android / ordinateur ; sur iPhone, utiliser *Partager → Sur l'écran d'accueil*.
- **Sauvegarde** : depuis `/admin/` → *Mon profil*, le propriétaire peut télécharger un export JSON complet de la
  base locale (`js/backup.js`), puis le restaurer sur le même navigateur ou un autre appareil. La restauration
  remplace les données existantes et déconnecte les sessions.
- **Recherche rapide** : dans `/admin/`, la touche `/` place le curseur dans le filtre des billets (hors champs
  de saisie). Les filtres se combinent avec la pagination et l'export CSV.

## Référencement et pages d'erreur

- `robots.txt` autorise l'indexation des pages publiques et exclut les espaces privés (`/admin/`, `/scanner/`,
  `/super/`, `/profil/`, `/billet/`).
- `sitemap.xml` liste l'accueil, l'inscription, la FAQ et les pages légales.
- `404.html` sert de page de secours GitHub Pages avec des liens directs vers l'accueil, la FAQ et les espaces.
- Les métadonnées `canonical`, Open Graph, Twitter Card et les données structurées `WebSite` /
  `SoftwareApplication` / `FAQPage` améliorent les partages et les résultats de recherche.

## Pages (routes à la racine `/`)

| Page | Rôle |
|---|---|
| `/` | présentation, estimateur de plan interactif, tarifs, réinitialisation de la démo |
| `/inscription/` | création d'une organisation (essai gratuit de 14 jours, plan souhaité) |
| `/admin/` | propriétaire et organisateurs : événements (duplication & `.ics`), billets, e-billets, graphique d'entrées par heure, modèles, PDF, équipe, abonnement, IA |
| `/scanner/` | contrôle à l'entrée (caméra, saisie manuelle, test démo en 1 clic, coupe-son, export CSV de session) |
| `/billet/` | portail participant : affichage du e-billet QR en direct, statut temps réel, ajout au calendrier `.ics` et impression |
| `/profil/` | espace personnel : informations du compte, changement de mot de passe et suivi de l'abonnement restant |
| `/super/` | super-admin plateforme : organisations, activation des plans, suspension, limites |
| `/faq/` | questions fréquentes avec recherche instantanée |
| `/confidentialite/` | politique de confidentialité (données locales, cookies, droits) |
| `/mentions-legales/` | mentions légales (éditeur, hébergement, responsabilité) |
| `/404.html` | page introuvable avec raccourcis vers l'accueil, la FAQ et les espaces |

## Comptes de démonstration

Sur chaque page de connexion, la boîte « Comptes de démonstration » se connecte en un clic.

| E-mail | Mot de passe | Compte |
|---|---|---|
| `demo@billetterie.mg` | `demo123` | Propriétaire, plan Business (Mada Events : 3 événements, 215 billets, 2 modèles PDF) |
| `orga@billetterie.mg` | `demo123` | Organisateur de Mada Events |
| `agent@billetterie.mg` | `demo123` | Agent de contrôle (scanner uniquement) |
| `festival@billetterie.mg` | `demo123` | Plan Starter, demande du plan Pro en attente |
| `jazz@billetterie.mg` | `demo123` | Essai, 3 jours restants |
| `soa@billetterie.mg` | `demo123` | Essai expiré : lecture seule |
| `tulear@billetterie.mg` | `demo123` | Organisation suspendue |
| `super@billetterie.mg` | `super123` | Super-admin (`/super/`) |

Chaque application (admin, scanner, super) a sa **propre session** : vous pouvez être connecté en même temps
comme propriétaire dans un onglet et comme agent dans un autre. Les onglets restent synchronisés en direct :
un billet validé dans le scanner apparaît tout de suite dans le tableau de bord et sur `/billet/`.

## Organisations, rôles, abonnements

Chaque organisation est isolée : toutes ses données sont sous `Organisations/{orgId}/…`.

| Rôle | Peut |
|---|---|
| Propriétaire | tout, y compris l'abonnement et les organisateurs |
| Organisateur | événements, billets, modèles, PDF, IA, ajout d'agents |
| Agent de contrôle | scanner uniquement |
| Super-admin | console `/super/` (hors organisations) |

- Inscription = essai gratuit de 14 jours. Choisir un plan payant crée une *demande* ; le règlement se fait hors
  application et le super-admin **active** le plan pour N mois (le temps restant n'est pas perdu).
- Plans et limites : `js/plans.js` (**les prix sont des valeurs provisoires à ajuster**). Limites par organisation :
  événements, billets (par mois ; pour l'essai : sur toute la durée), agents, requêtes IA / mois. `null` = illimité.
  Dérogations par organisation depuis `/super/`.
- Essai ou abonnement terminé, ou organisation suspendue : **lecture seule** (créations, modifications et validations refusées).
- Un billet n'est valable que pour **son** événement, **une seule fois** (transaction + règle de sécurité : un billet
  d'un autre événement, déjà utilisé ou annulé est refusé).

## Architecture

```
index.html, 404.html, manifest.json, sw.js, robots.txt, sitemap.xml
admin/, inscription/, scanner/, super/, billet/, profil/   les pages (HTML + JS)
faq/, confidentialite/, mentions-legales/                  pages de contenu
css/
  auth.css      mise en page des écrans de connexion
  footer.css    pied de page commun
  content.css   pages FAQ et légales
data/
  plans.json    plans et limites (copie de référence, testée contre plans.js)
  seed.json     mock data : organisations, équipes, événements, billets, modèles
js/
  backend.js    point d'entrée unique importé par les pages (+ `ready`, comptes de démo)
  localdb.js    base de documents dans localStorage : collections, requêtes, écoute en direct,
                lots, transactions, synchro entre onglets, règles de sécurité, authentification locale
  api.js        l'ancien « serveur » : createEvent, duplicateEvent, createTickets, addMember,
                requestPlan, superUpdateOrg… (limites des plans, capacités, quotas), + assistant IA simulé
  logic.js      logique pure : plans, limites, accès, rôles, statistiques, export .ics
  plans.js      plans et prix (module JS utilisé par la logique)
  seed.js       chargement de `data/seed.json` et écriture dans localStorage
  pwa.js        enregistrement du service worker, état hors-ligne, mises à jour
  backup.js     export / import JSON de la base locale et estimation d'espace
.github/workflows/ci.yml   CI/CD GitHub Actions (lint, tests, vérification des routes, déploiement Pages)
scripts/serve.js           serveur statique sans dépendance (protège scripts/, test/, etc.)
test/                      tests Node (npm test)
```

### Données de démonstration JSON

Les mock data ne sont pas codées en dur dans le JavaScript : elles vivent dans
`data/seed.json`. Au premier chargement, `seed.js` lit ce JSON, puis écrit les documents dans
`localStorage` (clé `tb_db_v1`). Les dates sont relatives (`creeIlYA`, `dansJours`, `accesJoursRestants`…)
pour que la démonstration reste toujours à jour. « Réinitialiser la démo » recharge le même JSON.

`backend.js` expose une promesse `ready` : les pages l'attendent avant d'afficher les comptes de
démonstration ou de s'abonner aux données. Les imports de modules sont relatifs (`../js/backend.js`)
et le JSON est chargé via `new URL("../data/seed.json", import.meta.url)`, donc l'application fonctionne
aussi si elle est servie sous un sous-dossier.

Les pages appellent `callable("createTickets")({...})` comme elles appelaient une fonction distante :
pour brancher plus tard un vrai serveur, il suffit de réimplémenter `backend.js` (même interface).

## Limites à connaître

- **C'est une démonstration locale.** Les données restent dans le navigateur qui les a créées (rien n'est partagé
  entre appareils) et les mots de passe ne sont que hachés côté client, sans serveur d'authentification. À ne pas
  utiliser en production.
- Le `localStorage` est limité (≈ 5 Mo) : les images de modèles sont compressées (≈ 400 Ko max), et un message clair
  s'affiche si l'espace est plein. « Réinitialiser la démo » (accueil ou boîte des comptes de démo) remet tout à zéro.
  Exportez régulièrement une sauvegarde depuis *Mon profil* avant de vider le cache du navigateur.
- L'assistant IA est **simulé** : il extrait nom, date, lieu, capacité et catégories de la phrase, et rédige l'analyse
  à partir des chiffres de l'événement. Aucun appel à un fournisseur d'IA.
- Un compte (e-mail) appartient à une seule organisation.
- Pas de paiement en ligne : l'activation d'un plan est manuelle (console super-admin).
