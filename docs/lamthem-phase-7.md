# Làm Thêm · Phase 07 · Offres et transactions

La phase 07 couvre les invitations privées, la réservation indivisible et le suivi de l’effectif. Les maquettes 09 à 11 décrivent le récapitulatif, la progression et la fiche travailleur. Le plan de recette affecte les notifications externes à la phase 08. Les événements de cette phase alimentent uniquement le bouton **Thông báo** et les vues privées dans l’application.

## Parcours

- Dans **Công việc → Đã đăng**, ouvrir une demande confirmée et choisir **Tìm người phù hợp**. Le rayon reste ajustable et commence à 5 km. **Xem và gửi lời mời** vérifie à nouveau les candidats et ouvre le récapitulatif. **Gửi lời mời** confirme l’envoi.
- Le mode automatique prépare jusqu’à deux invitations par place libre. La moyenne travailleur détermine le classement, avec le UUID interne comme départage stable. Une invitation revient à un profil **Mới** si le vivier en contient un. En manuel, seuls les profils sélectionnés sont invités. En favoris, **Tìm ngoài danh sách yêu thích** autorise explicitement l’élargissement.
- Dans **Công việc → Lời mời**, le destinataire consulte les créneaux, le quartier, la distance approximative à vol d’oiseau et la rémunération. Il choisit **Nhận công việc** ou **Từ chối**. Une affectation confirmée donne accès à l’adresse de mission et place tous les créneaux dans **Lịch làm việc**.
- Le demandeur retrouve l’effectif, les places restantes, les refus, les invitations et l’équipe dans le détail de sa demande. À la dernière acceptation, les invitations encore ouvertes se ferment. **Dừng tuyển** ferme les invitations encore ouvertes et conserve les affectations.
- Les réponses sont possibles pendant 1, 3, 10 ou 30 minutes selon le temps jusqu’au premier créneau. Les bornes du cahier sont moins de 1 h, de 1 h à 6 h, au-delà de 6 h jusqu’à 24 h, puis au-delà de 24 h. L’échéance est plafonnée à l’heure de début. Le serveur l’applique dès sa lecture. À la fin d’une vague, **Tiếp tục tuyển người** permet de préparer puis de confirmer la suivante pour les places libres. Une vague peut se terminer avant l’échéance quand tous ses destinataires ont répondu. Un profil déjà sollicité sur la demande est exclu des vagues suivantes.

## Données et concurrence

La migration `20261216105946_lamthem_phase_7_invitations.sql` ajoute cinq tables privées en RLS forcée. Elles enregistrent les conditions figées, les vagues, les invitations uniques par demande et travailleur, les affectations et les événements privés. Les RPC publiques utilisent les droits de l’appelant. Les fonctions privilégiées restent dans le schéma non exposé `lamthem` et valident l’identité et le lien avec la demande. Les tables refusent l’accès direct de tous les rôles API.

La création d’une vague est protégée par une clé d’idempotence. Le serveur vérifie le choix confirmé et la disponibilité des candidats, puis écrit la vague et ses invitations dans une transaction. À l’acceptation, PostgreSQL verrouille la demande, le profil puis l’invitation. Le verrou de la demande sérialise l’attribution des places. Le verrou du profil sérialise les acceptations d’un même travailleur et coordonne les écritures de planning existantes. PostgreSQL relit les données après acquisition des verrous. L’affectation, tous les créneaux, l’état de l’invitation, les fermetures et les événements sont enregistrés ensemble. La capacité provient des travailleurs distincts dans `lamthem.match_bookings`. Le matching et le calendrier lisent les mêmes réservations semi-ouvertes. Les créneaux adjacents peuvent coexister.

Les conditions confirmées de phase 05 sont en lecture seule. La phase 07 épingle leur version, vérifie les conditions figées avant d’accepter et conserve une copie privée. Une demande différente se prépare en dupliquant la précédente. L’interface relit l’état serveur lorsqu’une réponse réseau peut avoir été perdue après validation.

La migration utilise des verrous sur les seules tables Làm Thêm `jobs` et `profiles` au moment d’ajouter les clés étrangères. Une transaction concurrente provoque un échec immédiat et la migration peut être rejouée après vérification. L’extension GiST supplémentaire n’est pas nécessaire au mécanisme de verrouillage retenu.

## Recette isolée

Exécuter `npm run lint`, `npm test` et `npm run build`. Sur PostgreSQL 17 isolé, appliquer les migrations Làm Thêm dans l’ordre depuis la phase 02, avec les rôles et les fonctions d’identité Supabase. Charger le fixture `supabase/tests/fixtures/lamthem_phase6_matching.sql` dans la connexion de test. Exécuter les tests SQL 029 à 036 dans cette connexion.

Le banc `supabase/tests/verify-lamthem-phase7.mjs` accepte un client PostgreSQL administrateur et un `open()` qui crée des connexions indépendantes à la même base jetable. Il charge 30 profils fictifs, valide les transactions et mesure les durées. Les tests de concurrence maintiennent volontairement des verrous dans une autre session et vérifient les attentes avec `pg_stat_activity`. Pour la recette navigateur, générer le build avec `LAMTHEM_AUTH_SANDBOX=true`, des identités fictives et les RPC de la base isolée.

Les invitations sont créées par action utilisateur. Aucun appel OpenAI, aucun calcul d’itinéraire et aucune tâche Cron supplémentaire ne sont nécessaires. Le nettoyage GPS et les configurations de HOME AI restent en dehors de cette migration.

## Retour arrière

Une fois la migration appliquée, publier le client de phase 07 avec `PRESERVE_HOME_AI`. Le client de phase 06 reste compatible avec le schéma enrichi pendant cette transition.

Si un incident survient après les premiers recrutements, utiliser [la suspension ciblée](../supabase/operations/pause_lamthem_phase_7_writes.sql) sur le projet concerné. Le script retire l’accès aux commandes d’envoi, de réponse et d’arrêt, y compris via les fonctions sous-jacentes. Conserver le client de phase 07 ou publier une correction qui conserve les vues privées. Le suivi, les missions confirmées et les réservations restent consultables. Après validation de la correction, [rétablir les droits](../supabase/operations/resume_lamthem_phase_7_writes.sql). Les deux scripts sont des opérations manuelles. Les transactions déjà engagées peuvent se terminer.

Le retour arrière SQL destructif est réservé à un environnement sans recrutement ni réservation. Remettre d’abord en service un client sans les appels de phase 07. Le script de retour arrière prend les verrous nécessaires et s’arrête s’il trouve un recrutement ou une réservation. En présence de données, conserver le schéma et corriger en place.
