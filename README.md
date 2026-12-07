# Billetterie QR — SaaS multi-organisations (100 % navigateur)

Plateforme de billetterie à QR code : organisations (tenants), rôles, plans d'abonnement avec limites,
création d'événements et de billets, PDF avec modèles, contrôle à l'entrée par scanner, assistant IA, console super-admin.

**Il n'y a plus ni Firebase, ni serveur, ni base distante.** Tout fonctionne avec du JavaScript et le
`localStorage` du navigateur, avec des mock data JSON (`data/seed.json`) chargées au premier chargement.

## Lancer

```bash
npm start            # http://localhost:3000   (ou : python3 -m http.server 3000)
npm test             # 26 tests (logique métier, données JSON + « serveur » local)
```

Il faut passer par un serveur (pas d'ouverture directe du fichier : les pages utilisent des modules ES).
`localhost` suffit, même pour la caméra du scanner ; sur un téléphone, il faut du HTTPS.
Internet reste nécessaire pour les polices Google et les bibliothèques QR / PDF (chargées depuis un CDN).

## CI/CD

Le workflow `.github/workflows/ci.yml` s'exécute à chaque push et pull request :

1. **Tests** : `npm test` (26 tests).
2. **Build** : `npm run build` copie uniquement les fichiers du site dans `_site/`.
3. **Déploiement** : sur `main`, `_site/` est publié sur GitHub Pages.

Pour l'activer la première fois : *Settings → Pages → Build and deployment → Source =
GitHub Actions*. Le site est ensuite servi à la racine (`/`, `/inscription/`, `/admin/`, `/scanner/`, `/super/`),
sans préfixe `/public/`.

## Pages

| Page | Rôle |
|---|---|
| `/` | présentation, tarifs, réinitialisation de la démo |
| `/inscription/` | création d'une organisation (essai gratuit de 14 jours, plan souhaité) |
| `/admin/` | propriétaire et organisateurs : événements, billets, modèles, PDF, équipe, abonnement, IA |
| `/scanner/` | contrôle à l'entrée (tous les rôles) |
| `/super/` | super-admin plateforme : organisations, activation des plans, suspension, limites |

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
un billet validé dans le scanner apparaît tout de suite dans le tableau de bord.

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
index.html, inscription/, admin/, scanner/, super/     les pages (HTML + JS)
manifest.json, icons/                                  PWA
data/
  plans.json    plans et limites (copie de référence, testée contre plans.js)
  seed.json     mock data : organisations, équipes, événements, billets, modèles
js/
  backend.js    point d'entrée unique importé par les pages (+ `ready`, comptes de démo)
  localdb.js    base de documents dans localStorage : collections, requêtes, écoute en direct,
                lots, transactions, synchro entre onglets, règles de sécurité, authentification locale
  api.js        l'ancien « serveur » : createEvent, createTickets, addMember, requestPlan, superUpdateOrg…
                (limites des plans, capacités, quotas), + assistant IA simulé
  logic.js      logique pure : plans, limites, accès, rôles, statistiques
  plans.js      plans et prix (module JS utilisé par la logique)
  seed.js       chargement de `data/seed.json` et écriture dans localStorage
  auth-visual.js  illustration SVG commune des écrans d'authentification
css/auth.css        styles communs des écrans d'authentification (visuel + formulaire)
scripts/serve.js  serveur statique sans dépendance
scripts/build.js  prépare `_site/` pour le déploiement
test/             tests Node (npm test)
.github/workflows/ci.yml  CI/CD : tests + déploiement GitHub Pages
```

Les pages sont servies depuis la racine du dépôt : `/`, `/inscription/`, `/admin/`,
`/scanner/`, `/super/`.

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
  entre appareils) et les mots de passe ne sont pas chiffrés. À ne pas utiliser en production.
- Le `localStorage` est limité (≈ 5 Mo) : les images de modèles sont compressées (≈ 400 Ko max), et un message clair
  s'affiche si l'espace est plein. « Réinitialiser la démo » (accueil ou boîte des comptes de démo) remet tout à zéro.
- L'assistant IA est **simulé** : il extrait nom, date, lieu, capacité et catégories de la phrase, et rédige l'analyse
  à partir des chiffres de l'événement. Aucun appel à un fournisseur d'IA.
- Un compte (e-mail) appartient à une seule organisation.
- Pas de paiement en ligne : l'activation d'un plan est manuelle (console super-admin).
