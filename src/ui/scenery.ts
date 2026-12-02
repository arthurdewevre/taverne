/**
 * Ambiance du plateau de combat : sol, murs, obstacles, couverts, hauteurs et eau
 * dessinés selon le lieu. Choisie d'après la description du combat (écrite par le
 * MJ), puis la fiche du lieu courant, puis l'époque du monde. Aucun appel à l'IA.
 */
import type { Era } from './figures'

export type FloorPattern = 'planches' | 'dalles' | 'paves' | 'terre' | 'herbe' | 'metal' | 'roche' | 'lisse'
export type WallStyle = 'pierre' | 'bois' | 'metal' | 'roche' | 'arbres'
export type ObstacleStyle = 'caisses' | 'souches' | 'rochers' | 'conteneurs' | 'colonnes' | 'wagonnets' | 'cactus' | 'stalagmites' | 'tables'
export type CoverStyle = 'muret' | 'buisson' | 'barricade' | 'barriere' | 'banc'
export type HeightStyle = 'tertre' | 'roche' | 'estrade_bois' | 'estrade_metal'

export interface Ambience {
  id: string
  label: string
  floor: string
  pattern: FloorPattern
  wall: WallStyle
  wallColor: string
  obstacle: ObstacleStyle
  cover: CoverStyle
  height: HeightStyle
  /** Eau : deux teintes alternées, reflets, pieux de pilotis */
  water: [string, string]
  ripple: string
  pilings: boolean
  rubble: [string, string]
  rough: [string, string]
  /** Fond autour du plateau */
  backdrop: string
}

const A = (a: Ambience) => a

