"""Conditionnement du MNT, directions et accumulation d'écoulement (D8) par fenêtre.

1. Le réseau hydrographique de la BD TOPO est gravé de 10 m : l'eau franchit les remblais là où
   un cours d'eau ou un fossé cartographié passe sous une route (buse).
2. Les dépressions sont comblées et les zones plates résolues (pysheds), puis D8.
Sortie : travail/<zone>_dir.npy, _acc.npy, _fill.npy, _meta.json
"""
import json
import numpy as np, rasterio
from scipy import ndimage
if not hasattr(np, 'in1d'):
    np.in1d = np.isin            # pysheds 0.5 et NumPy 2
from rasterio import features
from pysheds.grid import Grid
from common import TRAVAIL, telecharger

DIRMAP = (64, 128, 1, 2, 4, 8, 16, 32)
for f in sorted(TRAVAIL.glob("mnt_*.tif")):
    zone = f.stem[4:]
    if (TRAVAIL / f"{zone}_acc.npy").exists():
        print(zone, "en cache"); continue
    with rasterio.open(f) as d:
        z = d.read(1); tr = d.transform; b = d.bounds
    # quelques dizaines de pixels aberrants (artefacts du LiDAR, < 150 m) : valeur du plus proche voisin valide
    bad = np.isnan(z) | (z < 150)
    if bad.any():
        idx = ndimage.distance_transform_edt(bad, return_distances=False, return_indices=True)
        z = z[tuple(idx)]
    hydro = telecharger("troncons", (b.left, b.bottom, b.right, b.top))
    grave = features.rasterize([(g, 1) for g in hydro.geometry if g is not None],
                               out_shape=z.shape, transform=tr, all_touched=True).astype(bool)
    zc = z.copy(); zc[grave] -= 10.0
    grid = Grid.from_raster(str(f))
    dem = grid.read_raster(str(f)); dem[:] = zc
    pit = grid.fill_pits(dem); flood = grid.fill_depressions(pit); flat = grid.resolve_flats(flood)
    fdir = grid.flowdir(flat, dirmap=DIRMAP)
    acc = grid.accumulation(fdir, dirmap=DIRMAP)
    np.save(TRAVAIL / f"{zone}_dir.npy", np.asarray(fdir).astype("int16"))
    np.save(TRAVAIL / f"{zone}_acc.npy", np.asarray(acc).astype("float32"))
    np.save(TRAVAIL / f"{zone}_fill.npy", np.asarray(flood).astype("float32"))
    json.dump({"x0": tr.c, "y0": tr.f, "pas": tr.a, "shape": list(z.shape)},
              open(TRAVAIL / f"{zone}_meta.json", "w"))
    print(zone, "ok, acc max (km²) :", float(np.max(acc)) * tr.a ** 2 / 1e6)
