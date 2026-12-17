# Làm Thêm · Administration

Le cahier fonctionnel (p. 11), le cahier technique et le [plan de recette](lamthem-v1/PLAN-RECETTE.csv) rattachent l’administration au lot 12. La branche de développement utilise le nom « phase 14 ». Le lot 13 du plan officiel porte sur la recette et le pilote. Les huit modules reprennent l’identité de Làm Thêm et s’ouvrent sur une page dédiée, sous `/Home-ai/lamthem/admin/`.

## Accès

L’interface utilise Google OAuth avec PKCE et une session locale propre à l’administration. PostgreSQL vérifie le compte, la session et les habilitations à chaque lecture et à chaque écriture. Les tables de gestion appartiennent au schéma `lamthem` avec RLS et sans droits directs pour les clients. Les fonctions exposées valident les droits nécessaires et renvoient des projections limitées. Les clés privilégiées restent dans le runtime serveur. [Fonctions SQL Supabase](https://supabase.com/docs/guides/database/functions) · [RLS](https://supabase.com/docs/guides/database/postgres/row-level-security)

| Rôle Làm Thêm | Droits |
| --- | --- |
| `observer` | Tableau de bord métier |
| `support` | Utilisateurs, demandes, incidents, notes de dossier |
| `reviewer` | Suivi et décisions d’incident, modération déclarative des notes publiées |
| `evidence` | Accès motivé aux éléments de chat d’un incident attribué à l’administrateur, à combiner avec les droits de traitement |
| `catalog` | Édition du catalogue |
| `operator` | Suivi des coûts et configuration des paramètres validés |
| `supervisor` | Gestion métier, suspension, décisions, catalogue, paramètres et journal. Le rôle `evidence` est distinct. |

L’opérateur de base administre ces habilitations avec `lamthem.admin_set_membership(p_operator,p_member,p_role,p_grant,p_reason)` depuis une connexion privilégiée et auditée. Utiliser les identifiants vérifiés de l’opérateur et du bénéficiaire. Une révocation s’applique aux appels suivants d’une session ouverte. Le tableau de bord actualise les droits lors d’un retour au premier plan et traite un refus serveur en retirant les données de la vue. Les comptes et rôles HOME AI n’accordent aucun droit dans ce schéma.

Pour une future publication, vérifier l’autorisation de redirection OAuth vers l’URL exacte de la page d’administration. La session utilisateur normale garde sa propre clé de stockage. [Redirections OAuth Supabase](https://supabase.com/docs/guides/auth/redirect-urls)

## Indicateurs

- Les comptes comptent une fois par profil, indépendamment des rôles exercés. Les nouveaux profils et les séries quotidiennes suivent le calendrier `Asia/Ho_Chi_Minh`. La disponibilité immédiate est un instantané des positions valides côté serveur.
- La cohorte de recrutement suit la création des demandes confirmées dans la période sélectionnée. Le taux de recrutement complet utilise les demandes avec tous leurs postes pourvus. L’acceptation et le refus se rapportent aux invitations envoyées dans cette cohorte. Le résultat vide se rapporte à la dernière recherche observée pour chaque demande. Les états de mission sont calculés au niveau de la demande avec une affectation. Le détail affiche les états individuels.
- L’activité financière distingue le montant prévu, déclaré payé et confirmé reçu. Les chiffres restent déclaratifs. La date de publication détermine l’inclusion des évaluations dans la période. La moyenne du travailleur et celle du demandeur restent indépendantes.
- La carte utilise quatre zones géographiques fixes de Nha Trang. Chaque zone et chaque ligne de quartier affichée est agrégée à partir d’au moins trois demandes. Aucune coordonnée ni adresse individuelle ne quitte PostgreSQL.
- Les deux registres de recettes des règlements et des évaluations font foi. Le filtre de recette change la cohorte des demandes, missions, règlements et notes. Les comptes partagés entre usages réels et tests restent comptabilisés. Les mesures techniques enregistrent les usages réels, y compris ceux de recette.

## Incidents et historique

Les signalements existants alimentent les dossiers. Le traitement conserve les événements initiaux, les déclarations attribuées aux parties, les notes internes, le responsable et le motif des décisions. Le tableau des demandes fournit une vue chronologique des événements des invitations. Le journal est paginé et réservé aux personnes habilitées. Les aperçus d’un détail sont bornés aux 100 invitations ou aux 50 entrées et 50 décisions les plus récentes, selon la vue.

Après collecte des deux déclarations, une décision de réalisation peut utiliser la transition du cycle de mission si tous les créneaux sont terminés. Une décision d’interruption libère uniquement les réservations futures de cette affectation et neutralise ses rappels encore en attente. Le délai d’évaluation de 48 h s’ouvre à la résolution si aucune fenêtre n’avait déjà été ouverte. Les autres affectations, les règlements et les notes existantes sont conservés. Si les éléments sont insuffisants, le dossier peut rester en attente.

Pour un litige financier, le dossier consigne séparément le montant contractuel, les déclarations et les éventuelles propositions. Pour une mission interrompue, les deux déclarations peuvent consigner le même montant. Cet accord documenté reste un élément du dossier. Le solde, les revenus et les transitions de paiement restent régis par la phase 12.

La suspension agit dans Làm Thêm sur les nouvelles confirmations de demandes, vagues et affectations, ainsi que sur l’activation ou la prolongation de la disponibilité. Elle laisse aux participants l’accès à leurs engagements en cours. La réactivation reprend les règles ordinaires de disponibilité.

## Confidentialité, modération et conservation

Le rôle dédié peut ouvrir un accès à la conversation d’un dossier à traiter qui lui est attribué. L’accès exige un motif, dure entre une minute et une heure et porte sur cette seule affectation. La consultation propose au plus 25 messages ou une référence précise. Le serveur vérifie l’habilitation, l’attribution et l’échéance à chaque accès et journalise chaque consultation. Les photos passent par un relais sans lien permanent, après vérification du dossier avec la session de l’administrateur. Le journal ne copie ni les échanges ni les objets Storage. [Buckets privés Supabase](https://supabase.com/docs/guides/storage/buckets/fundamentals)

Les dossiers portent un indicateur de conservation. La politique proposée conserve messages et photos pendant 90 jours après la fermeture du chat. L’activation de la purge reste soumise aux règles de conservation et de protection des dossiers. Le signalement et l’examen des notes publiées sont traçables. Une politique de sanction ou de retrait de note doit être validée séparément.

## Coûts et paramètres

Les données de volume proviennent des tables du schéma et des métadonnées des buckets privés Làm Thêm. Les mesures futures distinguent le matching SQL et les appels d’analyse ou de transcription par opération, modèle et jour. La classification texte ou dictée correspond au parcours de saisie courant. Les brouillons rechargés peuvent rester classés selon le parcours de reprise. La télémétrie n’enregistre que les compteurs, durées et modèles, sans texte de demande ni données audio. Les tarifs OpenAI et Stringee non vérifiés, les coûts du projet Supabase partagé et les historiques non attribuables restent indisponibles. Le déplacement utilise l’estimation interne, qui coûte 0 USD en API d’itinéraire. [Tâches d’arrière-plan des fonctions Edge](https://supabase.com/docs/guides/functions/background-tasks)

Le rayon par défaut (5 km), le coefficient (1,3) et la vitesse (25 km/h) sont contrôlés côté serveur et journalisés. Une nouvelle valeur s’applique aux recherches ou estimations concernées. Les estimations historiques conservent leurs paramètres. Le catalogue existant réutilise ses identifiants lors des renommages et désactivations. Les synonymes actifs parviennent à l’assistance existante. Le matching et la phase 5 gardent leurs règles et modèles. Les options Stringee et Cả Nha Trang sont affichées en lecture seule.

## Migration et retour arrière

La [migration d’administration](../supabase/migrations/20261217114729_lamthem_phase_14_administration.sql) est conçue pour un projet ayant les versions de Làm Thêm jusqu’aux évaluations, y compris la migration audio. Les deux opérations Edge propres au lot sont le relais de preuve image et la télémétrie de `lamthem-parse-request`. Le build de la page dédiée réutilise le mode authentifié. Une publication séparée doit conserver `PRESERVE_HOME_AI`.

Le [retour arrière SQL](../supabase/rollbacks/20261217114729_lamthem_phase_14_administration.down.sql) ferme les points d’accès administratifs et révoque les autorisations temporaires. Les dossiers, le journal, les notes, les données métier et les décisions appliquées restent en place. Le frontend précédent peut ensuite être servi. Pour réouvrir après correction, rétablir les droits `EXECUTE` explicites de la migration sur les quatre fonctions publiques. Les droits temporaires de consultation doivent être réaccordés avec justification. Les deux tâches Cron Làm Thêm utilisent leur configuration existante.

Les [contrôles PostgreSQL](../supabase/tests/verify-lamthem-phase14.mjs) utilisent une base isolée équipée des migrations précédentes. Les fixtures sont fictives. Les tests du [relais image](../test/lamthem-admin-evidence.test.mjs) vérifient l’ordre d’autorisation, la portée du chemin et l’absence de mise en cache. Les captures navigateur utilisent une émulation locale de Google et des services hébergés.