export const AMBIENCES: Record<string, Ambience> = {
  marais: A({ id: 'marais', label: 'Marais', floor: '#2a2119', pattern: 'planches', wall: 'pierre', wallColor: '#0e0b08', obstacle: 'caisses', cover: 'muret', height: 'tertre', water: ['#2d5b6e', '#2a5567'], ripple: 'rgba(170,220,235,.32)', pilings: true, rubble: ['#6b5a48', '#5f5142'], rough: ['#4d5a35', '#7d9550'], backdrop: 'radial-gradient(ellipse at 50% 40%, #1a2026 0, #0c0f12 70%)' }),
  taverne: A({ id: 'taverne', label: 'Intérieur', floor: '#5a3e26', pattern: 'planches', wall: 'bois', wallColor: '#3a2616', obstacle: 'tables', cover: 'banc', height: 'estrade_bois', water: ['#3a4a4a', '#344242'], ripple: 'rgba(200,220,220,.25)', pilings: false, rubble: ['#7a6048', '#5f4a36'], rough: ['#6a5034', '#8a7050'], backdrop: 'radial-gradient(ellipse at 50% 40%, #2a1c10 0, #0f0a06 70%)' }),
  ville: A({ id: 'ville', label: 'Rue pavée', floor: '#4a4640', pattern: 'paves', wall: 'pierre', wallColor: '#24211e', obstacle: 'caisses', cover: 'muret', height: 'estrade_bois', water: ['#2d4a5a', '#294452'], ripple: 'rgba(170,210,230,.3)', pilings: false, rubble: ['#7a7064', '#5a5248'], rough: ['#55584a', '#7d8a60'], backdrop: 'radial-gradient(ellipse at 50% 40%, #1e1e22 0, #0c0c0e 70%)' }),
  crypte: A({ id: 'crypte', label: 'Crypte', floor: '#3a3835', pattern: 'dalles', wall: 'pierre', wallColor: '#141312', obstacle: 'colonnes', cover: 'muret', height: 'roche', water: ['#22362e', '#1f322a'], ripple: 'rgba(150,200,170,.25)', pilings: false, rubble: ['#6a6660', '#4e4a45'], rough: ['#3e3a30', '#6a6a4a'], backdrop: 'radial-gradient(ellipse at 50% 40%, #1a1a1e 0, #08080a 70%)' }),
  foret: A({ id: 'foret', label: 'Forêt', floor: '#3a4626', pattern: 'herbe', wall: 'arbres', wallColor: '#1e2a14', obstacle: 'souches', cover: 'buisson', height: 'tertre', water: ['#2a5260', '#264c58'], ripple: 'rgba(170,220,235,.32)', pilings: false, rubble: ['#6a6050', '#4e4838'], rough: ['#2e3a1c', '#6f8a46'], backdrop: 'radial-gradient(ellipse at 50% 40%, #16200f 0, #080c06 70%)' }),
  plaine: A({ id: 'plaine', label: 'Plein air', floor: '#55633a', pattern: 'herbe', wall: 'pierre', wallColor: '#3a3630', obstacle: 'rochers', cover: 'barriere', height: 'tertre', water: ['#2f6078', '#2b5a70'], ripple: 'rgba(190,230,245,.35)', pilings: false, rubble: ['#857462', '#5f5142'], rough: ['#4d5a35', '#8aa060'], backdrop: 'radial-gradient(ellipse at 50% 40%, #222a1e 0, #0c100a 70%)' }),
  grotte: A({ id: 'grotte', label: 'Grotte', floor: '#34302c', pattern: 'roche', wall: 'roche', wallColor: '#1a1816', obstacle: 'stalagmites', cover: 'muret', height: 'roche', water: ['#1e3a44', '#1b343e'], ripple: 'rgba(150,200,220,.28)', pilings: false, rubble: ['#5e5852', '#46413c'], rough: ['#3a3630', '#5a5448'], backdrop: 'radial-gradient(ellipse at 50% 40%, #16140f 0, #050403 70%)' }),
  mine: A({ id: 'mine', label: 'Mine', floor: '#4a3a2e', pattern: 'roche', wall: 'roche', wallColor: '#241c16', obstacle: 'wagonnets', cover: 'barriere', height: 'roche', water: ['#2a3a3a', '#263434'], ripple: 'rgba(180,200,200,.25)', pilings: false, rubble: ['#7a6a58', '#5a4a3a'], rough: ['#4a3a2a', '#6a5a44'], backdrop: 'radial-gradient(ellipse at 50% 40%, #1e140c 0, #070504 70%)' }),
  desert: A({ id: 'desert', label: 'Terre rouge', floor: '#8a4e30', pattern: 'terre', wall: 'roche', wallColor: '#4a2414', obstacle: 'cactus', cover: 'barriere', height: 'roche', water: ['#3a5a5a', '#365454'], ripple: 'rgba(200,225,220,.3)', pilings: false, rubble: ['#a8684a', '#7a4830'], rough: ['#7a4a2e', '#a88a50'], backdrop: 'radial-gradient(ellipse at 50% 40%, #3a2014 0, #140a06 70%)' }),
  station: A({ id: 'station', label: 'Station', floor: '#3a4048', pattern: 'metal', wall: 'metal', wallColor: '#1c2026', obstacle: 'conteneurs', cover: 'barricade', height: 'estrade_metal', water: ['#16404a', '#143a44'], ripple: 'rgba(120,220,240,.35)', pilings: false, rubble: ['#6a7078', '#4a5058'], rough: ['#2e343a', '#5a6470'], backdrop: 'radial-gradient(ellipse at 50% 40%, #141c26 0, #05070a 70%)' }),
  vide: A({ id: 'vide', label: 'Vide', floor: '#111014', pattern: 'lisse', wall: 'pierre', wallColor: '#000000', obstacle: 'caisses', cover: 'muret', height: 'tertre', water: ['#2d5b6e', '#2a5567'], ripple: 'rgba(170,220,235,.32)', pilings: false, rubble: ['#6b5a48', '#5f5142'], rough: ['#4d5a35', '#7d9550'], backdrop: '#0c0a08' }),
  aube: A({ id: 'aube', label: 'Aube', floor: '#cdbb98', pattern: 'dalles', wall: 'pierre', wallColor: '#5a4a35', obstacle: 'caisses', cover: 'muret', height: 'tertre', water: ['#5a8a9e', '#55849a'], ripple: 'rgba(230,245,250,.45)', pilings: false, rubble: ['#a8957a', '#8a7a62'], rough: ['#9aa06a', '#7d9550'], backdrop: 'radial-gradient(ellipse at 50% 40%, #e8dcc0 0, #b8a888 70%)' }),
}

/** Choix proposés dans les réglages (« auto » = selon le lieu). */
export const BOARD_CHOICES: { id: string; label: string; swatch: string }[] = [
  { id: 'auto', label: 'Selon le lieu', swatch: 'linear-gradient(135deg, #2a2119 0 25%, #3a4626 25% 50%, #3a4048 50% 75%, #8a4e30 75%)' },
  ...['marais', 'taverne', 'ville', 'crypte', 'foret', 'plaine', 'grotte', 'mine', 'desert', 'station', 'vide', 'aube'].map((id) => ({ id, label: AMBIENCES[id].label, swatch: AMBIENCES[id].floor })),
]

