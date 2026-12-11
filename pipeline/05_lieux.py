"""Axe principal du bassin et trois lieux le long de l'axe (source, bord de champ, entrée sur la voirie).

L'axe principal se remonte depuis l'exutoire en suivant, à chaque maille, l'amont qui draine le plus.
- voirie : première maille de l'axe à moins de 4 m d'un tronçon de route (l'eau quitte les champs) ;
- source : parcelles de l'amont de ce point, surface par groupe de culture, repère sur la plus grande ;
- convergence : maille de l'axe, en champ et en amont de la voirie, où la surface drainée augmente le plus.
Écrit « axe » et « lieux » dans ../public/data/scene.json.
"""
import json, numpy as np
from shapely.geometry import LineString, Point
from shapely.ops import unary_union
from pathlib import Path
D = Path(__file__).resolve().parent.parent / "public" / "data"
s = json.load(open(D / "scene.json", encoding="utf-8")); M = s["meta"]; nx, ny, p = M["nx"], M["ny"], M["pas"]
z = np.fromfile(D / "relief.bin", "<u2").reshape(ny, nx) / 100
d = np.fromfile(D / "dir.bin", "u1").reshape(ny, nx); pid = np.fromfile(D / "parcelle.bin", "<u2").reshape(ny, nx)
D8 = {64: (-1, 0), 128: (-1, 1), 1: (0, 1), 2: (1, 1), 4: (1, 0), 8: (1, -1), 16: (0, -1), 32: (-1, -1)}
acc = np.ones((ny, nx)); indeg = np.zeros((ny, nx), int); down = {}
for i, j in zip(*np.nonzero(np.isin(d, list(D8)))):
    a, b = i + D8[d[i, j]][0], j + D8[d[i, j]][1]
    if 0 <= a < ny and 0 <= b < nx: down[(i, j)] = (a, b); indeg[a, b] += 1
from collections import deque
q = deque(zip(*np.nonzero(indeg == 0)))
while q:
    k = q.popleft()
    if k in down:
        n = down[k]; acc[n] += acc[k]; indeg[n] -= 1
        if indeg[n] == 0: q.append(n)
R, C = int(s["exutoire"][1] / p), int(s["exutoire"][0] / p)
path = [(R, C)]
while True:
    i, j = path[-1]; best = None
    for c, (di, dj) in D8.items():
        a, b = i - di, j - dj
        if 0 <= a < ny and 0 <= b < nx and d[a, b] == c and (best is None or acc[a, b] > acc[best]): best = (a, b)
    if best is None or acc[best] < 2: break
    path.append(best)
path = path[::-1]
xy = [((j + .5) * p, (i + .5) * p) for i, j in path]
L = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(np.array(xy), axis=0).T))])
ha = [acc[k] * p * p / 1e4 for k in path]
par = {q["id"]: q for q in s["parcelles"]}
grp = [par.get(int(pid[k]), {}).get("groupe") for k in path]
routes = unary_union([LineString(r["l"]) for r in s["routes"] if len(r["l"]) > 1])
k_voie = next(k for k in range(len(path)) if grp[k] is None and ha[k] > 5 and routes.distance(Point(xy[k])) < 4)
saut = [(ha[k + 1] - ha[k], k + 1) for k in range(k_voie - 1) if grp[k + 1]]
k_conv = max(saut)[1]
# amont du point de voirie
Rv, Cv = path[k_voie]; up = np.zeros((ny, nx), bool); up[Rv, Cv] = True; q = deque([(Rv, Cv)])
while q:
    i, j = q.popleft()
    for c, (di, dj) in D8.items():
        a, b = i - di, j - dj
        if 0 <= a < ny and 0 <= b < nx and not up[a, b] and d[a, b] == c: up[a, b] = True; q.append((a, b))
compo, cult = {}, {}
for q_ in s["parcelles"]:
    h = float(((pid == q_["id"]) & up).sum()) * p * p / 1e4
    if h >= .05:
        compo[q_["groupe"]] = compo.get(q_["groupe"], 0) + h; cult[q_["id"]] = h
top = max(cult, key=cult.get); ys, xs = np.nonzero((pid == top) & up)
def lieu(k, cle):
    i, j = path[k]; q_ = par.get(int(pid[i, j]), {})
    return {"cle": cle, "x": round(xy[k][0], 1), "y": round(xy[k][1], 1), "z": round(float(z[i, j]), 2),
            "ha": round(ha[k], 1), "dist_cuvette_m": round(float(L[-1] - L[k])), "culture": q_.get("culture"), "parcelle": q_.get("id")}
src = {"cle": "source", "x": round(float(xs.mean() + .5) * p, 1), "y": round(float(ys.mean() + .5) * p, 1),
       "z": round(float(z[int(ys.mean()), int(xs.mean())]), 2), "ha_amont": round(float(up.sum()) * p * p / 1e4, 1),
       "groupes_ha": {g: round(v, 1) for g, v in compo.items()},
       "parcelles": sorted([{"id": i_, "ha": round(h, 1), "culture": par[i_]["culture"]} for i_, h in cult.items()], key=lambda r: -r["ha"])}
conv = lieu(k_conv, "convergence"); conv["ha_avant"] = round(ha[k_conv - 1], 1)
from rasterio import features
from affine import Affine
from shapely.geometry import shape
g_up = unary_union([shape(g) for g, v in features.shapes(up.astype("u1"), mask=up, transform=Affine(p, 0, 0, 0, p, 0))])
g_up = max(g_up.geoms, key=lambda g: g.area) if g_up.geom_type == "MultiPolygon" else g_up
src["contour_amont"] = [[round(x, 1), round(y, 1)] for x, y in g_up.exterior.simplify(2).coords]
lieux = [src, conv, lieu(k_voie, "voirie")]
s["axe"] = {"p": [[round(x, 1), round(y, 1), round(h, 2)] for (x, y), h in zip(xy, ha)][::2] + [[round(xy[-1][0], 1), round(xy[-1][1], 1), round(ha[-1], 2)]],
            "longueur_m": round(float(L[-1])), "denivele_m": round(float(z[path[0]] - z[path[-1]]), 1)}
s["lieux"] = lieux
for l in lieux: print(l)
print(s["axe"]["longueur_m"], s["axe"]["denivele_m"])
json.dump(s, open(D / "scene.json", "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
