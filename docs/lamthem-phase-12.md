# Làm Thêm · Règlement direct des missions

Le règlement correspond à la partie paiement du lot officiel **11 — Paiements et avis**. Les états de réalisation proviennent du cycle de mission existant. Le calcul utilise le montant individuel entier en VND enregistré dans l’instantané du recrutement, pour l’ensemble des créneaux acceptés.

## Parcours

- Dans **Công việc**, le demandeur ouvre **Thanh toán cho đội** depuis la demande. Il retrouve le budget initial, les montants déclarés et reçus, les montants encore payables sans déclaration ni désaccord et l’état de chaque travailleur.
- Après confirmation de la réalisation, le demandeur effectue lui-même le paiement en espèces ou par virement bancaire. Il confirme sa déclaration après avoir relu le nom, la mission, le montant et le moyen de règlement.
- Le travailleur retrouve le paiement dans **Công việc** ou via la notification interne. Il confirme explicitement la réception ou signale un problème avec un motif et une description facultative. En cas de montant différent, il peut renseigner le montant effectivement reçu.
- Chaque participant peut signaler un problème. Une réception partielle reste un signalement et le montant convenu est préservé. Après interruption, les deux parties peuvent consigner séparément leurs déclarations, tandis que le parcours standard demeure indisponible. Les paiements fractionnés et la résolution des dossiers sont réservés à une version ultérieure.
- La confirmation de réception clôt financièrement l’affectation à l’heure enregistrée par le serveur. Le suivi de l’équipe affiche la clôture quand toutes les affectations concernées, hormis les désistements avant mission, ont été réglées. La fermeture du chat continue de suivre le dernier créneau prévu et ses règles existantes.
- Dans **Cá nhân → Thu nhập**, le mois civil est calculé en heure du Vietnam à partir de la date de confirmation de réception. Le cumul et l’historique sont déclaratifs. Les paiements en attente, les missions réalisées sans déclaration et les désaccords sont visibles séparément. Les recettes placées dans le registre privé sont identifiables dans l’historique. Leurs montants confirmés sont présentés à part et exclus des revenus métier.

## QR bancaire

Le travailleur ajoute une image facultative dans **Cá nhân → Mã QR ngân hàng**. L’image est convertie en PNG à partir des pixels et le serveur la réencode pour retirer les métadonnées. Taille finale maximale de 512 Kio pour 1 024 pixels par côté.

Le partage est volontaire pour chaque affectation et concerne le QR actuel du profil. Le travailleur peut retirer son accord depuis le détail du règlement. Seul le demandeur de cette affectation peut télécharger l’image partagée pendant le règlement. La réception confirmée ou le signalement bloque les nouvelles consultations. Un demandeur sans QR peut régler directement par virement.

Le bucket `lamthem-bank-qr` est privé. Les rôles clients ne peuvent ni y accéder directement ni signer une URL. La fonction `lamthem-bank-qr` vérifie le JWT et le droit métier via PostgreSQL avant de transmettre l’image sans mise en cache. Les URL blob sont locales à l’écran et révoquées à sa fermeture ou lors d’un changement de compte. [Contrôle d’accès Supabase Storage](https://supabase.com/docs/guides/storage/security/access-control)

## Invariants et recette

Les tables `lamthem.payments` et `lamthem.payment_qr_shares` utilisent la clé de l’affectation. `lamthem.payment_reports` conserve une déclaration par participant avec identité et horodatage. `lamthem.payment_recipe_jobs` est un registre réservé aux opérations et inaccessible aux comptes ordinaires. PostgreSQL verrouille la ligne existante de l’affectation avant toute écriture de règlement. Une répétition identique renvoie le reçu existant. Une confirmation concurrente d’un signalement ne peut aboutir que si elle obtient le verrou en premier. L’événement privé éventuel est écrit dans la même transaction.

Un appel RPC suffit pour chaque opération de règlement et chaque lecture d’historique. Le calcul du revenu agrège les confirmations persistantes au moment de la lecture. Un téléchargement de QR ajoute un contrôle SQL de consentement et une lecture Storage via la fonction Edge. Les fonctions internes sont à privilèges limités, avec `search_path` vide et autorisation explicite par rôle. [Fonctions PostgreSQL sur Supabase](https://supabase.com/docs/guides/database/functions)

Recette isolée dans `supabase/tests/verify-lamthem-phase12.mjs`, avec la migration locale et les dépendances phases 2 à 11. Les tests utilisent des comptes et une image QR fictifs. Les scénarios de concurrence font intervenir trois connexions PostgreSQL. L’authentification Google et l’API Storage de la recette navigateur sont isolées. Le code de la fonction QR et le réencodage PNG sont exécutés.

## Mise en service ultérieure

1. Vérifier le registre Supabase et la présence de la migration audio existante `20261217075133`. La copie incluse dans cette branche est identique au fichier de la branche audio.
2. Vérifier le build avec `PRESERVE_HOME_AI`. Utiliser uniquement la migration `20261217090053_lamthem_phase_12_settlements.sql`.
3. Déployer la fonction `lamthem-bank-qr` uniquement. Conserver la vérification d’identité intégrée à la fonction et le contrôle JWT dans la RPC. Si le vérificateur de passerelle est incompatible avec le type de JWT du projet, configurer le seul déploiement de cette fonction selon la procédure Supabase. [Authentification des fonctions Edge](https://supabase.com/docs/guides/functions/auth)
4. Publier l’interface avec le mécanisme existant de préservation de HOME AI et vérifier le SHA effectivement servi.
5. Avant toute déclaration simulée, inscrire dans `lamthem.payment_recipe_jobs` les identifiants exacts des missions de recette après vérification de leur libellé, de leur propriétaire et de tous les participants autorisés. Utiliser un QR fictif non payable. Vérifier la confidentialité avec un compte autorisé ou un contrôle en rôle tiers sans écriture de règlement.

## Retour arrière ciblé

Exécuter `supabase/rollbacks/20261217090053_lamthem_phase_12_settlements.down.sql` pour suspendre les mutations du règlement. Le script révoque leur exécution pour le rôle connecté. Il préserve les paiements, les reçus, les historiques, les notifications, les consentements et les fichiers. Les lectures déjà autorisées restent disponibles.

Revenir au build précédent de Làm Thêm avec `PRESERVE_HOME_AI`. Les réservations et les données de phase 9 restent compatibles. Pour reprendre les écritures, rétablir explicitement les deux permissions `EXECUTE` de la migration après résolution du problème.
