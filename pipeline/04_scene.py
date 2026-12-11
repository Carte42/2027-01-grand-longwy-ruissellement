"""Données de l'interface 3D : zone de la rue de la Croisette (secteur 2, Chenières).

Exutoire : point bas de la rue de la Croisette (cuvette décrite au CCTP § III.a, secteur 2).
Le bassin, les axes et les directions d'écoulement viennent de 02_ecoulements.py (LiDAR HD 2 m,
D8). Couches : RPG 2024, BD TOPO (bâti, routes, communes). Toutes ouvertes.

Sorties dans ../public/data/ :
  relief.bin    Uint16, altitude en cm au-dessus de zmin, ligne par ligne du nord au sud
  dir.bin       Uint8, direction D8 (codes pysheds : 64 N, 128 NE, 1 E, 2 SE, 4 S, 8 SO, 16 O, 32 NO)
  parcelle.bin  Uint16, indice de parcelle (0 = hors parcelle)
  ombrage.png   ombrage du relief
  scene.json    métadonnées, bassin, axes, bâti, rues, parcelles, territoire
"""
import json
from collections import deque
import numpy as np, rasterio, geopandas as gpd
from scipy import ndimage
from rasterio import features
from rasterio.windows import from_bounds
from affine import Affine
from shapely.geometry import shape, Point, box
from shapely.ops import unary_union
from PIL import Image
from common import TRAVAIL, PUBLIC, telecharger

X0, Y0, X1, Y1 = 899200, 6933900, 900700, 6935700
EXUTOIRE = (900063, 6934859)
BOITE = box(X0, Y0, X1, Y1)
D8 = {64: (-1, 0), 128: (-1, 1), 1: (0, 1), 2: (1, 1), 4: (1, 0), 8: (1, -1), 16: (0, -1), 32: (-1, -1)}

# Libellés : nomenclature des codes cultures PAC 2024 (data.gouv.fr, « Codes cultures PAC », n-cultures-2024.ods).
# Groupes : période de semis, qui règle la couverture du sol à la fin du printemps (hiver, printemps, herbe).
CULTURES = {
    "BTH": ("Blé tendre d'hiver", "hiver"), "ORH": ("Orge d'hiver", "hiver"), "CZH": ("Colza d'hiver", "hiver"),
    "ORP": ("Orge de printemps", "printemps"), "MIS": ("Maïs (hors maïs doux)", "printemps"),
    "TRN": ("Tournesol", "printemps"), "PPR": ("Pois protéagineux de printemps (alimentation animale)", "printemps"),
    "PPH": ("Prairie de 6 ans et plus (couvert herbacé)", "herbe"),
    "PTR": ("Prairie temporaire de 5 ans ou moins et autre mélange avec graminées", "herbe"),
    "MLG": ("Mélange de légumineuses prépondérantes et de graminées fourragères de 5 ans ou moins", "herbe"),
    "TRE": ("Trèfle", "herbe"), "JAC": ("Jachère (terre arable)", "herbe"),
}

m = json.load(open(TRAVAIL / "ouest_meta.json")); p = m["pas"]
fdir_all = np.load(TRAVAIL / "ouest_dir.npy"); acc_all = np.load(TRAVAIL / "ouest_acc.npy")

# --- bassin de la cuvette, sur la grille complète
R, C = int((m["y0"] - EXUTOIRE[1]) / p), int((EXUTOIRE[0] - m["x0"]) / p)
w = acc_all[R - 6:R + 7, C - 6:C + 7]; i, j = divmod(int(np.argmax(w)), w.shape[1]); R, C = R - 6 + i, C - 6 + j
H, W = fdir_all.shape; vu = np.zeros(fdir_all.shape, bool); vu[R, C] = True; q = deque([(R, C)])
while q:
    i, j = q.popleft()
    for code, (di, dj) in D8.items():
        a, b = i - di, j - dj
        if 0 <= a < H and 0 <= b < W and not vu[a, b] and fdir_all[a, b] == code:
            vu[a, b] = True; q.append((a, b))

