# Làm Thêm · Phase 09 · Cycle de mission

La phase **Cycle de mission** du [plan de recette](lamthem-v1/PLAN-RECETTE.csv) couvre le départ ponctuel, l’arrivée manuelle, le suivi par affectation et le désistement avant le début. La rémunération et l’équipe proviennent du recrutement initial. Les échéances de présence appartiennent à la phase 08. Les états de réalisation restent séparés du règlement.

## Transitions

| Action du travailleur | Condition vérifiée par le serveur | Résultat |
| --- | --- | --- |
| **Tôi bắt đầu đi** | Affectation active, premier jour à l’heure du Vietnam, avant la dernière fin prévue ce jour-là, arrivée non déclarée | Départ daté et notification privée au demandeur |
| **Tôi đã đến nơi** | Affectation active et premier jour dans la même fenêtre | Arrivée datée une seule fois. Le départ reste vide si le travailleur ne l’a pas déclaré. |
| **Bắt đầu làm việc** | Arrivée déclarée et créneau convenu en cours | Début effectif déclaré une fois pour l’affectation |
| **Tôi đã hoàn thành công việc** | Début effectif déclaré et fin du dernier créneau atteinte | Réalisation déclarée une fois et affichée au demandeur |
| **Xác nhận hoàn thành** | Demandeur propriétaire, réalisation déclarée et résolution ouverte | Confirmation de cette affectation et affichage **Chờ thanh toán** |
| **Không đồng ý về kết quả** | Demandeur propriétaire devant une réalisation encore à confirmer | Désaccord motivé et horodaté, conservé dans l’historique privé |
| **Báo không thể đến** | Avant le premier créneau, après confirmation explicite | Désistement de la seule affectation et libération de ses réservations |

L’affectation présente ses propres événements. La demande affiche séparément le recrutement et la réalisation de l’équipe. Après la dernière heure prévue, l’interface indique la fin horaire. La réalisation de l’équipe est résolue quand toutes les affectations engagées sont confirmées ou interrompues d’un commun accord. Un désaccord garde l’affectation ouverte à un traitement ultérieur. Une seule déclaration de départ et d’arrivée s’applique au premier jour.

La finalisation du cycle enregistre la réalisation déclarée, la réalisation confirmée et l’attente du règlement dans des états distincts. La déclaration du paiement, la réception du paiement et la clôture définitive sont réservées à la phase de règlement.

## Interruption après commencement

Le travailleur ou le demandeur signale une interruption avec **Báo gián đoạn** et confirme l’envoi d’un motif. Une notification interne ouvre la fiche pour l’autre partie. Seule cette autre partie peut accepter ou contester la déclaration. Le début effectif doit avoir été déclaré et la résolution reste possible tant que la réalisation n’a pas été confirmée ni contestée. Une déclaration de réalisation déjà reçue reste dans l’historique si une interruption est signalée ensuite.

Un accord termine l’affectation concernée. Le serveur libère uniquement les créneaux dont le début est strictement postérieur à l’accord, conserve les créneaux déjà commencés et journalise les créneaux libérés. Un désaccord motivé conserve toutes les réservations. Le tarif convenu, les autres affectations et l’équipe historique restent protégés. Aucun remplacement automatique ni montant dû n’est déduit de l’interruption.

## Désistement et rappels

Le serveur verrouille la demande, le profil lorsque les réservations changent, puis l’affectation. Le désistement garde son historique, libère les seuls créneaux du travailleur et neutralise ses rappels encore en attente. L’arrivée neutralise aussi les rappels de présence devenus caducs. La reconfirmation initiale et le Cron des rappels gardent leurs règles. Une notification par transition est inscrite dans le centre privé existant.

Lors d’un désistement en mode automatique attesté, la transaction lance une vague de deux invitations au plus pour la seule place libérée, au rayon initial de cette invitation, avec les mêmes critères. Une vague encore ouverte continue. Une recherche arrêtée ou un vivier vide laisse la place visible au demandeur. Les anciens invités sont exclus et l’acceptation utilise les protections de la phase 07. En manuel ou en favoris, le demandeur garde la sélection. Le mode et le rayon de remplacement sont préremplis quand ils sont connus, et l’élargissement des favoris demande toujours un accord. Le silence reste un événement de rappel.

## Estimation du trajet

