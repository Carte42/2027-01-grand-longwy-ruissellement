// Interface 3D : rue de la Croisette (Chenières), secteur 2 du Grand Longwy.
// Relief LiDAR HD 2 m, directions d'écoulement D8, parcelles RPG 2024, bâti BD TOPO (voir pipeline/).
import * as THREE from 'three'
import { MapControls } from 'three/examples/jsm/controls/MapControls.js'
import { CSS2DRenderer, CSS2DObject } from 'three/examples/jsm/renderers/CSS2DRenderer.js'
import { Line2 } from 'three/examples/jsm/lines/Line2.js'
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js'
import { LineGeometry } from 'three/examples/jsm/lines/LineGeometry.js'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { ETAPES } from './etapes.js'

const EX = 2            // exagération verticale du relief
const COUL = { hiver: '#e3cf98', printemps: '#d2a07a', herbe: '#a9c79a' }
const LIB_GROUPE = { hiver: "Cultures d'hiver", printemps: 'Cultures de printemps', herbe: 'Prairies et couverts herbacés' }
const D8 = { 64: [-1, 0], 128: [-1, 1], 1: [0, 1], 2: [1, 1], 4: [1, 0], 8: [1, -1], 16: [0, -1], 32: [-1, -1] }

const charger = async (f, type) => { const r = await fetch(`./data/${f}`); return type === 'json' ? r.json() : r.arrayBuffer() }
const chargerImage = f => new Promise(ok => { const i = new Image(); i.onload = () => ok(i); i.src = `./data/${f}` })

const [S, bufZ, bufD, bufP, ombrage] = await Promise.all([
  charger('scene.json', 'json'), charger('relief.bin'), charger('dir.bin'), charger('parcelle.bin'), chargerImage('ombrage.png')])
const { nx, ny, pas } = S.meta
const W = nx * pas, H = ny * pas
const Z = new Uint16Array(bufZ), DIR = new Uint8Array(bufD), PID = new Uint16Array(bufP)
const PARC = Object.fromEntries(S.parcelles.map(p => [p.id, p]))
const hCell = (i, j) => Z[i * nx + j] / 100
function hAt(x, y) {   // altitude relative (m), bilinéaire, coordonnées locales (x est, y sud)
  const fx = Math.min(Math.max(x / pas - .5, 0), nx - 1.001), fy = Math.min(Math.max(y / pas - .5, 0), ny - 1.001)
  const j = Math.floor(fx), i = Math.floor(fy), u = fx - j, v = fy - i
  return (hCell(i, j) * (1 - u) + hCell(i, j + 1) * u) * (1 - v) + (hCell(i + 1, j) * (1 - u) + hCell(i + 1, j + 1) * u) * v
}
const monde = (x, y, dz = 0) => new THREE.Vector3(x - W / 2, hAt(x, y) * EX + dz, y - H / 2)

// --- bassin de la cuvette (mailles qui s'écoulent vers l'exutoire)
const EXI = Math.floor(S.exutoire[1] / pas), EXJ = Math.floor(S.exutoire[0] / pas)
const BASSIN = new Uint8Array(nx * ny)
{
  const pile = [EXI * nx + EXJ]; BASSIN[pile[0]] = 1
  while (pile.length) {
    const k = pile.pop(), i = (k / nx) | 0, j = k % nx
    for (const c in D8) {
      const a = i - D8[c][0], b = j - D8[c][1]
      if (a >= 0 && a < ny && b >= 0 && b < nx && !BASSIN[a * nx + b] && DIR[a * nx + b] == c) { BASSIN[a * nx + b] = 1; pile.push(a * nx + b) }
    }
  }
}
function aval(k) {
  const c = DIR[k]; if (!D8[c]) return -1
  const i = ((k / nx) | 0) + D8[c][0], j = (k % nx) + D8[c][1]
  return i >= 0 && i < ny && j >= 0 && j < nx ? i * nx + j : -1
}