# --- fenêtre
c0, r0 = int((X0 - m["x0"]) / p), int((m["y0"] - Y1) / p)
nx, ny = int((X1 - X0) / p), int((Y1 - Y0) / p)
sl = (slice(r0, r0 + ny), slice(c0, c0 + nx))
fdir, acc, bassin = fdir_all[sl], acc_all[sl] * p * p, vu[sl]
assert bassin.sum() == vu.sum(), "le bassin déborde de la fenêtre"
with rasterio.open(TRAVAIL / "mnt_ouest.tif") as d:
    z = d.read(1, window=from_bounds(X0, Y0, X1, Y1, d.transform)).astype("float64")[:ny, :nx]
bad = np.isnan(z) | (z < 150)
if bad.any():
    z = z[tuple(ndimage.distance_transform_edt(bad, return_distances=False, return_indices=True))]
zmin = float(np.floor(z.min()))
tr = Affine(p, 0, X0, 0, -p, Y1)
ex_local = ((C - c0 + .5) * p, (R - r0 + .5) * p)          # x vers l'est, y vers le sud, en m depuis le coin NO
def loc(x, y): return [round(x - X0, 1), round(Y1 - y, 1)]
def zat(xl, yl):
    i, j = min(int(yl / p), ny - 1), min(int(xl / p), nx - 1); return float(z[i, j])

(np.round((z - zmin) * 100)).astype("<u2").tofile(PUBLIC / "relief.bin")
fdir.astype("u1").tofile(PUBLIC / "dir.bin")

# --- ombrage
dy, dx = np.gradient(z, p); az, alt = np.radians(315), np.radians(40)
sl_ = np.pi / 2 - np.arctan(np.hypot(dx, dy) * 2.5); asp = np.arctan2(-dx, dy)
hs = np.sin(alt) * np.sin(sl_) + np.cos(alt) * np.cos(sl_) * np.cos(az - asp)
Image.fromarray((np.clip(hs, 0, 1) * 255).astype("u1")).save(PUBLIC / "ombrage.png")

# --- bassin : contour
poly = unary_union([shape(g) for g, v in features.shapes(bassin.astype("u1"), mask=bassin, transform=tr)])
poly = max(poly.geoms, key=lambda g: g.area) if poly.geom_type == "MultiPolygon" else poly
contour = [loc(x, y) for x, y in poly.exterior.simplify(2).coords]

# --- axes : mailles drainant 0,5 ha ou plus, chaînées de l'amont vers l'aval
seuil = 5e3
axe = acc >= seuil
aval = {}
for i, j in zip(*np.nonzero(axe)):
    d = fdir[i, j]
    if d in D8:
        a, b = i + D8[d][0], j + D8[d][1]
        if 0 <= a < ny and 0 <= b < nx and axe[a, b]: aval[(i, j)] = (a, b)
amont_n = {}
for k, v in aval.items(): amont_n[v] = amont_n.get(v, 0) + 1
tetes = [k for k in zip(*np.nonzero(axe)) if amont_n.get(k, 0) != 1]
vus, lignes = set(), []
for t in tetes:
    if t in vus and amont_n.get(t, 0) == 1: continue
    ch = [t]; cur = t
    while cur in aval:
        nxt = aval[cur]; ch.append(nxt)
        if amont_n.get(nxt, 0) != 1: break
        cur = nxt
    for c in ch[:-1]: vus.add(c)
    if len(ch) < 2: continue
    pts = [[round((j + .5) * p, 1), round((i + .5) * p, 1), round(float(acc[i, j]) / 1e4, 2)] for i, j in ch]
    lignes.append({"b": bool(all(bassin[i, j] for i, j in ch[:-1])), "p": pts})
print("axes", len(lignes), "dont bassin", sum(l["b"] for l in lignes))

# --- parcelles
rpg = telecharger("rpg", (X0, Y0, X1, Y1)).reset_index(drop=True)
pid = features.rasterize([(g, k + 1) for k, g in enumerate(rpg.geometry)], out_shape=(ny, nx), transform=tr, dtype="uint16")
pid.astype("<u2").tofile(PUBLIC / "parcelle.bin")
parcelles = []
for k, r in rpg.iterrows():
    msk = pid == k + 1
    if not msk.any(): continue
    lib, grp = CULTURES.get(r.code_cultu, (r.code_cultu, "autre"))
    parcelles.append({"id": k + 1, "code": r.code_cultu, "culture": lib, "groupe": grp,
                      "ha": round(float(r.geometry.area) / 1e4, 2),
                      "ha_bassin": round(float((msk & bassin).sum()) * p * p / 1e4, 2),
                      "contour": [loc(x, y) for x, y in (r.geometry if r.geometry.geom_type == "Polygon" else max(r.geometry.geoms, key=lambda g: g.area)).exterior.simplify(1).coords]})
