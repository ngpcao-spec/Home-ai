# Recette et publication de Studio Jade Glass

## Versions

- Production prise comme référence `1d25fd193925fe70dd3ef9ce71b9bb1bdb1c106c`. Version des ressources `88e2cc24570d4695`. [Publication GitHub Pages](https://github.com/ngpcao-spec/Home-ai/actions/runs/51474351917)
- Source de Studio Jade Glass sur [la branche dédiée](https://github.com/ngpcao-spec/Home-ai/tree/design/lamthem-studio-jade-glass).
- La [préproduction](https://ngpcao-spec.github.io/lamthem-studio-jade-preview/studio-jade-glass/lamthem/) porte la révision exacte dans son [fichier de version](https://ngpcao-spec.github.io/lamthem-studio-jade-preview/studio-jade-glass/release.json). Les comptes « Người làm » et « Người thuê » manipulent des exemples locaux au navigateur. Le site de test expose l'application utilisateur avec un identifiant de manifeste, un périmètre de service worker et des espaces de session propres.

## Écrans et portée

L'accueil reprend le calendrier 3D, les indicateurs, les deux actions et le carrousel existants. « Tìm việc » ouvre l'inscription ou le récapitulatif professionnel. « Tìm người » ouvre le parcours de recrutement. La liste des demandes déjà publiées et les quatre onglets, dont Tin nhắn et son compteur rouge, restent accessibles. Les jobs, invitations, détails de mission, disponibilités, conversations, profil et paramètres partagent les surfaces et contrôles Studio Jade Glass. Le [document de design](DESIGN.md) décrit les composants ainsi que la provenance du visuel.

## Revue Impeccable

La revue de finition a porté sur la composition, les espacements, la typographie, la hiérarchie, l'effet de verre, les composants et les écrans secondaires. Le verdict de la seconde passe est `ship` pour les cinq corrections revues.

| Correction | Vérification |
| --- | --- |
| Reflets et teinte jade des raccourcis, des actions et de la capsule | Cohérence et lisibilité confirmées en revue |
| Horaires et rémunération des missions visibles dès l'arrivée | Vérifiés à 1194 × 834 et 1440 × 900 |
| Anneaux et bloc translucide visibles ensemble | Capture de l'accueil iPad paysage |
| Brouillon de message sur deux lignes, bouton d'envoi accessible | Vérifié à 320 et 390 px |
| « Nha Trang » lisible dans l'en-tête compact | Libellé complet et cibles de 44 px vérifiés à 320 px |

Le détecteur Impeccable n'a signalé aucun point dans son passage initial. Le bandeau et l'action principale tiennent dans le premier écran à 390 × 844 et à 1440 × 900. Les captures de revue sont prises sur le DOM réel avec les données fictives indiquées.

## Recette et limites

| Vérification | Résultat |
| --- | --- |
| Compilation et tests | Lint, 751 tests sous Node 24 et build de publication sous Node 20 réussis |
| iPhone, Android 320 px, iPad portrait et paysage, ordinateur | 5 parcours navigateur réussis sur WebKit et Chromium |
| Accueil, recrutement, parcours travailleur, missions et invitations | Navigation exercée depuis les commandes existantes |
| Disponibilités | Choix d'un jour et d'un créneau, horaire personnalisé enregistré et relu sur iPhone émulé |
| Messagerie et compteur | Lecture, photo de démonstration décodée, envoi simulé, compteur actualisé et bouton d'envoi désactivé pendant l'attente |
| Accessibilité | Focus clavier, cibles principales de 44 px, préférence de mouvement réduit et absence de débordement du document dans les tailles testées. Contrastes de référence mesurés entre 5:1 et 16,2:1 pour les couples de texte retenus |
| Chargement, écran vide et erreur | Erreur HTTP 503 simulée sur les prochaines missions, bouton « Thử lại » puis récupération |
| Protection HOME AI | Les 120 fichiers du build de publication comparés aux fichiers servis sont identiques octet pour octet |
| Installation et conditions réelles | Essais sur appareils physiques, luminosité extérieure, clavier système, connexion Google et Web Push réels restent à vérifier |

La branche contient uniquement le front de Làm Thêm, l'adaptation de son test d'accueil et les fichiers de référence et d'empaquetage de la préproduction. Les captures illustrent l'interface avec des données fictives. Supabase, les règles de matching, les Cron, le service worker de production et les autres applications restent hors du périmètre d'intervention.

## Mesures locales

Médianes de trois passages par version, Chromium à 390 × 844, profils de navigateur neufs, serveur local, scénarios fictifs identiques. Le serveur local sert les fichiers sans compression. La colonne gzip donne un poids calculé pour le CSS de l'application. Ces mesures varient selon la charge du poste et ne constituent pas une mesure mobile en réseau réel.

| Indicateur | Avant | Après |
| --- | ---: | ---: |
| LCP | 672 ms | 584 ms |
| Affichage des données et de l'illustration | 597 ms | 385 ms |
| Décalage cumulé de mise en page (CLS) | 0,074 | 0,085 |
| Durée au 95e percentile des images pendant le défilement | 18,2 ms | 18,3 ms |
| Requêtes de ressources | 69 | 69 |
| Transfert de ressources, sans compression | 919 429 o | 934 472 o |
| CSS compilé après gzip | 19 048 o | 22 238 o |
| Illustration d'accueil mobile / grand écran | 19 948 / 42 604 o | 19 948 / 42 604 o |

## Publication après validation

1. Créer une branche de livraison à partir de `main` à jour et y appliquer le commit validé avec `git cherry-pick <sha-validé>`. Vérifier le diff complet et relancer la recette ciblée sur cette base avant d'intégrer ce commit à `main`.
2. Vérifier que le workflow Pages conserve `PRESERVE_HOME_AI=true` et `publish_lamthem=true` pour une publication manuelle. Le workflow déclenché par un push sur `main` déduit la protection du diff. Avant le déploiement, vérifier le message de comparaison des fichiers HOME AI et la vérification de la configuration d'exécution.
3. Une fois le workflow terminé, relever le SHA de son exécution. Comparer la version servie des modules et de la feuille de style à celle de l'artefact, contrôler la portée du service worker et ouvrir l'application depuis une PWA installée.
4. Vérifier les deux parcours depuis l'accueil, le compteur non lu et la connexion Google avec les comptes de recette autorisés.

## Retour arrière

En cas de défaut bloquant après publication, faire un `git revert` du commit d'intégration depuis la branche `main` à jour et laisser le workflow publier la version restaurée avec `PRESERVE_HOME_AI=true`. Contrôler le nouveau SHA du revert, la version des ressources servies et l'ouverture de la PWA. La référence visuelle avant refonte correspond à `1d25fd1`. Cette procédure n'efface ni les données ni les abonnements en place.

Pour retirer uniquement la préproduction Studio Jade Glass, faire un revert de son commit dans la branche `preview` du dépôt de préproduction. Les autres chemins de préproduction restent disponibles.