Le départ est d’abord enregistré par une RPC authentifiée. Avec une destination et un service disponible, l’application demande une position ponctuelle, sans cache, au moment du départ. La fonction `lamthem-estimate-departure` vérifie le compte Google par Supabase Auth. Un RPC réservé au rôle serveur revendique la seule tentative, dans les deux minutes suivant le départ, puis l’Edge peut appeler Amazon Location Routes v2 `CalculateRoutes` en mode `Scooter`. L’estimation est une durée associée à l’heure déclarée. Le demandeur reçoit les heures et la durée par la projection de mission. Les coordonnées servent en mémoire au calcul, sans stockage ni journaux de position. La disponibilité immédiate et sa position suivent leur parcours existant.

La configuration serveur attend `LAMTHEM_DEPARTURE_AWS_API_KEY` et accepte `LAMTHEM_DEPARTURE_AWS_REGION` (`ap-southeast-1` par défaut, `ap-southeast-5` également pris en charge). La clé HOME AI documentée est une clé navigateur restreinte par référent. L’inventaire Edge ne montre aucun accès serveur de routage. Pour activer l’estimation, faire valider un accès serveur existant autorisé à `geo-routes:CalculateRoutes`, puis effectuer un essai scooter sur des points fictifs. Sans configuration autorisée ou lorsque le fournisseur échoue, l’état reste **Đang trên đường** et l’estimation est indisponible. La demande d’autorisation GPS est évitée quand le calcul est d’emblée impossible.

La documentation AWS prend en charge le scooter et le Vietnam. Le catalogue de Singapour affiche 0,0005 USD pour un calcul Core et 0,0015 USD pour un calcul Advanced. AWS classe le scooter GrabMaps dans Core pour les régions prises en charge. Les tests de cette phase simulent le fournisseur et n’engagent aucun coût de routage. [CalculateRoutes](https://docs.aws.amazon.com/location/latest/APIReference/API_CalculateRoutes.html) · [GrabMaps](https://aws.amazon.com/location/grabmaps/) · [Tarification Routes](https://docs.aws.amazon.com/location/latest/developerguide/routes-pricing.html) · [Catalogue Singapour](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonLocationService/current/ap-southeast-1/index.json).

## Migration, compatibilité et retour arrière

La [migration](../supabase/migrations/20261216142857_lamthem_phase_9_mission_lifecycle.sql) étend les affectations et événements Làm Thêm existants. Le verrou `NOWAIT` cible ces deux tables. Les RPC de lecture vérifient la participation. Les actions de départ, d’arrivée et de réalisation exigent le travailleur concerné. Les actions de résolution vérifient le rôle de chaque partie et, pour une réponse à une interruption, exigent la contrepartie. Les RPC de réclamation et d’écriture d’estimation sont réservées au rôle serveur. L’architecture de phase 07 demeure responsable des places et réservations. Le traitement des rappels et le nettoyage GPS gardent leurs tâches existantes.

Pour la mise en service, vérifier l’état exact de Supabase, appliquer la migration dédiée, vérifier les RPC authentifiées et la fonction Edge avant le frontend, puis contrôler `PRESERVE_HOME_AI`. [Retour SQL avant historique](../supabase/rollbacks/20261216142857_lamthem_phase_9_mission_lifecycle.down.sql). Après des déclarations, le script refuse le retour destructif. En cas d’incident, conserver les projections de lecture et les données, suspendre au besoin les RPC `lamthem_mission_action` et `lamthem_mission_resolution` pour le rôle applicatif ou désactiver l’estimation côté Làm Thêm, puis corriger le parcours. Les invitations, rappels et réservations restent disponibles.

Les demandes de recette déjà présentes doivent être conservées. Pour intervenir sur une demande de recette, vérifier ses références et ses propriétaires. Avant le premier créneau, suspendre les remplacements de cette demande avant un désistement autorisé. Après commencement, utiliser la confirmation de réalisation ou la résolution bilatérale d’une interruption, selon les faits déjà déclarés. Les rappels de recette neutralisés restent neutralisés.

## Recette

Exécuter `npm run lint`, `npm test`, `npm run build`. Le [banc PostgreSQL](../supabase/tests/verify-lamthem-phase9.mjs) accepte la connexion locale privilégiée `db`, une fabrique `open` pour les appels concurrents et le SQL de retour arrière `down`. Il s’exécute après l’installation des phases 02 à 09 et des rôles Supabase dans une base de recette. Il vérifie les délais, les droits des participants, la concurrence, les annulations, les rappels et le retour arrière avec des données fictives. Les tests de [fonction Edge](../test/lamthem-phase-9-departure.test.mjs) utilisent un routeur simulé. Dans les essais navigateur locaux, le GPS et OAuth sont simulés. Prévoir une recette physique et un appel scooter réel lorsque l’accès serveur est confirmé.
