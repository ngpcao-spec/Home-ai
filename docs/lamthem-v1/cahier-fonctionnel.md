# Làm Thêm · Cahier fonctionnel V1

Révision du 17 décembre 2026 des règles de localisation, de matching et de départ de `Lam-Them-V1.pdf`. Cette révision remplace les passages correspondants du cahier d’origine.

## Disponibilité et matching

**Sẵn sàng làm việc** enregistre une position GPS ponctuelle avec l’autorisation du travailleur. La position sert de référence jusqu’à l’heure de fin ou l’arrêt manuel. Le système n’actualise pas la position en arrière-plan. Les coordonnées expirées sont exclues de la recherche dès l’expiration et le nettoyage périodique existant les supprime ensuite.

| Mission | Source de disponibilité et de distance |
| --- | --- |
| Immédiate sur une journée | Position GPS enregistrée et disponibilité immédiate valide sur tous les créneaux. |
| Planifiée | Adresse de référence géolocalisée et planning futur. Une exception datée prime sur la règle hebdomadaire. Une journée bloquée est indisponible. |
| Mixte | Premier créneau immédiat aujourd’hui selon l’heure du Vietnam. Les créneaux suivants utilisent le planning et le point de référence. |

La même équipe doit pouvoir effectuer chaque créneau. Un chevauchement avec une mission confirmée écarte le profil. Le matching vérifie l’activité, le rayon ajustable à partir de 5 km, le minimum par activité et les exigences indispensables vérifiables. Le forfait est comparé à sa rémunération horaire individuelle équivalente. Le demandeur conserve les modes automatique, manuel et favoris. Les candidats sont classés par leur seule moyenne d’étoiles comme travailleurs. Un nouveau profil porte la mention **Mới**.

Le demandeur voit une distance approximative à vol d’oiseau. Pour une mission mixte, chaque référence doit être dans le rayon applicable. La plus grande des deux distances est affichée. En cas de position nécessaire manquante, l’application explique le blocage. L’éligibilité indique une compatibilité horaire et géographique. L’heure d’arrivée dépend du trajet réel.

Les règles d’itinéraire, de temps de trajet, de marge ou de fenêtre de départ sont abandonnées pour le matching V1. La compatibilité routière entre missions est reportée hors de ce filtrage.

## Départ d’une mission acceptée · phase de gestion des missions

Après acceptation, **Tôi bắt đầu đi** enregistre l’heure de départ sur le serveur et crée une notification privée. Le travailleur peut ensuite autoriser une lecture GPS ponctuelle. Le serveur utilise ce point et les coordonnées enregistrées du lieu de mission. Il applique Haversine avec un rayon terrestre de 6 371 km, un coefficient initial de 1,3 et une vitesse moyenne initiale de 25 km/h. L’heure d’arrivée estimée se calcule à partir de l’heure de départ.

La fiche du demandeur affiche **Đang trên đường**, l’heure de départ, la durée indicative et l’heure d’arrivée estimée en heure du Vietnam. Les résultats restent lisibles après actualisation ou reconnexion. La mention **Thời gian chỉ mang tính tham khảo.** accompagne le résultat. Les hypothèses peuvent être ajustées côté serveur. Chaque estimation reste attachée aux paramètres utilisés lors de son calcul.

Si la position du travailleur ou de la mission manque, la fiche garde l’heure de départ et indique **Chưa có thời gian đến dự kiến**. Les coordonnées de départ servent au calcul et ne sont ni conservées ni transmises au demandeur. Aucun suivi GPS, carte, relevé périodique, appel à une API externe d’itinéraire ou recalcul automatique.

L’arrivée reste manuelle. Une mission sur plusieurs jours conserve un départ et une arrivée déclarés le premier jour.


## Règlement direct · lot officiel 11

Le demandeur règle directement chaque travailleur, en espèces ou par virement. Après confirmation de la réalisation, il déclare le règlement du montant individuel convenu. Le travailleur confirme la réception ou signale un problème. Les confirmations sont individuelles et le silence garde le paiement en attente. Le QR bancaire est facultatif et le travailleur en autorise le partage pour l’affectation concernée.

Le revenu déclaratif est compté le jour de la confirmation de réception, au mois civil du Vietnam. Un désaccord préserve le montant convenu et l’historique. Les montants partiels et le montant dû en cas d’interruption relèvent d’une décision distincte.

## Évaluations mutuelles · lot officiel 11

Une affectation ouvre une note entière de 1 à 5 étoiles par sens lorsque sa réalisation est confirmée. Le paiement en attente, contesté ou reçu suit son propre parcours. Une mission sur plusieurs jours doit avoir accompli tous ses créneaux. Une interruption confirmée par les deux parties ouvre la note à l’heure de l’accord. Une annulation avant commencement et une invitation non acceptée ne donnent pas accès à l’avis. Les conflits portant sur la réalisation ou sur une interruption non résolue laissent l’avis en attente. Le futur traitement administratif devra horodater la décision qui établit la réalisation ou entérine l’interruption.

Chaque affectation conserve ses propres 48 heures, à partir de l’événement ci-dessus. Les anciennes missions gardent leur échéance historique. Les participants voient les deux notes au second envoi ou l’unique note une fois le délai expiré. Une note publiée contribue uniquement à la moyenne du rôle évalué. **Mới** signifie que le rôle n’a encore aucun avis publié. Le matching utilise seulement la moyenne travailleur et conserve une place pour un nouveau travailleur lorsque la vague automatique le permet.

Les recettes sont identifiées individuellement par référence. Les notes d’une recette autorisée sont visibles uniquement dans son espace privé et restent exclues des indicateurs réels. [Guide des évaluations](../lamthem-phase-13.md)
