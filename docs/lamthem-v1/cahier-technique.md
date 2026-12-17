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

**Tôi bắt đầu đi** enregistre le temps serveur et l’événement privé en premier. Avec une position autorisée, `lamthem_estimate_departure_eta` vérifie l’affectation et la version confirmée du lieu de mission. Le verrou de l’affectation garantit une seule estimation définitive par départ. Un départ enregistré reste valide si le GPS est refusé, indisponible ou sans destination exploitable.

Haversine utilise le rayon de **6 371 km**. La durée est `arrondi(distance_à_vol_d_oiseau × coefficient / vitesse_km_h × 60)`. La durée vaut zéro pour deux points identiques et au minimum une minute pour une distance positive. Les valeurs initiales sont **1,3** et **25 km/h**. La base conserve l’état, la durée, l’heure estimée d’arrivée et les paramètres appliqués. Les paramètres côté serveur s’appliquent uniquement aux prochains calculs. Les vues privées de la mission exposent aux participants l’heure de départ, la durée et l’ETA en heure du Vietnam.

Les coordonnées reçues restent des entrées éphémères du RPC. La fiche ne transmet pas ces points au demandeur. Le calcul n’appelle aucun fournisseur externe et ne dépend d’aucun quota. Il ne s’exécute ni pendant le matching, ni après un rechargement, ni pendant l’acceptation ou l’arrivée manuelle. [Réglages et retour arrière](../lamthem-phase-9.md#estimation-du-trajet).

## Critères de validation

| Contrôle | Critère |
| --- | --- |
| Immédiat et expiration | Un point valide et un créneau intégralement couvert donnent une distance. Une disponibilité expirée est exclue sans attendre Cron. |
| Planifié et mixte | Le planning et ses exceptions couvrent tous les créneaux planifiés. La partie immédiate utilise le GPS et chaque point requis respecte le rayon. |
| Conflits | Une réservation qui chevauche un créneau exclut le travailleur. Une réservation adjacente est compatible. |
| Données et modes | Tarif horaire et forfait exacts. Tri par étoiles et départage technique stable. **Mới**, sélection automatique ou manuelle et favoris privés. |
| Données absentes et confidentialité | Position manquante et résultat vide visibles. Seules les données d’affichage et la distance approximative sortent du serveur. Un compte tiers est refusé. |
| Dépendances et performances | Une requête SQL de matching, zéro appel de routage et zéro appel OpenAI. Mesures locales sur 30, 100, 1 000 et 10 000 profils fictifs. |
| Départ | Calcul interne unique, minutes et heure d’arrivée conservées, contrôle des comptes, départ possible sans GPS, arrivée manuelle. Zéro appel externe et zéro coût d’API. |
| Publication | Migration et fonction uniquement pour Làm Thêm, artefact HOME AI inchangé vérifié par `PRESERVE_HOME_AI` et recette sur un compte autorisé. |


## Règlement direct · lot officiel 11

Une ligne par affectation référence le montant figé dans les conditions du recrutement. Les écritures sérialisées concernent la déclaration, la réception et le signalement. Les notifications privées sont enregistrées dans la transaction. Les revenus sont agrégés à la lecture à partir des seules réceptions confirmées. Le QR facultatif est servi depuis un bucket Làm Thêm privé après contrôle de consentement pour chaque consultation. [Guide de règlement](../lamthem-phase-12.md)

## Évaluations mutuelles · lot officiel 11

L’ouverture dérive de la réalisation confirmée après le dernier créneau ou de l’interruption entérinée. Une contestation de la réalisation sans résolution garde l’état en attente. Les états de paiement ne participent pas au calcul de l’échéance. Une future décision administrative devra fournir un événement de résolution fiable et horodaté.

La table privée `lamthem.reviews` utilise une contrainte d’unicité par affectation et auteur ainsi que par affectation et rôle. `lamthem.submit_review` vérifie le participant, verrouille l’affectation et valide l’échéance avant insertion. Une note seule porte une date de publication à 48 heures. Le second envoi ramène les deux dates au même horodatage de transaction. Les RPC de lecture, le centre de notifications et la source des moyennes appliquent le seuil serveur. Aucun envoi automatique n’est déclenché par cette échéance.

Le matching lit les moyennes publiées en tant que travailleur et préserve le départage neutre. Le profil sépare les deux rôles et leurs compteurs. `lamthem.review_recipe_jobs` et le registre hérité mettent à part les missions certifiées. Une invitation de recette autorisée marque durablement ses notes lors de leur insertion, ce qui les exclut aussi du classement. [Migrations et retour arrière](../lamthem-phase-13.md)