/** Anciens réglages (avant les ambiances). */
const LEGACY: Record<string, string> = { pierre: 'crypte' }

// Mots-clés par ambiance, du plus précis au plus général (l'ordre départage les égalités).
// Mots entiers uniquement (« était » ne contient pas « étai », « s'égare » pas « gare »).
const LIST: [string, string[]][] = [
  ['station', ['coursives?', 'stations?', 'sas', 'hangars?', 'vaisseaux?', 'navettes?', 'modules?', 'réacteurs?', 'baie de serveurs', 'salle des serveurs', 'laboratoires?', 'cloisons?', 'docks de forage', 'soutes?', 'passerelles? métalliques?', "baie d'amarrage", 'salle des machines', 'hublots?']],
  ['mine', ['mines?', 'galeries?', 'puits', 'filons?', 'étançons?', 'wagonnets?', 'veine', 'carrières?']],
  ['grotte', ['grottes?', 'cavernes?', 'gouffres?', 'stalactites?', 'stalagmites?', 'antre', 'souterrains?']],
  ['crypte', ['cryptes?', 'tombes?', 'tombeaux?', 'catacombes?', 'caveaux?', 'ossuaires?', 'cachots?', 'donjons?', 'sous-sols?', 'égouts?', 'temples?', 'églises?', 'chapelles?', 'abbayes?', 'cathédrales?', 'clochers?', 'beffrois?', 'cloîtres?', 'mausolées?']],
  ['taverne', ['tavernes?', 'auberges?', 'saloons?', 'salle commune', 'intérieur', 'maisons?', 'greniers?', 'entrepôts?', 'boutiques?', 'chambres?', 'cuisines?', 'manoirs?', 'granges?', 'moulins?', 'lanterne basse', 'cantines?', 'cabanes?']],
  ['marais', ['marais', 'tourbières?', 'pilotis', 'vase', 'roseaux', 'étangs?', 'digues?', 'berges?', 'quais?', 'ports?', 'canal', 'canaux', 'lagunes?', 'marécages?', 'pontons?', 'jetées?']],
  ['foret', ['forêts?', 'sous-bois', 'clairières?', 'bosquets?', 'futaies?', 'vergers?', 'taillis', 'arbres']],
  ['desert', ['déserts?', 'canyons?', 'mesa', 'gorges?', 'sable', 'terre rouge', 'rue de terre', 'ville-champignon', 'ranchs?', 'gare', 'voie ferrée', 'poussière', 'corral', 'piste']],
  ['ville', ['ruelles?', 'rues?', 'places?', 'marchés?', 'villes?', 'villages?', 'faubourgs?', 'quartiers?', 'cours', 'cour', 'pavés?', 'remparts?']],
  ['plaine', ['plaines?', 'champs?', 'collines?', 'landes?', 'routes?', 'chemins?', 'prairies?', 'campagne', 'pâturages?', 'camp']],
]
const WORDS: [string, RegExp][] = LIST.map(([id, words]) => [id, new RegExp(String.raw`(?:^|[^\p{L}])(?:${words.join('|')})(?![\p{L}-])`, 'giu')])

function score(text: string): Record<string, number> {
  const out: Record<string, number> = {}
  for (const [id, re] of WORDS) out[id] = (text.match(re) ?? []).length
  return out
}

/** Ambiance d'après la description du combat, puis le lieu courant, puis l'époque. */
export function sceneryFor(description: string, place: string, era: Era): string {
  const d = score(description)
  const p = score(place)
  let best = ''
  let top = 0
  for (const [id] of WORDS) {
    const v = d[id] * 3 + p[id]
    if (v > top) {
      top = v
      best = id
    }
  }
  if (best) {
    // Une scène en plein air d'un monde de science-fiction reste dans la station ; en western, la terre rouge remplace l'herbe.
    if (era === 'sf' && !['station', 'mine', 'grotte'].includes(best) && d[best] === 0) return 'station'
    if (era === 'western' && best === 'plaine') return 'desert'
    if (era === 'western' && best === 'ville') return 'desert'
    return best
  }
  if (era === 'sf') return 'station'
  if (era === 'western') return 'desert'
  return 'plaine'
}

/** Ambiance à afficher : réglage forcé, ou choix automatique selon le lieu. */
export function ambienceFor(setting: string, description: string, place: string, era: Era): Ambience {
  const forced = LEGACY[setting] ?? setting
  if (forced !== 'auto' && AMBIENCES[forced]) return AMBIENCES[forced]
  return AMBIENCES[sceneryFor(description, place, era)]
}