// --- rendu
const conteneur = document.getElementById('scene')
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true })
renderer.setPixelRatio(Math.min(devicePixelRatio, 2)); renderer.setSize(innerWidth, innerHeight)
renderer.setClearColor('#f4f3ef'); conteneur.appendChild(renderer.domElement)
const labels = new CSS2DRenderer(); labels.setSize(innerWidth, innerHeight)
Object.assign(labels.domElement.style, { position: 'absolute', top: 0, left: 0, pointerEvents: 'none' })
conteneur.appendChild(labels.domElement)
const scene = new THREE.Scene()
scene.fog = new THREE.Fog('#f4f3ef', 2600, 6000)
const camera = new THREE.PerspectiveCamera(38, innerWidth / innerHeight, 5, 20000)
const controls = new MapControls(camera, renderer.domElement)
controls.enableDamping = true; controls.maxPolarAngle = Math.PI * .47; controls.minDistance = 60; controls.maxDistance = 4500
scene.add(new THREE.HemisphereLight('#ffffff', '#b9b2a4', 1.6))
const soleil = new THREE.DirectionalLight('#ffffff', 1.6); soleil.position.set(-800, 1200, -600); scene.add(soleil)

// --- terrain : texture composée sur un canevas (ombrage, parcelles, bassin)
const CW = 2 * nx, CH = 2 * ny, kx = CW / W, ky = CH / H
const canevas = document.createElement('canvas'); canevas.width = CW; canevas.height = CH
const ctx = canevas.getContext('2d')
const texture = new THREE.CanvasTexture(canevas); texture.colorSpace = THREE.SRGBColorSpace; texture.anisotropy = 8
const etat = { parcelles: true, axes: true, gouttes: true, bati: true, bassin: true, focus: null, amont: false }
function chemin(pts) { ctx.beginPath(); pts.forEach(([x, y], n) => n ? ctx.lineTo(x * kx, y * ky) : ctx.moveTo(x * kx, y * ky)); ctx.closePath() }
function composer() {
  ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1
  ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, CW, CH)
  ctx.globalCompositeOperation = 'multiply'; ctx.globalAlpha = .62; ctx.drawImage(ombrage, 0, 0, CW, CH); ctx.globalAlpha = 1
  if (etat.parcelles) for (const p of S.parcelles) {
    const vu = !etat.focus || etat.focus.has(p.id)
    ctx.fillStyle = COUL[p.groupe] || '#dddddd'; ctx.globalAlpha = vu ? .95 : .35; chemin(p.contour); ctx.fill()
  }
  ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'
  if (etat.parcelles) for (const p of S.parcelles) {
    const vu = etat.focus && etat.focus.has(p.id)
    ctx.strokeStyle = vu ? '#3b4a63' : 'rgba(255,255,255,.8)'; ctx.lineWidth = vu ? 2.5 : 1.2; chemin(p.contour); ctx.stroke()
  }
  ctx.strokeStyle = 'rgba(120,128,140,.55)'; ctx.lineWidth = 1.4
  for (const r of S.routes) { ctx.beginPath(); r.l.forEach(([x, y], n) => n ? ctx.lineTo(x * kx, y * ky) : ctx.moveTo(x * kx, y * ky)); ctx.stroke() }
  if (etat.amont) {   // surface qui alimente l'axe principal jusqu'à la voirie
    ctx.fillStyle = 'rgba(11,94,215,.16)'; chemin(S.lieux[0].contour_amont); ctx.fill()
    ctx.strokeStyle = '#0b5ed7'; ctx.lineWidth = 3; chemin(S.lieux[0].contour_amont); ctx.stroke()
  }
  if (etat.bassin) {   // voile hors bassin, contour
    ctx.save(); ctx.beginPath(); ctx.rect(0, 0, CW, CH); chemin(S.bassin); ctx.fillStyle = 'rgba(244,243,239,.45)'; ctx.fill('evenodd'); ctx.restore()
    ctx.setLineDash([10, 6]); ctx.strokeStyle = '#3b4a63'; ctx.lineWidth = 2.5; chemin(S.bassin); ctx.stroke(); ctx.setLineDash([])
  }
  texture.needsUpdate = true
}
composer()
{
  const g = new THREE.PlaneGeometry((nx - 1) * pas, (ny - 1) * pas, nx - 1, ny - 1); g.rotateX(-Math.PI / 2)
  const pos = g.attributes.position
  for (let i = 0; i < ny; i++) for (let j = 0; j < nx; j++) pos.setY(i * nx + j, hCell(i, j) * EX)
  g.computeBoundingSphere()
  const terrain = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map: texture }))
  scene.add(terrain)
  // jupe : épaisseur du bloc sur les quatre côtés
  const jupe = new THREE.MeshBasicMaterial({ color: '#d9d5cb', side: THREE.DoubleSide })
  const cotes = [[[0, 0], [0, 1], nx], [[ny - 1, 0], [0, 1], nx], [[0, 0], [1, 0], ny], [[0, nx - 1], [1, 0], ny]]
  for (const [[i0, j0], [di, dj], n] of cotes) {
    const v = []
    for (let k = 0; k < n - 1; k++) {
      const i = i0 + di * k, j = j0 + dj * k, i2 = i + di, j2 = j + dj
      const p1 = [j * pas - W / 2 + pas / 2, hCell(i, j) * EX, i * pas - H / 2 + pas / 2], p2 = [j2 * pas - W / 2 + pas / 2, hCell(i2, j2) * EX, i2 * pas - H / 2 + pas / 2]
      v.push(...p1, ...p2, p1[0], -30, p1[2], ...p2, p2[0], -30, p2[2], p1[0], -30, p1[2])
    }
    const gg = new THREE.BufferGeometry(); gg.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); scene.add(new THREE.Mesh(gg, jupe))
  }
}

