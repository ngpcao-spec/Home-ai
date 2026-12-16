# Làm Thêm · Phase 09 · Cycle de mission

La phase **Cycle de mission** du [plan de recette](lamthem-v1/PLAN-RECETTE.csv) couvre le départ ponctuel, l’arrivée manuelle, le suivi par affectation et le désistement avant le début. La rémunération et l’équipe proviennent du recrutement initial. Les échéances de présence appartiennent à la phase 08. Les états de réalisation restent séparés du règlement.

## Transitions

| Action du travailleur | Condition vérifiée par le serveur | Résultat |
| --- | --- | --- |
| **Tôi bắt đầu đi** | Affectation active, premier jour à l’heure du Vietnam, avant la dernière fin prévue ce jour-là, arrivée non déclarée | Départ daté et notification privée au demandeur |
| **Tôi đã đến nơi** | Affectation active et premier jour dans la même fenêtre | Arrivée datée une seule fois. Le départ reste vide si le travailleur ne l’a pas déclaré. |
| **Bắt đầu làm việc** | Arrivée déclarée et créneau convenu en cours | Début effectif déclaré une fois pour l’affectation |
| **Báo đã hoàn thành** | Début effectif déclaré et fin du dernier créneau atteinte | Réalisation déclarée une fois et affichée au demandeur |
| **Báo không thể đến** | Avant le premier créneau, après confirmation explicite | Désistement de la seule affectation et libération de ses réservations |

L’affectation présente ses propres événements. La demande affiche séparément le recrutement et la réalisation de l’équipe. Après la dernière heure prévue, l’interface indique la fin horaire. Lorsque tous les travailleurs encore affectés ont déclaré leur réalisation, elle indique la réalisation déclarée. Le départ, l’arrivée et le début effectif n’inventent ni pointage quotidien ni heure de travail. Une seule déclaration de départ et d’arrivée s’applique au premier jour.

Le début effectif déclaré, l’arrivée directe et la réalisation déclarée par le travailleur sont les comportements de V1 mis en œuvre pour validation. Les cahiers laissent à arbitrer la clôture définitive, ses responsables, une intervention du demandeur après le début et le traitement des jours restants après une interruption.

## Désistement et rappels

Le serveur verrouille la demande, le profil lorsque les réservations changent, puis l’affectation. Le désistement garde son historique, libère les seuls créneaux du travailleur et neutralise ses rappels encore en attente. L’arrivée neutralise aussi les rappels de présence devenus caducs. La reconfirmation initiale et le Cron des rappels gardent leurs règles. Une notification par transition est inscrite dans le centre privé existant.

Lors d’un désistement en mode automatique attesté, la transaction lance une vague de deux invitations au plus pour la seule place libérée, au rayon initial de cette invitation, avec les mêmes critères. Une vague encore ouverte continue. Une recherche arrêtée ou un vivier vide laisse la place visible au demandeur. Les anciens invités sont exclus et l’acceptation utilise les protections de la phase 07. En manuel ou en favoris, le demandeur garde la sélection. Le mode et le rayon de remplacement sont préremplis quand ils sont connus, et l’élargissement des favoris demande toujours un accord. Le silence reste un événement de rappel.

## Estimation du trajet

Le départ est d’abord enregistré par une RPC authentifiée. Avec une destination et un service disponible, l’application demande une position ponctuelle, sans cache, au moment du départ. La fonction `lamthem-estimate-departure` vérifie le compte Google par Supabase Auth. Un RPC réservé au rôle serveur revendique la seule tentative, dans les deux minutes suivant le départ, puis l’Edge peut appeler Amazon Location Routes v2 `CalculateRoutes` en mode `Scooter`. L’estimation est une durée associée à l’heure déclarée. Le demandeur reçoit les heures et la durée par la projection de mission. Les coordonnées servent en mémoire au calcul, sans stockage ni journaux de position. La disponibilité immédiate et sa position suivent leur parcours existant.

La configuration serveur attend `LAMTHEM_DEPARTURE_AWS_API_KEY` et accepte `LAMTHEM_DEPARTURE_AWS_REGION` (`ap-southeast-1` par défaut, `ap-southeast-5` également pris en charge). Une clé navigateur HOME AI restreinte par référent ne prouve pas un accès pour l’Edge. Utiliser une autorisation de routage serveur existante et vérifiée avant activation. Sans configuration autorisée ou lorsque le fournisseur échoue, l’état reste **Đang trên đường** et l’estimation est indisponible. La demande d’autorisation GPS est évitée quand le calcul est d’emblée impossible.

La documentation AWS prend en charge le scooter et le Vietnam. Le catalogue de Singapour affiche 0,0005 USD pour un calcul Core et 0,0015 USD pour un calcul Advanced. AWS classe le scooter GrabMaps dans Core pour les régions prises en charge. Les tests de cette phase simulent le fournisseur et n’engagent aucun coût de routage. [CalculateRoutes](https://docs.aws.amazon.com/location/latest/APIReference/API_CalculateRoutes.html) · [GrabMaps](https://aws.amazon.com/location/grabmaps/) · [Tarification Routes](https://docs.aws.amazon.com/location/latest/developerguide/routes-pricing.html) · [Catalogue Singapour](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonLocationService/current/ap-southeast-1/index.json).

## Migration, compatibilité et retour arrière

La [migration](../supabase/migrations/20261216133000_lamthem_phase_9_mission_lifecycle.sql) étend les affectations et événements Làm Thêm existants. Le verrou `NOWAIT` cible ces deux tables. Les nouvelles RPC de lecture conservent les vérifications de participation, et les RPC de mutation exigent le travailleur concerné. Les RPC de réclamation et d’écriture d’estimation sont réservées au rôle serveur. L’architecture de phase 07 demeure responsable des places et réservations. Le traitement des rappels et le nettoyage GPS gardent leurs tâches existantes.

Pour une future mise en service, vérifier l’état exact de Supabase, appliquer la migration dédiée, vérifier les RPC authentifiées et la fonction Edge avant le frontend, puis contrôler `PRESERVE_HOME_AI`. [Retour SQL avant historique](../supabase/rollbacks/20261216133000_lamthem_phase_9_mission_lifecycle.down.sql). Après des déclarations, le script refuse le retour destructif. En cas d’incident, conserver les projections de lecture et les données, retirer temporairement seulement l’exécution du RPC de mutation aux rôles applicatifs ou désactiver l’estimation côté Làm Thêm, puis corriger le parcours. Les invitations, rappels et réservations restent disponibles.

Les demandes de recette déjà présentes doivent être conservées. Une future clôture ciblée doit vérifier les références et leurs propriétaires. Pour une affectation de recette encore avant le premier créneau, bloquer les remplacements de cette demande avant un désistement autorisé. Pour une affectation déjà commencée, appliquer la future règle de clôture validée. Les rappels RECETTE P7 neutralisés conservent leur état.

## Recette

Exécuter `npm run lint`, `npm test`, `npm run build`. Le [banc PostgreSQL](../supabase/tests/verify-lamthem-phase9.mjs) accepte la connexion locale privilégiée `db`, une fabrique `open` pour les appels concurrents et le SQL de retour arrière `down`. Le banc installe les phases 02 à 09, les rôles Supabase et les données fictives. Il vérifie les délais, les droits des participants, les annulations, les rappels et le retour arrière. Les tests de [fonction Edge](../test/lamthem-phase-9-departure.test.mjs) utilisent un routeur simulé. Dans les essais navigateur, le GPS et OAuth sont simulés. Prévoir une recette physique et un appel scooter réel lorsque l’accès serveur est confirmé.
