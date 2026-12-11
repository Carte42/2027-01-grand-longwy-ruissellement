// Visite guidée : message « suivre l'eau de la parcelle à la rue ; chaque point du trajet est un lieu où agir et
// dont on peut discuter ». Les chiffres viennent de scene.json (pipeline/04_scene.py et 05_lieux.py).
const fr = (v, d = 0) => Number(v).toLocaleString('fr-FR', { maximumFractionDigits: d })
const arrondi = (v, pas) => Math.round(v / pas) * pas

export function ETAPES(S) {
  const [src, conv, voie] = S.lieux
  const nbParc = src.parcelles.length
  return [
    {
      etape: '1 / 5 · Le territoire', titre: 'Huit secteurs, une même question', vue: 'territoire', duree: 2200,
      territoire: true, couches: { gouttes: false, axes: false, bassin: false }, etiquettes: [],
      texte: `Le Grand Longwy a retenu huit secteurs où le ruissellement atteint les zones habitées (CCTP, § III.a). ` +
        `Nous en prenons un : le secteur 2, rue de la Croisette à Chenières.`,
    },
    {
      etape: '2 / 5 · L\'enjeu', titre: 'Une rue en cuvette', vue: 'enjeu',
      couches: { gouttes: false, axes: false, bassin: false }, etiquettes: ['cuvette', 'rue'],
      texte: `Rue de la Croisette, la chaussée forme un point bas. Le CCTP le relève : sa ` +
        `<q>configuration en cuvette favorise l'accumulation des eaux</q>. Les habitations qui l'entourent sont en rouge.`,
    },
    {
      etape: '3 / 5 · L\'axe', titre: 'D\'où vient l\'eau', vue: 'axe', duree: 3200,
      etiquettes: ['cuvette', 'plateau', 'chenieres'],
      texte: `L'eau qui s'accumule dans la cuvette ruisselle sur ${fr(S.stats.bassin_ha)} ha, dont ${fr(S.stats.agricole_ha)} ha cultivés. ` +
        `Deux axes descendent du plateau et s'y rejoignent. Chaque point bleu suit la pente du relief LiDAR de l'IGN, au pas de 2 m.`,
    },
    {
      etape: '4 / 5 · Où agir · 1 sur 3', titre: 'À la source : les parcelles', vue: 'source',
      etiquettes: ['plateau'], badges: [0], focus: src.parcelles.map(p => p.id), couches: { amont: true },
      texte: `${fr(src.ha_amont, 1)} ha alimentent l'axe principal : ${nbParc} parcelles, en cultures d'hiver, de printemps et en prairies. ` +
        `Premier lieu d'échange avec les exploitants : couverture des sols, travail du sol, intercultures.`,
    },
    {
      etape: '4 / 5 · Où agir · 2 sur 3', titre: 'Sur le trajet : un bord de champ', vue: 'convergence',
      badges: [1], etiquettes: [],
      texte: `En limite de parcelle, plusieurs écoulements se rejoignent : la surface drainée passe de ${fr(conv.ha_avant, 1)} à ${fr(conv.ha, 1)} ha. ` +
        `Un lieu pour ralentir l'eau par des solutions fondées sur la nature, que le CCTP place en priorité (§ V.a) : haie, bande enherbée, fascine.`,
    },
    {
      etape: '4 / 5 · Où agir · 3 sur 3', titre: 'À l\'arrivée : la voirie', vue: 'voirie',
      badges: [2], etiquettes: ['cuvette'],
      texte: `À ${fr(arrondi(voie.dist_cuvette_m, 50))} m de la cuvette, l'eau quitte les champs et prend la route, qui la conduit au point bas. ` +
        `Les routes <q>jouent un rôle de vecteur</q> (CCTP, § III.a) : un lieu pour capter et orienter les écoulements avant les habitations.`,
    },
    {
      etape: '5 / 5 · À vous', titre: 'Une carte pour décider ensemble', vue: 'libre',
      badges: [0, 1, 2], etiquettes: ['cuvette', 'rue', 'chenieres'],
      texte: `Cliquez n'importe où : une goutte part de ce point et suit la pente jusqu'à son point bas. ` +
        `La même carte pour la commune, les riverains et les exploitants : l'outil d'aide à la décision que demande le CCTP (§ II).`,
    },
  ]
}