// --- axes d'écoulement
const matAxes = [], groupeAxes = new THREE.Group(); scene.add(groupeAxes)
function largeur(ha) { return ha < 1 ? 1.4 : ha < 4 ? 2.2 : ha < 12 ? 3.4 : 5 }
for (const a of S.axes) {
  const pts = []; for (const [x, y] of a.p) { const v = monde(x, y, 1.2); pts.push(v.x, v.y, v.z) }
  const g = new LineGeometry(); g.setPositions(pts)
  const ha = Math.max(...a.p.map(p => p[2]))
  const m = new LineMaterial({ color: a.b ? 0x1565d8 : 0x8fb0de, linewidth: largeur(ha) * (a.b ? 1 : .7), transparent: true, opacity: a.b ? .95 : .55 })
  matAxes.push(m); groupeAxes.add(new Line2(g, m))
}
// rue de la Croisette
const matRue = new LineMaterial({ color: 0xc0003c, linewidth: 4, transparent: true, opacity: .9 })
const groupeRue = new THREE.Group(); scene.add(groupeRue)
for (const l of S.croisette) {
  const pts = []; for (const [x, y] of l) { if (x < 0 || y < 0 || x > W || y > H) continue; const v = monde(x, y, 1.5); pts.push(v.x, v.y, v.z) }
  if (pts.length < 6) continue
  const g = new LineGeometry(); g.setPositions(pts); groupeRue.add(new Line2(g, matRue))
}

// --- bâti
const groupeBati = new THREE.Group(); scene.add(groupeBati)
{
  const geo = { e: [], n: [] }
  for (const b of S.batiments) {
    const forme = new THREE.Shape(b.c.map(([x, y]) => new THREE.Vector2(x - W / 2, -(y - H / 2))))
    const g = new THREE.ExtrudeGeometry(forme, { depth: b.h * 1.25 + 2, bevelEnabled: false })
    g.rotateX(-Math.PI / 2); g.translate(0, b.z * EX - 2, 0)
    geo[b.e ? 'e' : 'n'].push(g)
  }
  groupeBati.add(new THREE.Mesh(mergeGeometries(geo.n), new THREE.MeshLambertMaterial({ color: '#8a93a3' })))
  groupeBati.add(new THREE.Mesh(mergeGeometries(geo.e), new THREE.MeshLambertMaterial({ color: '#c0003c' })))
}

