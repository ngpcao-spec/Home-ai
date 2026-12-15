# Làm Thêm · Activités et tarifs

« Công việc và mức lương » est accessible depuis « Cá nhân ». Le catalogue reprend les 37 activités et les 13 catégories de `CATALOGUE.csv`. La recherche accepte les libellés vietnamiens saisis avec ou sans accents.

## Persistance

`20261215002814_lamthem_phase_3_activities.sql` dépend de la migration de profil `20261214143205`. Elle ajoute les catégories, les activités et les choix des travailleurs dans `lamthem`. La clé étrangère des choix cible `lamthem.profiles`. Les deux RPC de l’éditeur s’exécutent en mode invoker, sous l’identité de l’utilisateur. La RLS réserve les choix à leur titulaire et laisse le catalogue en lecture seule pour les profils connectés.

La sauvegarde remplace la sélection dans une seule transaction. Une révision périmée déclenche une relecture. Un envoi identique peut être répété après la perte d’une réponse. Un minimum vide est stocké avec `NULL`. Les montants saisis sont des entiers VND et transitent sous forme de texte pour conserver toute la précision de `bigint`.

## Filtrage ultérieur

Joindre la sélection du travailleur sur l’identifiant de l’activité demandée. Passer l’état du choix et l’état combiné de l’activité et de sa catégorie à `lamthem.worker_activity_accepts_offer`. Un minimum vide accepte tous les montants valides. Un minimum renseigné accepte un tarif égal ou supérieur. Pour un forfait, la fonction compare le montant par personne et le nombre total de minutes sans arrondi. Son exécution n’est pas accordée au client.

## Recette et retour arrière

Tester les deux phases dans PostgreSQL isolé avec `029_lamthem_phase2_profiles.sql` puis `030_lamthem_phase3_activities.sql`. Le second lot utilise des comptes fictifs et annule les écritures à la fin du test.

`20261215002814_lamthem_phase_3_activities.down.sql` retire les objets de la phase sur une cible vide. Il s’arrête si des choix existent. Pour suspendre les écritures tout en conservant les choix, révoquer l’exécution de `public.lamthem_save_worker_activities(uuid, text, jsonb)` pour `authenticated`.

## Publication

Sur un push qui conserve les entrées du build HOME AI, GitHub Pages reprend le `BUILD_ID` publié et compare les fichiers HOME AI à l’octet près avant d’envoyer l’artefact. Le paramètre manuel `preserve_home_ai` active le même contrôle.
