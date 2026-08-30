# Courants de marée — Trégastel / Bretagne-Nord

Application web (HTML/CSS/JavaScript **vanilla**, sans framework ni backend) pour
visualiser les **courants de marée** autour de Trégastel (Côtes-d'Armor) à partir
des données officielles du **SHOM**.

- Carte Leaflet centrée sur Trégastel (rayon d'affichage ≈ 50 km).
- Flèches orientées selon le **sens** du courant.
- **Force** rendue par la couleur, la longueur et l'épaisseur des flèches (avec légende).
- Sélecteur d'**heure relative à la marée** : `PM−6h` … `PM` … `PM+6h`
  (slider + boutons précédent/suivant + animation).
- Sélecteur de **coefficient de marée** (20 → 120 ; 45 morte-eau ↔ 95 vive-eau).
- **Date & heure d'horloge** au choix (sélecteur + curseur, ou bouton « Maintenant ») :
  calcule l'heure relative à la PM et le coefficient réels (marées Ifremer/PREVIMER
  via api-maree.fr, clé gardée côté serveur).
- **Graphe de hauteur d'eau à Ploumanac'h** dans le panneau, avec PM/BM et curseur
  suivant l'instant sélectionné.
- **Fond de carte** au choix (Plan OpenStreetMap / **Vue aérienne** Esri) et
  **curseur d'opacité** du fond pour faire ressortir les flèches de courant.
- Mise à jour immédiate de la visualisation.

## Lancer l'application (statique)

Application **100 % statique** (HTML/CSS/JS, aucun backend). Un simple serveur de
fichiers suffit (`fetch` ne fonctionne pas en `file://`) :

```bash
cd courant
python3 -m http.server 8000
```

Puis ouvrir : <http://localhost:8000/>

> Une connexion Internet est requise au premier chargement pour récupérer la
> bibliothèque **Leaflet** et le fond de carte **OpenStreetMap** (CDN), et pour
> interroger les marées (api-maree.fr, CORS ouvert). Les données de courant, elles,
> sont **locales**.

### Clé API (dans le frontend)

Le calcul de marée interroge **api-maree.fr**, qui nécessite une clé gratuite
(inscription sur api-maree.fr). Renseignez-la dans **`js/config.js`** :

```bash
cp js/config.example.js js/config.js
# puis éditez js/config.js et collez votre clé
```

> ⚠️ **La clé est exposée côté navigateur** (choix assumé pour rester 100 %
> statique, sans backend). Sur un site public (GitHub Pages), la clé est donc
> visible de tous. api-maree.fr ne permet pas de restreindre une clé à un domaine ;
> le seul risque connu est l'**abus de quota** (360 requêtes/heure), sans
> facturation. En cas d'abus, régénérez la clé sur api-maree.fr. Sans clé, l'app
> reste utilisable en **mode manuel** (sliders heure + coefficient), sans calcul
> automatique ni graphe.

## Déploiement sur GitHub Pages

L'application est **statique** et n'utilise que des **chemins relatifs** : elle
fonctionne telle quelle sous `https://<utilisateur>.github.io/<repo>/`.

1. Poussez le contenu du dossier `courant/` à la racine d'un dépôt GitHub
   (en incluant `js/config.js` avec votre clé — voir l'avertissement ci-dessus).
2. Dépôt → **Settings → Pages** → *Build and deployment* → **Deploy from a branch**,
   branche `main`, dossier `/ (root)`.
3. Attendez la publication puis ouvrez l'URL indiquée.

Le fichier vide `.nojekyll` (déjà présent) désactive le traitement Jekyll de Pages.
Aucune étape de build n'est nécessaire.

> Note quota : chaque changement de **jour** déclenche quelques requêtes
> api-maree.fr ; le balayage de l'heure n'en déclenche aucune (données du jour en
> cache). Largement sous la limite de 360 req/h pour un usage normal.

## Structure

```
courant/
├── index.html              # page + contrôles
├── style.css               # mise en forme (responsive desktop/mobile)
├── js/
│   ├── app.js              # carte, contrôles, animation
│   ├── model.js            # chargement + échantillonnage des courants
│   ├── renderer.js         # dessin des flèches (canvas) + échelle de couleurs
│   ├── tide.js             # accès marées (appel direct api-maree.fr)
│   ├── tidegraph.js        # courbe de hauteur d'eau (SVG)
│   ├── config.js           # clé api-maree.fr (committé pour Pages ; clé publique)
│   └── config.example.js   # modèle de config.js
├── data/
│   ├── currents_563.json   # données converties (voir ci-dessous)
│   └── tide_ports.json     # point d'extension pour les marées réelles (vide)
├── tools/
│   └── convert_shom.py     # convertisseur des fichiers bruts SHOM → JSON
└── README.md
```

## Données

Source : **SHOM**, « Les courants de marée des côtes de France (Manche/Atlantique) »,
édition 2005 — atlas **563 Bretagne-Nord** (des Héaux-de-Bréhat à la pointe de
Pontusval). Toutes les données sont référencées à la **pleine mer (PM) de Roscoff**.

Le convertisseur agrège les 8 fichiers de la zone 563 (7ILES_LANNION, BATZ, BLOSCON,
BRETAGNE_NORD, MORLAIX, PERROS_GUIREC, ROSCOFF, TREBEURDEN) — **1 914 points**.
Pour chaque point : composantes `u` (vers l'Est) et `v` (vers le Nord), en **nœuds**,
de PM−6h à PM+6h, pour la vive-eau (coef 95) et la morte-eau (coef 45).

### Régénérer le JSON depuis les fichiers SHOM

```bash
python3 tools/convert_shom.py /chemin/vers/CD_COURANTS2D/DONNEES/563 data/currents_563.json
```

### Format d'origine (rappel)

Chaque point occupe 3 lignes : position WGS84 (`sDDMM.mmm` / `sDDDMM.mmm`), puis une
ligne vive-eau et une ligne morte-eau, en dixièmes de nœud, à largeur fixe de 3
caractères, 13 valeurs Est-Ouest, un `*`, 13 valeurs Sud-Nord. Le convertisseur
décode ce format sans rien inventer ; le nombre de points obtenu par fichier est
vérifié contre la documentation SHOM.

## Méthode & interpolations

Seules deux interpolations, **linéaires** et documentées, sont effectuées côté client :

1. **Temps** : entre deux heures entières (slider/animation à pas fin).
2. **Coefficient** : entre morte-eau (45) et vive-eau (95).

Aucune donnée n'est fabriquée. Si le fichier de données est absent ou incompatible,
un message d'erreur explicite est affiché.

## Date & heure d'horloge → marée

Le bloc **« 🕐 Date & heure d'horloge »** convertit **n'importe quel jour et heure**
(pas seulement l'instant présent) en heure relative à la PM de Roscoff **et**
récupère le **coefficient** correspondant, puis positionne les curseurs d'heure et
de coefficient.

- **Sélecteur jour + heure** (`datetime-local`) pour un instant précis.
- **Curseur d'heure de la journée** (00:00 → 24:00) pour *balayer* l'heure en
  continu ; tant qu'on reste dans la période déjà chargée, aucun appel réseau
  supplémentaire n'est fait (les extrema du jour sont mis en cache).
- Bouton **« Maintenant »** pour se caler sur l'instant présent.

Fonctionnement : le frontend appelle **directement**
**[api-maree.fr](https://api-maree.fr)** (CORS ouvert), avec la clé de `js/config.js`.
Source : api-maree.fr (CC BY, composantes **Ifremer / PREVIMER**).

**Port de référence des marées : Ploumanac'h** (port local, PM−X et graphe). L'atlas
de *courants* SHOM 563 étant tabulé sur la **PM de Roscoff** (PM Ploumanac'h ≈
+27 min), un **déphasage nominal de +27 min** (`CURRENT_PHASE_OFFSET_H` dans
`js/app.js`) est appliqué à la lecture des courants pour aligner les flèches sur la
référence Ploumanac'h. C'est une constante ajustable ; le décalage réel varie de
quelques minutes selon la marée.

> Note : le SHOM ne propose pas d'API de marées gratuite et compatible navigateur
> (son service officiel SPM nécessite un abonnement payant et n'autorise pas les
> appels cross-origin). api-maree.fr fournit une prédiction française équivalente,
> coefficient inclus.

### Graphe de hauteur d'eau (Ploumanac'h)

Le panneau affiche la **courbe de hauteur d'eau à Ploumanac'h** pour le jour
sélectionné (pas de 15 min), avec les points **PM/BM** (heure, hauteur, coefficient
sur les PM) et un **curseur vertical** à l'instant choisi qui suit le sélecteur
date/heure. La courbe n'est rechargée qu'au changement de jour ; le balayage de
l'heure ne fait que déplacer le curseur (pas d'appel réseau). Données api-maree.fr
(endpoint `water-levels`, site `ploumanac-h`).

### Extension hors-ligne (facultative)

Pour un usage sans réseau, on peut aussi renseigner des horaires de PM/BM dans
`data/tide_ports.json` et appeler `CurrentModel.clockToRelativeHour(date, tidePorts)`
(voir `js/model.js`).

## Licence des données

Données de courant © SHOM 2005 — se référer aux conditions d'emploi du SHOM
(`CD_COURANTS2D/DOCUMENTATION/NoticeCourants`).