// --- ruissellement animé : gouttes suivant les directions D8 du bassin
const N = 2600, departs = []
for (let k = 0; k < BASSIN.length; k++) if (BASSIN[k]) departs.push(k)
const gouttes = Array.from({ length: N }, () => ({ k: 0, s: 0, t: 0 }))
const posG = new Float32Array(N * 3)
const centre = k => [((k % nx) + .5) * pas, (((k / nx) | 0) + .5) * pas]
function relancer(g, aleaT = false) { g.k = departs[(Math.random() * departs.length) | 0]; g.s = aval(g.k); g.t = aleaT ? Math.random() : 0 }
gouttes.forEach(g => relancer(g, true))
const geoG = new THREE.BufferGeometry(); geoG.setAttribute('position', new THREE.BufferAttribute(posG, 3))
const sprite = (() => { const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d')
  const gr = x.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(11,94,215,1)'); gr.addColorStop(.55, 'rgba(11,94,215,.9)'); gr.addColorStop(1, 'rgba(11,94,215,0)')
  x.fillStyle = gr; x.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c) })()
const matG = new THREE.PointsMaterial({ size: 9, map: sprite, transparent: true, depthWrite: false, sizeAttenuation: true, opacity: 0 })
const nuage = new THREE.Points(geoG, matG); nuage.renderOrder = 3; scene.add(nuage)
function animerGouttes(dt) {
  const vitesse = 22 * dt   // mètres parcourus par image (visuel)
  for (let n = 0; n < N; n++) {
    const g = gouttes[n]
    if (g.s < 0 || g.k === EXI * nx + EXJ) relancer(g)
    const [x0, y0] = centre(g.k), [x1, y1] = g.s >= 0 ? centre(g.s) : [x0, y0]
    const L = Math.hypot(x1 - x0, y1 - y0) || pas
    g.t += vitesse / L
    while (g.t >= 1 && g.s >= 0) { g.t -= 1; g.k = g.s; g.s = aval(g.k); if (g.k === EXI * nx + EXJ || g.s < 0) { relancer(g); break } }
    const [a0, b0] = centre(g.k), [a1, b1] = g.s >= 0 ? centre(g.s) : [a0, b0]
    const x = a0 + (a1 - a0) * g.t, y = b0 + (b1 - b0) * g.t
    posG[3 * n] = x - W / 2; posG[3 * n + 1] = hAt(x, y) * EX + 2.2; posG[3 * n + 2] = y - H / 2
  }
  geoG.attributes.position.needsUpdate = true
}

// --- repère de la cuvette
const anneau = new THREE.Mesh(new THREE.RingGeometry(14, 19, 48), new THREE.MeshBasicMaterial({ color: '#c0003c', transparent: true, depthWrite: false, side: THREE.DoubleSide }))
anneau.rotation.x = -Math.PI / 2; anneau.position.copy(monde(S.exutoire[0], S.exutoire[1], 1.5)); anneau.renderOrder = 6; scene.add(anneau)

// --- étiquettes
function etiquette(texte, x, y, dz, classe = '') {
  const d = document.createElement('div'); d.className = 'etiquette ' + classe; d.textContent = texte
  const o = new CSS2DObject(d); o.position.copy(monde(x, y, dz)); scene.add(o); return d
}
function badge(n, x, y) {
  const d = document.createElement('div'); d.className = 'badge'; d.textContent = n
  const o = new CSS2DObject(d); o.position.copy(monde(x, y, 14)); scene.add(o); return d
}
const rueMilieu = S.croisette.flat().filter(([x, y]) => y < S.exutoire[1] - 150 && x > 0).sort((a, b) => a[1] - b[1])
const pRue = rueMilieu[(rueMilieu.length / 2) | 0] || [S.exutoire[0], S.exutoire[1] - 300]
const ETQ = {
  cuvette: etiquette('Cuvette de la rue de la Croisette', S.exutoire[0], S.exutoire[1], 22, 'rouge'),
  rue: etiquette('Rue de la Croisette', pRue[0] + 30, pRue[1], 16),
  plateau: etiquette('Plateau agricole', S.lieux[0].x - 60, S.lieux[0].y - 380, 30, 'discret'),
  chenieres: etiquette('Chenières', W - 230, H - 120, 30, 'discret'),
}
const BADGES = S.lieux.map((l, n) => badge(n + 1, l.x, l.y))
const visible = (el, v) => { el.style.opacity = v ? 1 : 0 }

