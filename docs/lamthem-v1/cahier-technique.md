# Làm Thêm · Cahier technique V1

Révision du 17 décembre 2026 des sections de matching et de cycle de mission de `Lam-Them-Technique.pdf` et `TECHNIQUE.md`. Appliquer cette révision avec le [cahier fonctionnel](cahier-fonctionnel.md).

## Matching phase 6

- Le client authentifié appelle `lamthem-match-workers`. L’Edge vérifie la session et appelle une fois le RPC réservé au rôle serveur. PostgreSQL vérifie la propriété de la demande, les créneaux, les disponibilités, les chevauchements, l’activité, le tarif et les exigences vérifiées.
- Le temps de référence est `Asia/Ho_Chi_Minh`. Une demande immédiate doit commencer aujourd’hui. Si elle comprend une date ultérieure, seul son premier créneau est immédiat. Les autres créneaux suivent le planning et ses exceptions.
- Le filtre géographique calcule une distance géodésique dans PostgreSQL à partir des points nécessaires. Le rayon du demandeur et le rayon du travailleur s’appliquent à chaque point. Le JSON SQL et les pages du navigateur contiennent uniquement la distance arrondie à 500 m. Les coordonnées et les adresses personnelles restent dans le schéma privé.
- Une position de mission manquante bloque la recherche. Un point requis absent chez un travailleur est compté séparément des profils compatibles. Le navigateur reçoit une page de candidats et des compteurs.
- Le matching ne charge aucun client de routage et n’exige aucun secret AWS. Les anciens calculs de marge, de départ, de temps de trajet et de matrice sont abandonnés pour la phase 6. Le composant Amazon Location antérieur reste hors du graphe d’importation de l’Edge.
- Le nettoyage GPS existant continue toutes les cinq minutes, avec un maximum de 500 positions expirées par passage. La disponibilité immédiate propre au travailleur ne demande aucun suivi récurrent.

## Gestion des missions · départ

Après une acceptation vérifiée, **Tôi bắt đầu đi** enregistre l’événement métier. Si le travailleur consent au GPS et qu’une tentative est disponible, le serveur utilise Google Maps Routes API `Compute Routes` en mode `TWO_WHEELER`. L’affectation et le compteur des tentatives du mois au Vietnam sont mis à jour dans une même transaction courte. Le plafond est configurable côté serveur, à 1 000 par défaut. Le matching, le classement, les invitations et les acceptations restent indépendants des itinéraires.

Le serveur envoie uniquement le point courant et la destination de l’affectation confirmée. La fiche ouverte du demandeur reçoit une diffusion privée, sans conservation ni rejeu. Les coordonnées, la distance, la durée et l’heure estimée ne vont ni en base ni dans les journaux ni dans le stockage du navigateur. Les événements de départ et d’arrivée, l’état du calcul et le compteur restent disponibles. Le mode sans estimation conserve le départ en cas de GPS refusé, de quota atteint ou de service indisponible. L’application ne fait aucun suivi, recalcul ou affichage sur carte. [Configuration et conditions de la phase 9](../lamthem-phase-9.md#estimation-du-trajet).

## Critères de validation

| Contrôle | Critère |
| --- | --- |
| Immédiat et expiration | Un point valide et un créneau intégralement couvert donnent une distance. Une disponibilité expirée est exclue sans attendre Cron. |
| Planifié et mixte | Le planning et ses exceptions couvrent tous les créneaux planifiés. La partie immédiate utilise le GPS et chaque point requis respecte le rayon. |
| Conflits | Une réservation qui chevauche un créneau exclut le travailleur. Une réservation adjacente est compatible. |
| Données et modes | Tarif horaire et forfait exacts. Tri par étoiles et départage technique stable. **Mới**, sélection automatique ou manuelle et favoris privés. |
| Données absentes et confidentialité | Position manquante et résultat vide visibles. Seules les données d’affichage et la distance approximative sortent du serveur. Un compte tiers est refusé. |
| Dépendances et performances | Une requête SQL de matching, zéro appel de routage et zéro appel OpenAI. Mesures locales sur 30, 100, 1 000 et 10 000 profils fictifs. |
| Départ | Une tentative au plus par départ, plafond atomique, affichage privé immédiat et aucune estimation conservée. Départ utilisable sans GPS ni fournisseur et arrivée manuelle. |
| Publication | Migration et fonction uniquement pour Làm Thêm, artefact HOME AI inchangé vérifié par `PRESERVE_HOME_AI` et recette sur un compte autorisé. |
