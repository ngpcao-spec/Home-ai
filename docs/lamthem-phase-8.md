# Làm Thêm · Phase 08 · Notifications et rappels

## Périmètre

Le plan de recette nomme la phase 08 **Notifications** et la phase 09 **Cycle de mission**. Le cahier fonctionnel range les rappels parmi les notifications et fixe leurs échéances. Cette phase ajoute leur préparation, leur publication interne, l’accusé de présence du travailleur et les liens privés. Les invitations, l’équipe confirmée et le calendrier continuent de reposer sur les affectations et les réservations de phase 07.

Les annulations, les libérations de place, les remplacements, le départ, l’arrivée et la fin de mission sont des transitions du cycle de phase 09. Le statut de reconfirmation appartient à chaque affectation. L’effectif et l’état global du recrutement conservent leur signification de phase 07. Le silence laisse la place et les créneaux réservés.

## Rappels

| Échéance avant le premier créneau | Destinataire | Contenu |
| --- | --- | --- |
| H−24 h | Travailleur confirmé | Activité, date, heure, lieu de mission et rémunération |
| H−2 h | Travailleur confirmé | Demande de reconfirmation |
| H−1 h | Travailleur sans reconfirmation | Relance |
| H−30 min | Demandeur | Alerte individuelle si le travailleur n’a toujours pas reconfirmé |

Les échéances sont calculées à partir du premier créneau enregistré. L’interface présente les heures en `Asia/Ho_Chi_Minh`. L’acceptation crée uniquement les jalons dont l’échéance n’est pas dépassée. Une mission immédiate acceptée après H−30 ne crée aucun rappel. Le travailleur peut reconfirmer entre H−2 et le début prévu, même si son acceptation tardive a sauté la demande H−2. La confirmation peut être répétée et conserve sa première date.

En cas de retard du planificateur, le jalon précédent cesse d’être pertinent à l’échéance suivante. L’alerte à H−30 cesse au début prévu. Une reprise de traitement évite ainsi des envois groupés de rappels devenus obsolètes. La reprise est idempotente et les autres journées utilisent le même engagement, sans nouveau cycle.

Sur **Trang chủ**, la prochaine réservation ouvre la fiche du travailleur. **Công việc** affiche le bouton **Xác nhận có mặt** dans la fenêtre de reconfirmation. Le suivi du demandeur affiche la présence et l’alerte éventuelle pour chaque membre. Le centre **Thông báo** mêle les événements existants et les rappels. Les liens `#/jobs/invitation/{uuid}` et `#/jobs/recruitment/{uuid}` survivent au détour par la connexion Google dans le même onglet. Le serveur contrôle le compte avant d’ouvrir la fiche demandée. Un lien d’invitation expirée ouvre son état actuel.

## Exécution et droits

La migration ajoute `lamthem.mission_reminders` et une date de reconfirmation sur `lamthem.recruitment_assignments`. Elle reprend seulement les jalons futurs des affectations existantes. Chaque couple affectation et jalon est unique. Un index partiel sélectionne les échéances en attente et un index par destinataire couvre la consultation. La RLS est forcée et les rôles API passent par les RPC authentifiées. Les fonctions de phase 07 et la projection des créneaux réservés restent en place.

Le planificateur et la reconfirmation utilisent le même verrou d’affectation. Le planificateur ignore les écritures concurrentes verrouillées, relit les réservations après le verrou et vérifie l’échéance, la mission et l’acceptation avant publication. En phase 09, les transitions de désistement devront sérialiser sur cette même affectation. Le traitement et la visibilité de la notification sont établis dans la même transaction. Une erreur SQL annule le lot, dont les rappels restent éligibles à la prochaine exécution. Le retour d’exécution contient seulement les compteurs créés et ignorés.

[Le script d’activation](../supabase/operations/enable_lamthem_mission_reminders.sql) configure une tâche `lamthem_mission_reminders` par minute, avec un lot de 200 affectations par défaut. Il refuse les écarts de configuration et les rappels RECETTE P7 encore en attente. Appliquer la migration et contrôler les demandes de recette avant de publier l’interface. Après vérification de la version servie, activer la tâche puis relever deux exécutions dans `cron.job_run_details`.