// --- goutte au clic
const groupeTrace = new THREE.Group(); scene.add(groupeTrace)
const matTrace = new LineMaterial({ color: 0x0b5ed7, linewidth: 5 }), matHalo = new LineMaterial({ color: 0xffffff, linewidth: 10, transparent: true, opacity: .85 })
const bille = new THREE.Mesh(new THREE.SphereGeometry(5, 20, 14), new THREE.MeshLambertMaterial({ color: '#0b5ed7', emissive: '#0b3a8a' }))
bille.visible = false; scene.add(bille)
let trace = null
function suivre(i0, j0) {
  const k0 = i0 * nx + j0, cellules = [k0], vus = new Set([k0]); let k = k0
  while (cellules.length < 6000) { const s = aval(k); if (s < 0 || vus.has(s)) break; cellules.push(s); vus.add(s); k = s; if (s === EXI * nx + EXJ) break }
  const pts = cellules.map(centre)
  let L = 0; for (let n = 1; n < pts.length; n++) L += Math.hypot(pts[n][0] - pts[n - 1][0], pts[n][1] - pts[n - 1][1])
  const parcours = []; for (const c of cellules) { const p = PID[c]; if (p && parcours[parcours.length - 1] !== p) parcours.push(p) }
  return { cellules, pts, L, arrive: cellules[cellules.length - 1] === EXI * nx + EXJ, parcours: [...new Set(parcours)],
    dz: hCell((k0 / nx) | 0, k0 % nx) - hCell((cellules.at(-1) / nx) | 0, cellules.at(-1) % nx) }
}
function dessinerTrace(t) {
  groupeTrace.clear()
  const v = []; t.pts.forEach(([x, y]) => { const p = monde(x, y, 2.5); v.push(p.x, p.y, p.z) })
  if (v.length < 6) return
  const v2 = []; t.pts.forEach(([x, y]) => { const p = monde(x, y, 4); v2.push(p.x, p.y, p.z) })
  const g = new LineGeometry(); g.setPositions(v)
  const g3 = new LineGeometry(); g3.setPositions(v2)
  const halo = new Line2(g, matHalo); halo.renderOrder = 4; const ligne = new Line2(g3, matTrace); ligne.renderOrder = 5
  groupeTrace.add(halo, ligne)
  trace = { ...t, d: 0 }; bille.visible = true
}
function afficherInfo(t, pid) {
  const el = document.getElementById('info'); el.hidden = false
  const p = pid ? PARC[pid] : null
  const puces = t.parcours.map(id => PARC[id]).filter(Boolean).map(q => `<span class="puce" style="background:${COUL[q.groupe]}">${q.culture}</span>`).join('')
  el.innerHTML = `<h2>Trajet de la goutte</h2>
    <div class="ligne-info"><span>Longueur du trajet</span><b>${Math.round(t.L / 10) * 10} m</b></div>
    <div class="ligne-info"><span>Dénivelé</span><b>${t.dz.toFixed(0)} m</b></div>
    ${puces ? `<div style="margin-top:6px">Parcelles traversées</div><div class="puces">${puces}</div>` : ''}
    <div class="verdict" style="color:${t.arrive ? 'var(--rouge)' : 'var(--ardoise)'}">${t.arrive ? 'Elle arrive dans la cuvette de la rue de la Croisette.' : 'Elle rejoint un autre point bas, hors de la cuvette.'}</div>
    ${p ? `<h2 style="margin-top:12px">Parcelle de départ</h2>
      <div class="ligne-info"><span>Culture 2024</span><b>${p.culture}</b></div>
      <div class="ligne-info"><span>Surface</span><b>${p.ha.toLocaleString('fr-FR')} ha</b></div>
      <div class="ligne-info"><span>Dont vers la cuvette</span><b>${p.ha_bassin.toLocaleString('fr-FR')} ha</b></div>` : ''}`
}
function intersectionTerrain(ev) {
  const r = renderer.domElement.getBoundingClientRect()
  const ray = new THREE.Raycaster(); ray.setFromCamera(new THREE.Vector2((ev.clientX - r.left) / r.width * 2 - 1, -(ev.clientY - r.top) / r.height * 2 + 1), camera)
  const o = ray.ray.origin.clone(), d = ray.ray.direction
  for (let s = 0; s < 12000; s += 2) {
    const p = o.clone().addScaledVector(d, s), x = p.x + W / 2, y = p.z + H / 2
    if (x < 0 || y < 0 || x > W || y > H) { if (s > 8000) break; continue }
    if (p.y <= hAt(x, y) * EX) return [x, y]
  }
  return null
}
let posDown = null
renderer.domElement.addEventListener('pointerdown', e => { posDown = [e.clientX, e.clientY] })
renderer.domElement.addEventListener('pointerup', e => {
  if (!posDown || Math.hypot(e.clientX - posDown[0], e.clientY - posDown[1]) > 5 || (guide.actif && guide.n < etapes.length - 1)) return
  const xy = intersectionTerrain(e); if (!xy) return
  const i = Math.min(ny - 1, Math.floor(xy[1] / pas)), j = Math.min(nx - 1, Math.floor(xy[0] / pas))
  const t = suivre(i, j); dessinerTrace(t); afficherInfo(t, PID[i * nx + j])
})