inconnus = sorted({q["code"] for q in parcelles if q["groupe"] == "autre"}); print("codes sans libellé :", inconnus)

# --- bâti
bat = telecharger("batiments", (X0, Y0, X1, Y1))
rt = telecharger("routes", (X0, Y0, X1, Y1))
cr = rt[rt["nom_voie_ban_gauche"].astype(str).str.contains("Croisette") | rt["nom_voie_ban_droite"].astype(str).str.contains("Croisette")]
cr_nord = unary_union(cr.geometry)
batis = []
for _, b in bat.iterrows():
    g = b.geometry; g = max(g.geoms, key=lambda x: x.area) if g.geom_type == "MultiPolygon" else g
    xs = [loc(x, y) for x, y in g.exterior.simplify(.5).coords]
    if any(not (0 <= a <= nx * p and 0 <= c <= ny * p) for a, c in xs): continue
    zb = min(zat(a, c) for a, c in xs)
    h = float(b.hauteur) if b.hauteur == b.hauteur and b.hauteur else 5.0
    batis.append({"c": xs, "z": round(zb - zmin, 2), "h": round(h, 1), "e": bool(g.distance(cr_nord) < 30 and g.distance(Point(EXUTOIRE)) < 160)})
print("bâtiments", len(batis), "exposés", sum(b["e"] for b in batis))

def lignes_loc(geom):
    gs = geom.geoms if hasattr(geom, "geoms") else [geom]
    return [[loc(x, y) for x, y in g.coords] for g in gs if g.length > 0]
routes = [{"n": str(r.nom_voie_ban_gauche) if r.nom_voie_ban_gauche else "", "imp": str(r.importance), "l": l}
          for _, r in rt.iterrows() for l in lignes_loc(r.geometry.intersection(BOITE))]

# --- territoire (encart de l'étape 1)
com = telecharger("communes", (885000, 6918000, 912000, 6948000))
com = com[com.codes_siren_des_epci.astype(str).str.contains("245400262")]
tb = com.total_bounds
communes = [{"n": r.nom_officiel, "c": [[round(x), round(y)] for x, y in (r.geometry if r.geometry.geom_type == "Polygon" else max(r.geometry.geoms, key=lambda g: g.area)).exterior.simplify(60).coords]} for _, r in com.iterrows()]
secteurs = [[1, 896800, 6934000], [2, 900063, 6934859], [3, 900400, 6942300], [4, 904220, 6937250],
            [5, 895600, 6935300], [6, 902450, 6939000], [7, 894230, 6941000], [8, 906400, 6926800]]

stats = {"bassin_ha": round(float(bassin.sum()) * p * p / 1e4, 1),
         "agricole_ha": round(sum(q["ha_bassin"] for q in parcelles), 1),
         "denivele_m": round(float(z[bassin].max() - z[bassin].min()), 1),
         "z_haut": round(float(z[bassin].max()), 1), "z_cuvette": round(float(z[bassin].min()), 1),
         "nb_parcelles": sum(1 for q in parcelles if q["ha_bassin"] >= .05),
         "batiments_exposes": sum(b["e"] for b in batis)}
print(stats)
json.dump({"meta": {"x0": X0, "y1": Y1, "pas": p, "nx": nx, "ny": ny, "zmin": zmin},
           "exutoire": [round(ex_local[0], 1), round(ex_local[1], 1), round(zat(*ex_local) - zmin, 2)],
           "bassin": contour, "axes": lignes, "parcelles": parcelles, "batiments": batis, "routes": routes,
           "croisette": lignes_loc(unary_union(cr.geometry)), "stats": stats,
           "territoire": {"bbox": [round(v) for v in tb], "communes": communes, "secteurs": secteurs}},
          open(PUBLIC / "scene.json", "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
print("scene.json", round((PUBLIC / "scene.json").stat().st_size / 1e6, 2), "Mo")
