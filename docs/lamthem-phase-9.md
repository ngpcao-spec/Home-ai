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

Le départ est enregistré par **Tôi bắt đầu đi** avec l’heure du serveur et une notification privée. Si le lieu confirmé dispose de coordonnées, le travailleur peut autoriser ensuite une lecture ponctuelle. Le RPC `public.lamthem_estimate_departure_eta` vérifie le destinataire de l’affectation, le créneau de départ, l’état de la mission et sa version. Le calcul doit suivre le départ dans la fenêtre technique existante de deux minutes. Le verrou de ligne évite une seconde estimation concurrente. Le départ reste enregistré après un refus du GPS ou une erreur réseau. L’arrivée est manuelle.

PostgreSQL calcule la distance à vol d’oiseau avec Haversine et un rayon de **6 371 km**. Le serveur multiplie la distance par **1,3** puis la divise par **25 km/h** et multiplie par 60. Il arrondit à la minute la plus proche avec un minimum d’une minute pour une distance positive. Il ajoute cette durée au départ. L’interface vietnamienne affiche l’heure de départ, la durée et l’arrivée estimées avec la mention **Thời gian chỉ mang tính tham khảo.** L’heure reste au fuseau `Asia/Ho_Chi_Minh`. Les résultats restent lisibles dans la fiche et ses mises à jour.

La position de départ ne quitte pas le calcul. La base conserve l’état, la durée, l’heure estimée et les deux paramètres appliqués. Quand la position est refusée, manquante ou invalide, le départ reste utilisable et la fiche indique **Chưa có thời gian đến dự kiến**. Aucune lecture périodique, aucun suivi et aucun appel à un service externe d’itinéraire ou à OpenAI. La disponibilité immédiate conserve sa propre position ponctuelle et son nettoyage.

### Réglage côté serveur

La table privée `lamthem.departure_eta_settings` contient un coefficient entre 1 et 3 et une vitesse en km/h entre 1 et 120. Les valeurs initiales de 1,3 et 25 sont des hypothèses à mesurer à Nha Trang. Un opérateur autorisé peut ajuster les deux valeurs par SQL. Les comptes applicatifs ne peuvent ni les lire ni les modifier.

```sql
update lamthem.departure_eta_settings
set coefficient = 1.3, speed_kmh = 25
where singleton;
```

Un changement affecte les prochains calculs. Les résultats et paramètres déjà enregistrés restent consultables.

## Migration, compatibilité et retour arrière

La [migration initiale](../supabase/migrations/20261216142857_lamthem_phase_9_mission_lifecycle.sql) conserve les transitions, réservations et notifications métier. La [migration d’estimation interne](../supabase/migrations/20261217015217_lamthem_phase_9_internal_departure_eta.sql) ajoute des champs facultatifs aux affectations. Elle demande le verrou ciblé en fin de transaction avec `NOWAIT`. La contrainte s’applique aux écritures sans scanner l’historique sous ce verrou. Les profils, disponibilités, réservations et tâches planifiées restent indépendants.

Appliquer d’abord la migration dédiée et vérifier les droits. Déployer ensuite l’Edge historique `lamthem-estimate-departure` avec sa réponse fixe HTTP 410 pour les anciens clients, puis publier la version web avec `PRESERVE_HOME_AI`. Les propriétaires de l’affectation passent par les RPC de lecture existants. Les fonctions historiques de consommation et d’écriture des fournisseurs perdent leur accès applicatif. Les données historiques et les secrets restent en place. Le build Làm Thêm versionne l’entrée et ses imports relatifs avec la même empreinte pour charger les modules d’une seule version.

### Retour arrière ciblé

En cas d’incident, retirer uniquement le droit de lancer le nouveau calcul. Les estimations déjà enregistrées restent lisibles. Le départ et l’arrivée restent accessibles. Conserver la migration et l’Edge historique désactivée.

```sql
revoke execute on function public.lamthem_estimate_departure_eta(uuid,uuid,double precision,double precision),
  lamthem.estimate_departure_eta(uuid,uuid,double precision,double precision) from authenticated;
```

Pour rétablir les nouvelles estimations, rendre le droit `EXECUTE` sur les deux fonctions au rôle `authenticated`. Si un retour de l’interface est indispensable, republier le frontend Làm Thêm de référence via le workflow avec `preserve_home_ai=true`. Les estimations restent en base et redeviennent visibles avec l’interface corrigée. Conserver les deux tâches Cron et les historiques de mission.

## Recette

Exécuter `npm run lint`, `npm test`, `npm run build`. La [recette du cycle](../supabase/tests/verify-lamthem-phase9.mjs) vérifie les transitions, les annulations, les rappels et la concurrence. La [recette dédiée à l’estimation interne](../supabase/tests/verify-lamthem-departure-eta.mjs) installe des données fictives et teste les distances de référence, le verrou, les appels concurrents, l’isolation entre comptes, les coordonnées manquantes, les changements de paramètres et le passage à minuit. Les tests navigateur locaux simulent le GPS et OAuth. Vérifier aussi l’affichage persistant avec les deux comptes de recette autorisés.