// --- panneau : chiffres, couches, légende
const st = S.stats, fr = (v, d = 0) => v.toLocaleString('fr-FR', { maximumFractionDigits: d })
document.getElementById('chiffres').innerHTML = [
  [`${fr(st.bassin_ha)} ha`, 'bassin de la cuvette'], [`${fr(st.agricole_ha)} ha`, 'cultivés (RPG 2024)'],
  [`${fr(S.axe.longueur_m / 1000, 1)} km`, 'axe principal'], [`${fr(st.denivele_m)} m`, 'de dénivelé']]
  .map(([b, s]) => `<div class="chiffre"><b>${b}</b><small>${s}</small></div>`).join('')
document.getElementById('legende').innerHTML = Object.entries(LIB_GROUPE).map(([g, l]) => `<div class="leg"><i style="background:${COUL[g]}"></i>${l}</div>`).join('')
  + `<div class="leg"><i class="ligne" style="background:#1565d8"></i>Axe d'écoulement vers la cuvette</div>`
  + `<div class="leg"><i style="background:#c0003c"></i>Habitations autour de la cuvette</div>`
document.querySelectorAll('[data-couche]').forEach(c => c.addEventListener('change', () => { etat[c.dataset.couche] = c.checked; appliquerCouches() }))
function appliquerCouches() {
  groupeAxes.visible = etat.axes; groupeBati.visible = etat.bati; nuage.visible = etat.gouttes; composer()
  document.querySelectorAll('[data-couche]').forEach(c => { c.checked = etat[c.dataset.couche] })
}

