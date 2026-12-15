# Làm Thêm · Planning et disponibilités

Le calendrier affiche la semaine et le mois. Les plages hebdomadaires sont communes à toutes les activités et s’expriment en heure du Vietnam. Une exception datée remplace le planning de cette seule journée. Une exception vide bloque ses disponibilités. Le bouton « Dùng lại lịch hằng tuần » retire l’exception.

Les créneaux sont des intervalles `[début, fin[`. Deux plages peuvent se toucher. Une plage qui traverse minuit est divisée entre deux jours. L’heure `24:00` est admise comme fin. L’agenda conserve les missions réservées et retire leurs heures des plages libres, y compris lorsqu’une journée est bloquée.

## Migration et contrôle

`20261215040500_lamthem_phase_4_schedule.sql` ajoute `lamthem.schedule_rules` et expose deux RPC sous l’identité de l’appelant. La RLS autorise uniquement le propriétaire. Le schéma `lamthem` reste privé. Le serveur valide les plages et compare l’état précédent sous un verrou de la ligne du profil, afin qu’une sauvegarde périmée n’écrase pas une modification concurrente. La date du serveur est évaluée dans `Asia/Ho_Chi_Minh`.

La clé étrangère cible `lamthem.profiles`. La migration tente le verrou nécessaire avec `NOWAIT` en fin de transaction. Un conflit annule toute la migration. Les tests SQL `031_lamthem_schedule.sql` s’exécutent sur une base isolée après les migrations des phases 2 et 3.

## Retour arrière

Si des règles existent, republier l’interface de la phase 3 avec `PRESERVE_HOME_AI=true` en conservant la migration et les lignes de planning. Si les écritures doivent être suspendues, révoquer l’exécution de `public.lamthem_set_schedule(uuid, text, jsonb, jsonb)` pour `authenticated`.

`20261215040500_lamthem_phase_4_schedule.down.sql` retire les seuls objets de la phase 4 sur une cible vide. Le script s’arrête en présence de règles, y compris de journées bloquées, et utilise `NOWAIT` pour les verrous. L’historique de la migration ne doit être retiré qu’après un retour arrière SQL réussi.
