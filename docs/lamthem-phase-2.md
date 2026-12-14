# Làm Thêm · Phase 2

L’application authentifiée utilise Google via le SDK Supabase déjà verrouillé dans le dépôt. Le flux PKCE retourne dans le répertoire Làm Thêm. L’identifiant Auth existant sert de clé du profil. Le nom et l’avatar Google servent uniquement à initialiser l’affichage. Un nouveau compte peut ouvrir Làm Thêm directement et compléter ses informations plus tard.

## Constructions locales

Le serveur `npm run dev` continue de rendre la démo de phase 1 à l’URL `http://localhost:5173/lamthem/index.html`. `LAMTHEM_DEMO=true` la copie également dans le build statique. Le build standard conserve les trois interfaces HOME AI.

Pour compiler l’entrée authentifiée sous PowerShell, utiliser une clé **publique** du projet HOME AI. La compilation se fait localement.

```powershell
$env:LAMTHEM_AUTH = 'true'
$env:LAMTHEM_SUPABASE_PUBLISHABLE_KEY = '<clé publique du projet>'
npm run build
```

Servir `dist` sous le préfixe `/Home-ai/` pour vérifier les chemins GitHub Pages. L’entrée authentifiée n’est incluse que sur demande explicite. Le build accepte une clé publishable moderne ou un JWT legacy `anon` qui identifie ce projet. Le bundle SDK est servi localement. La démo et le profil authentifié s’exécutent dans des entrées distinctes.

Le banc de recette utilise uniquement `LAMTHEM_AUTH_SANDBOX=true`. Ce build parle au banc local sous `/__lamthem-phase2` et affiche que les comptes sont des exemples. Les trois modes sont exclusifs.

## Activation de Làm Thêm

1. Confirmer le projet `eaoefvnpqymngiwiwuff` et sauvegarder ses réglages de redirection. Sous **Authentication → URL Configuration**, vérifier l’URL exacte `https://ngpcao-spec.github.io/Home-ai/lamthem/` et l’ajouter seulement si elle est absente. Conserver la Site URL, les entrées existantes et les paramètres Google. Le callback côté Google demeure `https://eaoefvnpqymngiwiwuff.supabase.co/auth/v1/callback`. [Google OAuth](https://supabase.com/docs/guides/auth/social-sign-in/auth-google) · [Redirections Auth](https://supabase.com/docs/guides/auth/redirect-urls)
2. Relire la migration `20261214143205_lamthem_phase_2_profiles.sql` et vérifier l’absence du schéma et des deux fonctions homonymes sur la cible. L’application de ce fichier crée `lamthem.profiles` et `lamthem.private_contacts` avec RLS forcée. Dans le schéma API `public`, elle ajoute uniquement `lamthem_get_profile()` et `lamthem_update_profile(uuid, integer, text, text, text, text, integer)`, exécutables par `authenticated` en mode invoker. Le schéma métier `lamthem` reste hors de la liste des schémas exposés. [Droits des fonctions](https://supabase.com/docs/guides/database/functions) · [RLS](https://supabase.com/docs/guides/database/postgres/row-level-security)
3. Appliquer uniquement cette migration versionnée dans une seule transaction. La création de la clé étrangère exige un verrou `SHARE ROW EXCLUSIVE` sur `auth.users`. Le script le demande en toute fin avec `NOWAIT` et annule la transaction entière en cas de conflit. Vérifier à nouveau l’absence des objets Làm Thêm avant toute nouvelle tentative. La clé étrangère conserve la suppression du profil et du téléphone lorsque le compte Auth est supprimé.
4. Publier par le workflow Pages depuis `main`, conformément à la règle de déploiement existante. À l’activation, le workflow conserve le `BUILD_ID` de HOME AI et vérifie les 120 fichiers publiés avant l’envoi de l’artefact. Pour un lancement manuel qui préserve l’artefact HOME AI courant, garder `preserve_home_ai` activé. L’entrée authentifiée s’appuie sur la clé publique Supabase déjà utilisée par Pages.

## Sessions et données

La session authentifiée utilise `lamthem.auth.v1`. Le banc d’essai utilise `lamthem.sandbox.auth.v1`. Les jetons et profils ne transitent pas par le stockage de démonstration ni par une clé HOME AI. La déconnexion de Làm Thêm demande la portée `local`. Le code restitue l’onglet après OAuth, retire les paramètres d’authentification de l’adresse et restaure un brouillon de demande dans le même onglet uniquement pour son propriétaire. Les champs du profil restent en mémoire pendant une tentative de sauvegarde.

Deux connexions Google au même projet réutilisent l’identité que Supabase rattache au compte. Les comptes existants qui possèdent une identité Google correspondante gardent leur UID. Le lot ne fusionne pas les identités d’e-mails distincts. Le Client et le Prestataire HOME AI utilisent encore la portée globale par défaut en se déconnectant. La révocation des jetons de rafraîchissement peut donc atteindre Làm Thêm pour le même compte. Les clés de stockage sont distinctes au sein d’une origine commune. Un pilote avec une frontière d’origine exige son propre hôte. [Liaison d’identités](https://supabase.com/docs/guides/auth/auth-identity-linking) · [Déconnexion](https://supabase.com/docs/reference/javascript/auth-signout)

L’édition utilise une version du profil pour refuser les sauvegardes périmées. L’UID attendu vérifie aussi qu’un formulaire ouvert sous un compte ne peut pas s’enregistrer après un changement d’identité. Le téléphone reste dans une table privée. Le formulaire demande uniquement la ville et le quartier, ainsi qu’un rayon parmi 1, 3, 5, 10, 15 et 20 km. La complétion indique la présence du nom, de la ville et du quartier. Le téléphone demeure facultatif. Les évaluations, sanctions, privilèges, adresses exactes, coordonnées et données bancaires sont hors de ce modèle.

L’application ne crée aucun Service Worker et n’ouvre aucun abonnement temps réel. Le rafraîchissement du jeton est confié au SDK. L’éditeur lit le profil à son ouverture quand il ne dispose pas déjà de la réponse. Le retour d’une première connexion initialise le profil avec un RPC idempotent. Les fenêtres OAuth utilisent la navigation principale, compatible avec un usage web mobile. Un retour depuis une future PWA installée devra être testé sur appareil physique selon le stockage que partage le navigateur système.

## Retour arrière

Durant la phase locale, compiler sans les options Làm Thêm restaure l’artefact HOME AI standard. Le commit de phase 1 demeure la référence pour la démo validée.

Pour suspendre l’accès en conservant les données, révoquer l’exécution des deux RPC Làm Thêm pour `authenticated`. Un lancement manuel du workflow Pages avec `publish_lamthem` désactivé et `preserve_home_ai` activé retire l’entrée de l’artefact publié. Retirer également l’URL OAuth exacte ajoutée lors de ce lot.

Le fichier `20261214143205_lamthem_phase_2_profiles.down.sql` annule la migration sur une cible vide. Il s’arrête si un profil existe. La dépose de la clé étrangère demande un verrou `ACCESS EXCLUSIVE` sur `auth.users` en fin de transaction et échoue immédiatement si Auth est occupé. Enregistrer tout retour arrière dans l’historique des migrations seulement après réussite du script. Prévoir une sauvegarde protégée et une décision distincte avant toute suppression de données réelles.