// --- encart du territoire
{
  const t = S.territoire, [x0, y0, x1, y1] = t.bbox, l = 330, h = l * (y1 - y0) / (x1 - x0)
  const px = x => ((x - x0) / (x1 - x0) * l).toFixed(1), py = y => ((y1 - y) / (y1 - y0) * h).toFixed(1)
  const com = t.communes.map(c => `<path d="M${c.c.map(([x, y]) => px(x) + ',' + py(y)).join('L')}Z" fill="#eef0f3" stroke="#b8c0cc" stroke-width=".8"/>`).join('')
  const sec = t.secteurs.map(([n, x, y]) => n === 2
    ? `<circle cx="${px(x)}" cy="${py(y)}" r="10" fill="#c0003c" opacity=".25"><animate attributeName="r" values="7;14;7" dur="2s" repeatCount="indefinite"/></circle><circle cx="${px(x)}" cy="${py(y)}" r="7" fill="#c0003c"/><text x="${px(x)}" y="${+py(y) + 4}" text-anchor="middle" font-size="9" font-weight="700" fill="#fff">2</text>`
    : `<circle cx="${px(x)}" cy="${py(y)}" r="6.5" fill="#3b4a63"/><text x="${px(x)}" y="${+py(y) + 3.5}" text-anchor="middle" font-size="8" font-weight="700" fill="#fff">${n}</text>`).join('')
  document.getElementById('territoire').innerHTML = `<h2>Grand Longwy · huit secteurs d'étude</h2><svg width="${l}" height="${h.toFixed(0)}">${com}${sec}</svg>`
}

// --- caméra
const centreBassin = (() => { const xs = S.bassin.map(p => p[0]), ys = S.bassin.map(p => p[1]); return [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2] })()
function vue(x, y, dist, cap, elev) {   // cap : direction depuis la cible vers la caméra (0 = nord, 90 = est)
  const cible = monde(x, y), a = THREE.MathUtils.degToRad(cap), e = THREE.MathUtils.degToRad(elev)
  return { cible, pos: cible.clone().add(new THREE.Vector3(Math.sin(a) * Math.cos(e) * dist, Math.sin(e) * dist, -Math.cos(a) * Math.cos(e) * dist)) }
}
let vol = null
function voler(v, duree = 2600) { vol = { de: { pos: camera.position.clone(), cible: controls.target.clone() }, vers: v, t0: performance.now(), duree } }
const lisse = t => t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2

// --- visite guidée
const VUES = {
  territoire: vue(W / 2, H / 2, 3400, 200, 62),
  enjeu: vue(S.exutoire[0], S.exutoire[1], 520, 235, 30),
  axe: vue(centreBassin[0], centreBassin[1], 1350, 115, 36),
  source: vue(S.lieux[0].x + 80, S.lieux[0].y - 60, 950, 170, 48),
  convergence: vue(S.lieux[1].x, S.lieux[1].y, 560, 200, 38),
  voirie: vue((S.lieux[2].x + S.exutoire[0]) / 2, (S.lieux[2].y + S.exutoire[1]) / 2, 640, 165, 36),
  libre: vue(centreBassin[0], centreBassin[1], 1500, 140, 48),
}
const guide = { n: 0, actif: false }
const elG = document.getElementById('guide')
const etapes = ETAPES(S)
function montrerEtape() {
  const e = etapes[guide.n]
  elG.querySelector('.guide-etape').textContent = e.etape
  elG.querySelector('.guide-titre').textContent = e.titre
  elG.querySelector('.guide-texte').innerHTML = e.texte
  elG.querySelector('.guide-points').innerHTML = etapes.map((_, n) => `<i class="${n === guide.n ? 'actif' : ''}"></i>`).join('')
  elG.querySelector('.precedent').disabled = guide.n === 0
  elG.querySelector('.suivant').textContent = guide.n === etapes.length - 1 ? 'Explorer' : 'Suivant'
  Object.assign(etat, { parcelles: true, axes: true, bati: true, bassin: true, gouttes: true, focus: null, amont: false }, e.couches || {})
  etat.focus = e.focus ? new Set(e.focus) : null
  appliquerCouches()
  matG.opacity = etat.gouttes ? 1 : 0
  document.getElementById('territoire').hidden = !e.territoire
  for (const k in ETQ) visible(ETQ[k], (e.etiquettes || []).includes(k))
  BADGES.forEach((b, n) => visible(b, (e.badges || []).includes(n)))
  voler(VUES[e.vue], e.duree); decaler()
}
function ouvrirGuide() { guide.n = 0; guide.actif = true; elG.hidden = false; groupeTrace.clear(); bille.visible = false; trace = null; document.getElementById('info').hidden = true; montrerEtape() }
function fermerGuide() {
  guide.actif = false; elG.hidden = true; document.getElementById('territoire').hidden = true
  Object.assign(etat, { parcelles: true, axes: true, bati: true, bassin: true, gouttes: true, focus: null, amont: false }); appliquerCouches(); matG.opacity = 1
  for (const k in ETQ) visible(ETQ[k], k !== 'plateau'); BADGES.forEach(b => visible(b, true))
  voler(VUES.libre); decaler()
}
elG.querySelector('.suivant').onclick = () => { if (guide.n < etapes.length - 1) { guide.n++; montrerEtape() } else fermerGuide() }
elG.querySelector('.precedent').onclick = () => { if (guide.n > 0) { guide.n--; montrerEtape() } }
elG.querySelector('.passer').onclick = fermerGuide
document.getElementById('aide').onclick = ouvrirGuide
addEventListener('keydown', e => { if (!guide.actif) return; if (e.key === 'ArrowRight') elG.querySelector('.suivant').click(); if (e.key === 'ArrowLeft') elG.querySelector('.precedent').click(); if (e.key === 'Escape') fermerGuide() })

