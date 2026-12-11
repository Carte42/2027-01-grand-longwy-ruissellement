"""MNT LiDAR HD (IGN, Licence Ouverte 2.0) au pas de 2 m sur une fenêtre autour de la rue de la Croisette.

La fenêtre déborde largement le bassin : les directions d'écoulement sont calculées sans effet de bord.

Service WMS-R de la Géoplateforme, format BIL 32 bits, tuiles de 1 500 px. Les trous éventuels du
LiDAR HD sont comblés par le RGE ALTI (ELEVATION.ELEVATIONGRIDCOVERAGE.HIGHRES), même service.
Sortie : travail/mnt_<zone>.tif (Lambert-93).
"""
import numpy as np, requests, rasterio
from rasterio.transform import from_origin
from common import TRAVAIL, AGENT, WMS

PAS = 2.0
TUILE = 1000
ZONES = {  # xmin, ymin, xmax, ymax (Lambert-93)
    "ouest": (891000, 6930000, 903000, 6939000),
}
COUCHES = ["IGNF_LIDAR-HD_MNT_ELEVATION.ELEVATIONGRIDCOVERAGE.LAMB93",
           "ELEVATION.ELEVATIONGRIDCOVERAGE.HIGHRES"]

def tuile(couche, x0, y0, x1, y1):
    w, h = int(round((x1 - x0) / PAS)), int(round((y1 - y0) / PAS))
    p = {"SERVICE": "WMS", "VERSION": "1.3.0", "REQUEST": "GetMap", "LAYERS": couche, "STYLES": "",
         "CRS": "EPSG:2154", "BBOX": f"{x0},{y0},{x1},{y1}", "WIDTH": w, "HEIGHT": h,
         "FORMAT": "image/x-bil;bits=32"}
    import time
    for essai in range(6):
        try:
            r = requests.get(WMS, params=p, headers=AGENT, timeout=300)
            if r.ok and len(r.content) == w * h * 4:
                return np.frombuffer(r.content, "<f4").reshape(h, w)
        except requests.exceptions.RequestException as e:
            print("  reprise", essai, type(e).__name__)
        time.sleep(3 * (essai + 1))
    raise RuntimeError(f"{couche} {x0},{y0}: échec après 6 essais")

for nom, (X0, Y0, X1, Y1) in ZONES.items():
    sortie = TRAVAIL / f"mnt_{nom}.tif"
    if sortie.exists():
        print(nom, "en cache"); continue
    W, H = int((X1 - X0) / PAS), int((Y1 - Y0) / PAS)
    z = np.full((H, W), np.nan, "f4")
    step = TUILE * PAS
    for y1 in np.arange(Y1, Y0, -step):
        for x0 in np.arange(X0, X1, step):
            x1, y0 = min(x0 + step, X1), max(y1 - step, Y0)
            r0, c0 = int((Y1 - y1) / PAS), int((x0 - X0) / PAS)
            a = tuile(COUCHES[0], x0, y0, x1, y1).astype("f4").copy()
            a[(a < -100) | (a > 2000)] = np.nan
            if np.isnan(a).any():
                b = tuile(COUCHES[1], x0, y0, x1, y1)
                a[np.isnan(a)] = b[np.isnan(a)]
            z[r0:r0 + a.shape[0], c0:c0 + a.shape[1]] = a
    print(nom, W, H, "trous restants :", int(np.isnan(z).sum()), "alt", np.nanmin(z), np.nanmax(z))
    with rasterio.open(sortie, "w", driver="GTiff", width=W, height=H, count=1, dtype="float32",
                       crs="EPSG:2154", transform=from_origin(X0, Y1, PAS, PAS), nodata=np.nan,
                       compress="deflate", predictor=3, tiled=True) as d:
        d.write(z, 1)