Une ligne créée est une notification interne durable. Elle devient visible quand le destinataire ouvre le centre avec le bon compte. La recette couvre la relecture après coupure et le cas d’une permission de notification refusée. Aucun canal de livraison vers un appareil fermé n’est activé par ces fichiers. Le retour arrière SQL local est réservé à une base où le planificateur est arrêté et aucune notification publiée ou reconfirmation n’est enregistrée.

En production, désactiver au besoin uniquement la tâche de rappels avec `cron.alter_job` en vérifiant son nom et son identifiant. Un retour applicatif doit porter uniquement sur les fichiers Làm Thêm de la phase 08 et passer par `PRESERVE_HOME_AI`. Les RPC de phase 07 restent compatibles avec la migration additive. Conserver la base et l’historique de phase 08 pour la remise en service.

## Trois demandes RECETTE P7

L’inventaire de production est effectué en lecture seule sur les demandes préfixées `RECETTE P7`. Utiliser les références exactes du relevé et actualiser les états avant une intervention de clôture. Deux demandes sont sans affectation. Une demande acceptée possède une affectation et deux créneaux, sur deux jours.

1. Laisser la tâche de rappels arrêtée. Confirmer que les trois références appartiennent bien à la recette et vérifier l’absence de nouvelles invitations ou affectations.
2. Pour les demandes sans affectation, fermer la recherche via le compte demandeur autorisé quand les invitations sont déjà terminales. Si l’état a changé, arrêter la procédure et examiner les nouveaux engagements.
3. Pour la demande avec réservation, utiliser la clôture ou l’annulation explicite de phase 09, après validation des droits, de la date de début et des conséquences sur l’équipe. Si la mission a commencé, traiter les jours restants selon la règle validée à cette phase. Conserver l’invitation, l’affectation et l’historique.
4. Traiter les demandes comme données de recette sans livraison de notifications. Avant d’activer la tâche, vérifier qu’aucun rappel de ces références ne reste en attente. Une neutralisation technique autorisée peut marquer uniquement leurs rappels en attente comme traités, sans date de publication ni modification des engagements. Elle ne tient pas lieu de clôture métier.
5. Refaire le relevé avant activation. Le nettoyage GPS et les autres tâches Cron conservent leur configuration.

## Règles à reprendre en phase 09

Un désistement explicite avant le premier créneau devra libérer la seule place concernée et ses réservations, invalider les futurs rappels de cette affectation et conserver le planning habituel. Le matching des phases 06 et 07 devra rechercher uniquement les places libérées en gardant les conditions et les autres participants. Appliquer les deux invitations par place en mode automatique, la sélection explicite en manuel et l’accord avant un élargissement hors des favoris. Conserver les refus et permettre l’arrêt de la recherche. Les règles d’autorisation d’une annulation globale côté demandeur et le traitement d’une interruption après le début restent à préciser avant développement.

Le départ **Tôi bắt đầu đi** devra être disponible avec ou sans autorisation GPS. Un point consenti pourra servir à un calcul unique vers le lieu de mission, sans suivi permanent ni coordonnées communiquées au demandeur. La disponibilité d’un calcul individuel et du mode scooter reste à vérifier avec les droits cartographiques existants. En cas d’échec, l’état **Đang trên đường** restera disponible sans estimation. L’arrivée **Tôi đã đến nơi** devra être une déclaration manuelle unique le premier jour, sans géorepérage. La fin horaire, la réalisation et le règlement seront suivis séparément.

## Recette locale

Utiliser PostgreSQL isolé avec les migrations Làm Thêm 02 à 08, les rôles de test et le fixture de phase 06. Sur Windows, lire les migrations dans leur forme LF Git, utilisée par le contrôle de baseline de phase 06. `supabase/tests/verify-lamthem-phase8.mjs` attend un client PostgreSQL privilégié `db`, une fabrique de connexions indépendantes `open` et, facultativement, le script Cron à appliquer à un schéma factice. Les tests parcourent des échéances simulées, exécutent la reconfirmation avec le rôle authentifié, vérifient les accès tiers et mesurent des lots de 30, 300 et 1 000 affectations. Les tests de phase 07 restent applicables après la migration.