// position initiale : vue du territoire, puis visite
camera.position.copy(VUES.territoire.pos.clone().multiplyScalar(1.15)); controls.target.copy(VUES.territoire.cible)
ouvrirGuide()

// --- boucle
const horloge = new THREE.Clock()
function boucle() {
  const dt = Math.min(horloge.getDelta(), .05)
  if (vol) {
    const t = Math.min((performance.now() - vol.t0) / vol.duree, 1), k = lisse(t)
    camera.position.lerpVectors(vol.de.pos, vol.vers.pos, k); controls.target.lerpVectors(vol.de.cible, vol.vers.cible, k)
    if (t >= 1) vol = null
  }
  controls.enabled = !vol && (!guide.actif || guide.n === etapes.length - 1)
  controls.update()
  if (etat.gouttes) animerGouttes(dt)
  { const t = (performance.now() / 1600) % 1; anneau.scale.setScalar(.6 + t * 1.6); anneau.material.opacity = .9 * (1 - t) }
  if (trace) {
    trace.d = (trace.d + dt * 60) % (trace.L + 120)
    let reste = Math.min(trace.d, trace.L), n = 1
    while (n < trace.pts.length) { const s = Math.hypot(trace.pts[n][0] - trace.pts[n - 1][0], trace.pts[n][1] - trace.pts[n - 1][1]); if (reste <= s) break; reste -= s; n++ }
    const a = trace.pts[Math.max(0, Math.min(n - 1, trace.pts.length - 1))], b = trace.pts[Math.min(n, trace.pts.length - 1)]
    const s = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, x = a[0] + (b[0] - a[0]) * reste / s, y = a[1] + (b[1] - a[1]) * reste / s
    bille.position.copy(monde(x, y, 5))
  }
  const res = new THREE.Vector2(innerWidth, innerHeight)
  for (const m of [...matAxes, matRue, matTrace, matHalo]) m.resolution.copy(res)
  renderer.render(scene, camera); labels.render(scene, camera)
  requestAnimationFrame(boucle)
}
boucle()
function decaler() { camera.setViewOffset(innerWidth, innerHeight, -165, guide.actif ? 110 : 0, innerWidth, innerHeight) }
addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight; decaler()
  renderer.setSize(innerWidth, innerHeight); labels.setSize(innerWidth, innerHeight)
})
window.__demo = { voler, VUES, guide, montrerEtape, ouvrirGuide, fermerGuide, etapes }
