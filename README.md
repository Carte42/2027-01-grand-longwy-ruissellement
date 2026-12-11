# Démonstrateur : suivre l'eau de la parcelle à la rue (rue de la Croisette, Chenières)

Interface de démonstration Carte 42 en réponse à la consultation de **Grand Longwy Agglomération** : *Étude de ruissellement* (M26-17).

**Message.** Nous suivons l'eau de la parcelle jusqu'à la rue, et chaque point de son trajet devient un lieu où agir et dont on peut discuter.

**Cas.** Secteur 2, rue de la Croisette à Chenières : le point bas de la chaussée (la « cuvette » du CCTP, § III.a) et le bassin de 41 ha qui l'alimente.

## Ce que montre l'interface

- Une vue 3D manipulable : relief LiDAR HD au pas de 2 m, parcelles agricoles (RPG 2024) par période de semis, bâti (BD TOPO), axes d'écoulement et bassin de la cuvette.
- Des gouttes animées qui suivent les directions d'écoulement calculées sur le relief.
- Un clic n'importe où : la goutte part de ce point et suit la pente jusqu'à son point bas (longueur, dénivelé, parcelles traversées).
- Une visite guidée en cinq étapes : le territoire, l'enjeu, l'axe, les lieux où agir (source, trajet, arrivée), puis la main rendue au lecteur.

## Lancer

```bash
npm install
npm run dev        # http://localhost:5173
npm run build
```

Les données de `public/data/` sont produites par la chaîne de traitement de `pipeline/` (`01_mnt.py`, `02_ecoulements.py`, `04_scene.py`, `05_lieux.py`). Toutes les sources sont ouvertes : IGN (LiDAR HD, BD TOPO), RPG 2024, nomenclature des codes cultures PAC 2024 (data.gouv.fr).

## Publication

GitHub Pages par le workflow `.github/workflows/pages.yml`. Le domaine personnalisé s'écrit dans `public/CNAME` une fois l'entrée DNS créée.
