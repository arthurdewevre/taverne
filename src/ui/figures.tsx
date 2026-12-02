/**
 * Figurines du plateau isométrique : peuples (humains et races de fantasy) et
 * bestiaire. L'apparence est déduite de la bible du monde : préréglages pour les
 * créatures et peuples connus, sinon mots-clés de la fiche (« voile », « lunettes »,
 * « araignée », « spectre »…), ce qui marche aussi pour les mondes importés.
 * Repère local : socle en (0, 0), figurine tournée vers la droite.
 */
import type { ReactElement } from 'react'

export type Body = 'humain' | 'quadrupede' | 'serpent' | 'poisson' | 'araignee' | 'crabe' | 'heron' | 'nuee_sangsues' | 'nuee_corbeaux' | 'feu' | 'colosse'
export type Weapon = 'epee' | 'arc' | 'arbalete' | 'baton' | 'dague' | 'masse' | 'lance' | 'cloche' | 'griffes' | 'aucune'
export type Outfit = 'tunique' | 'robe' | 'capuche' | 'armure' | 'uniforme' | 'haillons' | 'voile' | 'tablier'
export type HairStyle = 'court' | 'long' | 'chauve' | 'tresse' | 'ras'
export type Extra = 'couronne' | 'noeud' | 'ambre' | 'goutte' | 'racines' | 'tete_penchee' | 'lunettes' | 'bonnet' | 'cicatrice' | 'bagues' | 'dents_or' | 'tabard' | 'plume' | 'cape_boue' | 'brume' | 'patine' | 'boue'

export interface Figure {
  body: Body
  scale: number
  weapon: Weapon
  tunic: string
  cloak: string
  hair: string
  skin: string
  eyes: string
  hat: string
  fur: string
  furDark: string
  helmet: boolean
  shield: boolean
  outfit: Outfit
  hairStyle: HairStyle
  beard: boolean
  ears: 'normales' | 'pointues' | 'grandes'
  tusks: boolean
  bloated: boolean
  ghost: boolean
  glow: boolean
  hairless: boolean
  heavy: boolean
  mouth: 'crocs' | 'ventouse'
  extras: Extra[]
  crown: string
}

export interface LookInput {
  name: string
  side: 'joueur' | 'allie' | 'ennemi'
  isPlayer?: boolean
  ac: number
  attacks: { name: string; range: number }[]
  personality?: string
  /** Identifiant de la fiche (monstre:…, pnj:…) */
  refId?: string
  /** Apparence et description tirées de la fiche */
  text?: string
  /** Peuple (identifiant) et sa description */
  peopleId?: string
  peopleText?: string
  /** Compagnon animal (rôle choisi à la création) */
  animal?: boolean
  heavy?: boolean
}

function hash(s: string): number {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619)
  return h >>> 0
}

function weaponOf(attacks: LookInput['attacks']): Weapon {
  const n = (attacks[0]?.name ?? '').toLowerCase()
  if (/arbal/.test(n)) return 'arbalete'
  if (/\barc\b|arc court|arc long/.test(n) || (attacks[0]?.range ?? 1) > 1) return 'arc'
  if (/bâton|baton|sceptre/.test(n)) return 'baton'
  if (/dague|couteau|poignard|surin/.test(n)) return 'dague'
  if (/gourdin|masse|marteau|massue|fléau|fleau|perche/.test(n)) return 'masse'
  if (/lance|pique|hallebarde|trident|harpon/.test(n)) return 'lance'
  if (/cloche|glas/.test(n)) return 'cloche'
  if (/griffe|serre|doigts|étreinte|etreinte|poing|toucher/.test(n)) return 'griffes'
  if (/morsure|crocs|bec|pince|dard|ventouse|aiguillon/.test(n)) return 'aucune'
  return 'epee'
}

// ---------------------------------------------------------------------------
// Préréglages : bestiaire de Sombrecloche et peuples
// ---------------------------------------------------------------------------

const UNDEAD_SKIN = '#8fb0b8'
const PEAT = '#3b2a1e'

export const MONSTER_LOOKS: Record<string, Partial<Figure>> = {
  noye: { body: 'humain', skin: UNDEAD_SKIN, eyes: '#eef4f6', outfit: 'haillons', tunic: '#4a5a5e', bloated: true, hairStyle: 'long', hair: '#24302f', weapon: 'griffes', extras: ['goutte'] },
  'noye-sonneur': { body: 'humain', skin: UNDEAD_SKIN, eyes: '#eef4f6', outfit: 'robe', tunic: '#2a2a32', bloated: true, hairStyle: 'chauve', weapon: 'cloche', extras: ['goutte', 'noeud'] },
  'anguille-geante': { body: 'serpent', fur: '#46533f', furDark: '#232b20', mouth: 'crocs', scale: 1.25 },
  'chien-de-vase': { body: 'quadrupede', fur: '#7d776a', furDark: '#4e4a40', hairless: true, extras: ['boue'] },
  'sangsue-geante': { body: 'nuee_sangsues', fur: '#2a2420', furDark: '#120e0c' },
  'feu-follet': { body: 'feu', eyes: '#bfe4ff' },
  'homme-tourbe': { body: 'colosse', fur: PEAT, furDark: '#221710', eyes: '#ffb030', glow: true, extras: ['racines'], scale: 1.3 },
  'corbeau-charognard': { body: 'nuee_corbeaux', fur: '#1c1c22', furDark: '#0c0c10' },
  'brigand-des-digues': { body: 'humain', outfit: 'capuche', cloak: '#4f4330', tunic: '#5a4a36', extras: ['cape_boue'] },
  'sonneur-renegat': { body: 'humain', tunic: '#26262e', cloak: '#1a1a20', hairStyle: 'ras', extras: ['tabard'] },
  'arbaletrier-d-orme': { body: 'humain', outfit: 'uniforme', tunic: '#7d8288', cloak: '#5e6368', helmet: true, weapon: 'arbalete', hair: '#d8c08a', hairStyle: 'ras', skin: '#f2dcc4' },
  'sorciere-de-tourbe': { body: 'humain', outfit: 'robe', tunic: '#3a2a1e', skin: '#9a5a3a', eyes: '#d8eef0', hairStyle: 'long', hair: '#2a1410', weapon: 'griffes', extras: ['ambre'] },
  'crabe-des-salines': { body: 'crabe', fur: '#ebe5d8', furDark: '#b5ad9c', scale: 1.3 },
  'spectre-du-phare': { body: 'humain', ghost: true, tunic: '#4f7385', skin: '#bcd8e4', eyes: '#d8f2ff', glow: true, hairStyle: 'long', hair: '#7a9aa8', weapon: 'aucune', hat: '#3a5666', extras: ['bonnet', 'goutte'] },
  'garde-de-boue': { body: 'humain', skin: PEAT, eyes: '#ffb030', glow: true, outfit: 'haillons', tunic: '#4a3a28', hairStyle: 'chauve', weapon: 'lance', extras: ['racines'] },
  'silure-ancien': { body: 'poisson', fur: '#4d4b3a', furDark: '#2a291f', scale: 1.45 },
  'loup-des-brumes': { body: 'quadrupede', fur: '#aab5bb', furDark: '#76828a', ghost: true, extras: ['brume'] },
  'pendu-anime': { body: 'humain', skin: '#9aa39a', eyes: '#e8e0c0', outfit: 'haillons', tunic: '#4a4038', hairStyle: 'long', hair: '#3a3028', weapon: 'griffes', extras: ['noeud', 'tete_penchee'] },
  'lamproie-des-cloches': { body: 'serpent', fur: '#d3ccbf', furDark: '#9a9284', mouth: 'ventouse' },
  'fileuse-des-roseaux': { body: 'araignee', fur: '#4d4d31', furDark: '#2a2a18', scale: 1.15 },
  'heron-de-bronze': { body: 'heron', fur: '#9a7440', furDark: '#5a4224', eyes: '#ffd27a', glow: true, extras: ['patine'] },
}

export const PEOPLE_LOOKS: Record<string, (h: number) => Partial<Figure>> = {
  'peuple:gens-des-marais': (h) => ({ scale: 0.93, skin: ['#ecd3b6', '#e4c6a4', '#f0dcc4'][h % 3], hair: ['#2a1d14', '#4a3322', '#6b4a2a', '#3a2a1e'][(h >>> 2) % 4] }),
  'peuple:salins': (h) => ({ scale: 1.07, skin: ['#b07a50', '#a26c44', '#bb875c'][h % 3], hair: '#1e1712', tunic: '#e6e0d2' }),
  'peuple:tourbiers': (h) => ({ scale: 0.96, skin: ['#9a5a3a', '#8a4e32'][h % 2], eyes: '#d8eef0', hair: '#4a2414', hairStyle: 'tresse', tunic: '#4a3a28', extras: ['ambre'] }),
  'peuple:ormois': () => ({ scale: 1.06, skin: '#f2dcc4', hair: '#d8c08a', hairStyle: 'ras', outfit: 'uniforme', tunic: '#7d8288' }),
}

/** Races de fantasy reconnues par mot-clé (mondes importés). */
const RACE_WORDS: [RegExp, Partial<Figure>][] = [
  [/\belf|elfique/i, { scale: 1.05, ears: 'pointues', skin: '#f3dcc8', hairStyle: 'long', hair: '#e0cf9a' }],
  [/\bnain|naine/i, { scale: 0.8, beard: true, bloated: true }],
  [/\borqu|\borc\b|demi-orc/i, { skin: '#6f8a4a', tusks: true, scale: 1.08 }],
  [/gobelin/i, { scale: 0.7, skin: '#7a9a4a', ears: 'grandes' }],
  [/halfelin|hobbit|petit peuple/i, { scale: 0.75, hairStyle: 'court' }],
  [/tieffelin|démon|demon/i, { skin: '#9a3a3a', eyes: '#ffd27a' }],
  [/gnome/i, { scale: 0.72, beard: true, ears: 'grandes' }],
]

/** Silhouettes reconnues par mot-clé quand la créature n'a pas de préréglage. */
const BODY_WORDS: [RegExp, Partial<Figure>][] = [
  [/araign|tisseu|fileuse/i, { body: 'araignee', fur: '#3a3428', furDark: '#1e1a14' }],
  [/crabe|homard|scorpion/i, { body: 'crabe', fur: '#b8553a', furDark: '#7a3422' }],
  [/nuée de corbeaux|corbeaux|nuée d'oiseaux/i, { body: 'nuee_corbeaux', fur: '#1c1c22', furDark: '#0c0c10' }],
  [/nuée|essaim|sangsues|grouillant/i, { body: 'nuee_sangsues', fur: '#2a2420', furDark: '#120e0c' }],
  [/serpent|anguille|lamproie|vouivre|ver géant|naga|murène/i, { body: 'serpent', fur: '#4a5a3a', furDark: '#25301e', mouth: 'crocs' }],
  [/poisson|silure|requin|brochet|carpe/i, { body: 'poisson', fur: '#4d5a5a', furDark: '#2a3232' }],
  [/héron|heron|aigle|griffon|harpie|oiseau|corbeau|chouette|hibou/i, { body: 'heron', fur: '#5a5a5a', furDark: '#2e2e2e' }],
  [/feu follet|feux follets|flamme|wisp|feu-follet|lumière dansante/i, { body: 'feu', eyes: '#bfe4ff' }],
  [/golem|géant|troll|ogre|colosse|élémentaire|homme-tourbe|tertre/i, { body: 'colosse', fur: '#5a5048', furDark: '#332c26', eyes: '#ffb030', glow: true, scale: 1.3 }],
]

const BEAST_WORDS = /chien|loup|louve|\brat\b|\bours|bête|bete|sanglier|lynx|renard|chat sauvage|\bf[ée]lin|molosse|cerf|taureau|cheval|chèvre|bouc|hyène|tigre|lion|panthère/i
const HEAVY_WORDS = /ours|sanglier|taureau|molosse énorme|massive|lourde/i
const GHOST_WORDS = /spectre|fantôme|fantome|revenant|banshee|translucide|apparition|silhouette verdâtre/i
const UNDEAD_WORDS = /mort-vivant|squelette|zombie|goule|noyé|noye|cadavre|momifié|liche|pendu/i

function furOf(name: string): [string, string] {
  if (/loup|louve|gris|cendre/i.test(name)) return ['#8f989c', '#5c6569']
  if (/ours/i.test(name)) return ['#5e4029', '#3a2618']
  if (/sanglier/i.test(name)) return ['#4f3d2e', '#2f231a']
  if (/rat/i.test(name)) return ['#77706a', '#4c4642']
  if (/vase|marais|boue/i.test(name)) return ['#5f5c3c', '#3c3a24']
  if (/chien|chienne/i.test(name)) return ['#7c5b3b', '#4f3a25']
  return ['#7a6a55', '#4e4335']
}

/** Détails tirés du texte d'apparence (« voile noir », « lunettes », « bonnet rouge »…). */
function fromText(t: string, f: Figure): void {
  const add = (e: Extra) => !f.extras.includes(e) && f.extras.push(e)
  if (/voile/i.test(t)) f.outfit = 'voile'
  if (/soutane|robe(?! blanche)|bure|moine/i.test(t) && f.outfit !== 'voile') f.outfit = 'robe'
  if (/robe blanche|manteau blanc/i.test(t)) f.tunic = '#ece6d8'
  if (/uniforme|manteau gris/i.test(t)) f.outfit = 'uniforme'
  if (/tablier/i.test(t)) f.outfit = 'tablier'
  if (/tabard/i.test(t)) add('tabard')
  if (/chauve|tonsure|crâne rasé/i.test(t)) f.hairStyle = 'chauve'
  if (/cheveux ras|ras\b|coupés court/i.test(t)) f.hairStyle = 'ras'
  if (/tress/i.test(t)) f.hairStyle = 'tresse'
  if (/cheveux (longs|flottant)|chevelure/i.test(t)) f.hairStyle = 'long'
  if (/barbe/i.test(t)) f.beard = true
  if (/lunettes/i.test(t)) add('lunettes')
  if (/bonnet/i.test(t)) {
    add('bonnet')
    if (/bonnet rouge/i.test(t)) f.hat = '#a8322a'
  }
  if (/perruque/i.test(t)) f.hair = '#d9d5cc'
  if (/gris acier|cheveux gris|cheveux blancs/i.test(t)) f.hair = '#9a9a9a'
  if (/cheveux noirs/i.test(t)) f.hair = '#1a1410'
  if (/farine/i.test(t)) f.hair = '#e8e4da'
  if (/cicatrice/i.test(t)) add('cicatrice')
  if (/bagues/i.test(t)) add('bagues')
  if (/dents en or/i.test(t)) add('dents_or')
  if (/ambre/i.test(t)) add('ambre')
  if (/plume/i.test(t)) add('plume')
  if (/mouillé|ruisselant|trempé/i.test(t)) add('goutte')
  if (/cou (tordu|brisé)|corde/i.test(t) && f.body === 'humain') add('tete_penchee')
  if (/très grand|grande?\b|immense/i.test(t)) f.scale *= 1.05
  if (/minuscule|petite?\b/i.test(t)) f.scale *= 0.88
  if (/trapu|large|gras|joufflu|gonflé|bras immenses/i.test(t)) f.bloated = true
  if (/voûté|voutée/i.test(t)) f.scale *= 0.97
  if (/yeux (presque )?blancs|laiteux/i.test(t)) f.eyes = '#eef0ee'
  if (/eau qui coule|ruisselle/i.test(t)) add('goutte')
  if (/géant|colossal/i.test(t) && f.body === 'humain') f.scale *= 1.22
  if (/couronne/i.test(t)) {
    add('couronne')
    f.helmet = false
    if (/couronne d'algues/i.test(t)) f.crown = '#4f7a46'
    else if (/couronne de racines/i.test(t)) f.crown = '#6b4a2a'
  }
  if (/mort depuis|mort-vivant|morte à/i.test(t) && !/silhouette verdâtre|translucide/i.test(t)) {
    f.skin = UNDEAD_SKIN
    f.eyes = '#eef4f6'
    f.glow = true
  }
  if (/corps de tourbe|tourbe noire/i.test(t)) {
    f.skin = PEAT
    f.hairStyle = 'chauve'
    add('racines')
  }
  if (/yeux d'ambre/i.test(t)) {
    f.eyes = '#ffb030'
    f.glow = true
  }
  if (f.ears === 'pointues' && f.outfit === 'capuche') f.outfit = 'tunique'
}

/** Apparence complète d'un combattant ou d'un PNJ. */
export function lookFor(i: LookInput): Figure {
  const h = hash(i.name)
  const tunics: Record<LookInput['side'], string[]> = {
    joueur: ['#2f5d8a', '#3b6e4f', '#7a3b2e', '#5a3f73'],
    allie: ['#3f6f5a', '#4d6b3a', '#355f6e', '#6a5a3a'],
    ennemi: ['#6e2f26', '#5a3a2a', '#4a3b30', '#3d2f3a'],
  }
  const weapon = weaponOf(i.attacks)
  const [fur, furDark] = furOf(i.name)
  const f: Figure = {
    body: 'humain',
    scale: 1,
    weapon,
    tunic: tunics[i.side][h % tunics[i.side].length],
    cloak: i.side === 'ennemi' ? '#2a1d18' : i.isPlayer ? '#5a3c22' : '#2e3b33',
    hair: ['#2a1d14', '#5b3a22', '#a8742f', '#d8c08a', '#3c3c3c'][(h >>> 3) % 5],
    skin: ['#f0cfa6', '#d9a87c', '#b07a52', '#8a5a3a'][(h >>> 6) % 4],
    eyes: '#1a1410',
    hat: '#5a3c22',
    fur,
    furDark,
    helmet: i.ac >= 15 || (h >>> 9) % 4 === 0,
    shield: i.ac >= 16,
    outfit: weapon === 'baton' ? 'robe' : i.ac >= 15 ? 'armure' : weapon === 'dague' || weapon === 'arc' ? 'capuche' : 'tunique',
    hairStyle: (['court', 'court', 'long', 'ras'] as HairStyle[])[(h >>> 12) % 4],
    beard: (h >>> 15) % 4 === 0,
    ears: 'normales',
    tusks: false,
    bloated: false,
    ghost: false,
    glow: false,
    hairless: false,
    heavy: false,
    mouth: 'crocs',
    extras: [],
    crown: '#d8b04a',
  }
  const text = `${i.name} ${i.text ?? ''}`
  const monsterKey = i.refId?.startsWith('monstre:') ? i.refId.slice(8) : undefined
  const preset = monsterKey ? MONSTER_LOOKS[monsterKey] : undefined
  if (preset) {
    Object.assign(f, preset, { extras: [...(preset.extras ?? [])] })
    if (preset.body !== 'humain') f.helmet = false
    if (preset.body === 'humain' && !preset.outfit && f.outfit === 'armure' && !preset.helmet) f.outfit = 'tunique'
    if (preset.body === 'humain') fromText(i.text ?? '', f)
    return f
  }
  // Compagnon animal, bête reconnue, ou silhouette particulière
  const person = i.isPlayer || !!i.peopleId
  const named = person || !!i.refId?.startsWith('pnj:')
  const bodyWord = person ? undefined : BODY_WORDS.find(([re]) => re.test(text))
  if (i.animal || (!bodyWord && (i.personality === 'bete_sauvage' || BEAST_WORDS.test(i.name)))) {
    f.body = 'quadrupede'
    f.heavy = i.heavy ?? HEAVY_WORDS.test(text)
    f.helmet = false
    if (/sans poils|glabre/i.test(text)) f.hairless = true
    if (GHOST_WORDS.test(i.text ?? '') || /brume/i.test(i.text ?? '')) f.ghost = true
    return f
  }
  if (bodyWord && !(i.side !== 'ennemi' && !i.refId?.startsWith('monstre:') && bodyWord[1].body === 'colosse')) {
    Object.assign(f, bodyWord[1])
    f.helmet = false
    return f
  }
  // Humain (ou autre race) : peuple, puis détails de la fiche
  const people = i.peopleId ? PEOPLE_LOOKS[i.peopleId] : undefined
  if (people) {
    const p = people(h)
    const keepArmor = f.outfit === 'armure'
    Object.assign(f, p, { extras: [...f.extras, ...(p.extras ?? [])] })
    if (keepArmor) f.outfit = 'armure'
  }
  const raceText = `${i.peopleText ?? ''} ${i.text ?? ''}`
  for (const [re, look] of RACE_WORDS) if (re.test(raceText)) Object.assign(f, look)
  const own = i.side === 'ennemi' && !named ? text : (i.text ?? '')
  if (GHOST_WORDS.test(own)) {
    f.ghost = true
    f.glow = true
    f.eyes = '#d8f2ff'
  } else if (!named && UNDEAD_WORDS.test(own)) {
    f.skin = UNDEAD_SKIN
    f.eyes = '#eef4f6'
    f.outfit = f.outfit === 'armure' ? 'armure' : 'haillons'
  }
  fromText(i.text ?? '', f)
  return f
}

/** Hauteur de la barre de vie au-dessus de la figurine. */
export function topOf(f: Figure): number {
  const base: Record<Body, number> = { humain: -47, quadrupede: -30, serpent: -44, poisson: -26, araignee: -30, crabe: -26, heron: -50, nuee_sangsues: -22, nuee_corbeaux: -44, feu: -42, colosse: -50 }
  const extra = f.body === 'humain' && f.outfit === 'robe' && !f.helmet ? -6 : 0
  return (base[f.body] + extra) * (f.body === 'quadrupede' && f.heavy ? 1.25 : f.scale)
}

// ---------------------------------------------------------------------------
// Dessins
// ---------------------------------------------------------------------------

/** Dégradés, motifs et filtres partagés (à placer une fois dans le <svg>). */
export function FigureDefs() {
  return (
    <>
      <pattern id="iso-mail" width="2" height="2" patternUnits="userSpaceOnUse">
        <rect width="2" height="2" fill="#7d878e" />
        <circle cx="1" cy="1" r="0.6" fill="#4e575d" />
      </pattern>
      <radialGradient id="fig-wisp" cx="0.5" cy="0.5" r="0.5">
        <stop offset="0" stopColor="#ffffff" />
        <stop offset="0.35" stopColor="#bfe4ff" />
        <stop offset="1" stopColor="#3a7ad0" stopOpacity="0" />
      </radialGradient>
      <radialGradient id="fig-halo" cx="0.5" cy="0.5" r="0.5">
        <stop offset="0" stopColor="#9fd0ff" stopOpacity="0.45" />
        <stop offset="1" stopColor="#9fd0ff" stopOpacity="0" />
      </radialGradient>
      <linearGradient id="fig-bronze" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stopColor="#c99a55" />
        <stop offset="1" stopColor="#6a4a26" />
      </linearGradient>
      <filter id="fig-ghost">
        <feColorMatrix type="matrix" values="0.5 0.2 0.3 0 0.05  0.3 0.5 0.3 0 0.12  0.3 0.3 0.6 0 0.22  0 0 0 0.62 0" />
      </filter>
      <filter id="iso-grey">
        <feColorMatrix type="saturate" values="0.1" />
      </filter>
    </>
  )
}

function WeaponShape({ w }: { w: Weapon }) {
  switch (w) {
    case 'arc':
      return (
        <g>
          <path d="M11 -37 Q20 -24 11 -11" fill="none" stroke="#7a5230" strokeWidth={2} strokeLinecap="round" />
          <path d="M11 -37 L11 -11" stroke="#e8e0cc" strokeWidth={0.6} />
        </g>
      )
    case 'arbalete':
      return (
        <g>
          <path d="M3 -18.5 L16 -18.5" stroke="#5a3a22" strokeWidth={2.4} strokeLinecap="round" />
          <path d="M14.5 -24 Q17 -18.5 14.5 -13" fill="none" stroke="#3a3632" strokeWidth={1.6} />
          <path d="M14.5 -24 L11 -18.5 L14.5 -13" fill="none" stroke="#d8d0bc" strokeWidth={0.5} />
          <path d="M16 -18.5 L19 -18.5" stroke="#c9ced2" strokeWidth={1} />
        </g>
      )
    case 'baton':
      return (
        <g>
          <path d="M9 -8 L12 -42" stroke="#6b4a2b" strokeWidth={2.2} strokeLinecap="round" />
          <circle cx={12} cy={-43} r={2.6} fill="#8fd0e0" stroke="#3a6f80" strokeWidth={0.8} />
        </g>
      )
    case 'dague':
      return <path d="M9 -17 L14 -25" stroke="#d5dbe0" strokeWidth={2} strokeLinecap="round" />
    case 'masse':
      return (
        <g>
          <path d="M9 -16 L14 -30" stroke="#5a3a22" strokeWidth={2.4} strokeLinecap="round" />
          <circle cx={14.5} cy={-31} r={3.4} fill="#6b5844" stroke="#3a2c1e" strokeWidth={0.8} />
        </g>
      )
    case 'lance':
      return (
        <g>
          <path d="M8 -6 L15 -44" stroke="#6b4a2b" strokeWidth={1.8} strokeLinecap="round" />
          <path d="M15 -46 L13.2 -38.5 L16.8 -38.5 Z" fill="#b08a4a" />
        </g>
      )
    case 'cloche':
      return (
        <g>
          <path d="M9.5 -17 L10.5 -13" stroke="#5a4a2a" strokeWidth={0.8} />
          <path d="M7.5 -8 Q7.5 -13 10.5 -13 Q13.5 -13 13.5 -8 Z" fill="#a8873f" stroke="#5a4a2a" strokeWidth={0.6} />
          <path d="M9 -10.5 L11.6 -9.6" stroke="#3a2a12" strokeWidth={0.7} />
          <circle cx={10.5} cy={-7.4} r={0.9} fill="#5a4a2a" />
        </g>
      )
    case 'griffes':
      return <path d="M10 -16 l3 1 M10 -17 l3.4 -0.6 M9.6 -15.4 l2 2" stroke="#1a1410" strokeWidth={0.8} strokeLinecap="round" />
    case 'aucune':
      return null
    default:
      return (
        <g>
          <path d="M9 -17 L16 -36" stroke="#dfe5ea" strokeWidth={2.2} strokeLinecap="round" />
          <path d="M6.6 -19.5 L12 -16" stroke="#8a6a3a" strokeWidth={2} strokeLinecap="round" />
        </g>
      )
  }
}

function Hair({ f }: { f: Figure }) {
  switch (f.hairStyle) {
    case 'chauve':
      return <ellipse cx={-1.5} cy={-37} rx={2.2} ry={1} fill="rgba(255,255,255,.25)" />
    case 'ras':
      return <path d="M-5.6 -33.6 A5.6 5.6 0 0 1 5.6 -33.6 Q0 -36.6 -5.6 -33.6 Z" fill={f.hair} />
    case 'long':
      return (
        <g>
          <path d="M-5.8 -33 Q-8.4 -25 -6.2 -21 L-2.6 -23.5 Q-4 -29 -3.2 -34 Z" fill={f.hair} />
          <path d="M-5.8 -32.5 Q-6 -39.5 0 -39 Q6 -39.5 5.8 -33 Q3 -36 -1 -35.5 Q-4 -35 -5.8 -32.5 Z" fill={f.hair} />
        </g>
      )
    case 'tresse':
      return (
        <g>
          {[0, 1, 2, 3].map((k) => (
            <circle key={k} cx={-5.6 - k * 0.3} cy={-30 + k * 2.6} r={1.5 - k * 0.15} fill={f.hair} />
          ))}
          <path d="M-5.8 -32.5 Q-6 -39.5 0 -39 Q6 -39.5 5.8 -33 Q3 -36 -1 -35.5 Q-4 -35 -5.8 -32.5 Z" fill={f.hair} />
        </g>
      )
    default:
      return <path d="M-5.8 -32.5 Q-6 -39.5 0 -39 Q6 -39.5 5.8 -33 Q3 -36 -1 -35.5 Q-4 -35 -5.8 -32.5 Z" fill={f.hair} />
  }
}

function Head({ f }: { f: Figure }) {
  const has = (e: Extra) => f.extras.includes(e)
  return (
    <g transform={has('tete_penchee') ? 'rotate(28 0 -28)' : undefined}>
      {f.ears === 'pointues' && <path d="M-2 -33.5 L-8 -38.5 L-3.6 -30.5 Z" fill={f.skin} stroke="rgba(0,0,0,.2)" strokeWidth={0.4} />}
      {f.ears === 'grandes' && <path d="M-2.4 -34 L-10 -36 L-3.6 -29.5 Z" fill={f.skin} stroke="rgba(0,0,0,.2)" strokeWidth={0.4} />}
      <circle cx={0} cy={-33} r={5.6} fill={f.skin} />
      {f.outfit === 'voile' ? (
        <path d="M-6.6 -31 Q-7.4 -41 0 -40.6 Q6.8 -40.4 6.4 -34 Q4 -37.4 0.6 -37 Q-2.4 -35.6 -2.8 -31 L-3 -22 L-8 -20 Z" fill="#141216" stroke="rgba(255,255,255,.08)" strokeWidth={0.5} />
      ) : f.helmet ? (
        <g>
          <path d="M-6 -33 A6 6 0 0 1 6 -33 L6 -31.5 L-6 -31.5 Z" fill="#8a949b" stroke="#4e575d" strokeWidth={0.6} />
          <rect x={1.6} y={-34} width={1.3} height={5} fill="#6d767c" />
        </g>
      ) : f.outfit === 'capuche' ? (
        <path d="M-7 -30 Q-8 -41 0 -40.5 Q7 -40 6.8 -33 Q4 -37 0.5 -36.5 Q-2 -35 -2.5 -30 Z" fill={f.cloak} stroke="rgba(0,0,0,.3)" strokeWidth={0.5} />
      ) : (
        <Hair f={f} />
      )}
      {has('bonnet') && !f.helmet && <path d="M-6 -34.5 Q-5 -42 1 -41.5 Q6 -41 6.2 -35 Q0 -37 -6 -34.5 Z" fill={f.hat} stroke="rgba(0,0,0,.25)" strokeWidth={0.5} />}
      {f.outfit === 'robe' && !f.helmet && f.weapon === 'baton' && <path d="M-6.4 -36 L0 -47 L6.4 -36 Q0 -38 -6.4 -36 Z" fill={f.tunic} stroke="rgba(0,0,0,.25)" strokeWidth={0.5} />}
      {has('couronne') && (
        <path d="M-5.4 -37.2 L-4.6 -41.6 L-2.4 -38.8 L0 -42.6 L2.4 -38.8 L4.6 -41.6 L5.4 -37.2 Q0 -38.6 -5.4 -37.2 Z" fill={f.crown} stroke="rgba(0,0,0,.35)" strokeWidth={0.5} />
      )}
      {f.beard && <path d="M0.4 -30.6 Q2.6 -24.4 6 -28.6 Q5.8 -30.6 4.6 -31 Q2.6 -29.4 0.4 -30.6 Z" fill={f.hair} />}
      {/* visage */}
      {f.glow && <circle cx={2.8} cy={-33} r={2.6} fill={f.eyes} opacity={0.35} />}
      <circle cx={2.8} cy={-33} r={f.glow ? 1.1 : 0.85} fill={f.eyes} />
      <path d="M1.6 -34.8 L4.2 -35.2" stroke="rgba(0,0,0,.45)" strokeWidth={0.6} strokeLinecap="round" />
      <path d="M2.6 -30.2 L4.6 -30.4" stroke={has('dents_or') ? '#e0b040' : 'rgba(90,40,30,.6)'} strokeWidth={has('dents_or') ? 1 : 0.6} strokeLinecap="round" />
      {f.tusks && <path d="M3.4 -30 L3.8 -32 L4.4 -30 Z M5 -30.2 L5.4 -32 L5.9 -30.4 Z" fill="#f4ecd8" />}
      <circle cx={5.3} cy={-32.2} r={0.9} fill={f.skin} stroke="rgba(0,0,0,.15)" strokeWidth={0.3} />
      {has('lunettes') && (
        <g fill="none" stroke="#2a2a2a" strokeWidth={0.6}>
          <circle cx={2.8} cy={-33} r={1.8} />
          <path d="M4.6 -33 L5.8 -33.2 M1 -33 L-3 -33.6" />
        </g>
      )}
      {has('cicatrice') && <path d="M-2 -29 L1 -27.4" stroke="#a8584a" strokeWidth={0.7} />}
      {has('plume') && <path d="M-3.6 -36 Q-7 -42 -4 -45" stroke="#e8e0cc" strokeWidth={1} fill="none" />}
    </g>
  )
}

function Humanoid({ f }: { f: Figure }) {
  const has = (e: Extra) => f.extras.includes(e)
  const long = f.outfit === 'robe' || f.outfit === 'voile'
  const coat = f.outfit === 'uniforme'
  const torsoScale = f.bloated ? 'scale(1.22,1)' : undefined
  const bare = f.outfit === 'haillons'
  return (
    <g>
      {/* cape */}
      {f.outfit !== 'uniforme' && <path d="M-6.5 -27 Q-11 -16 -9.5 -5 L-2 -7 Z" fill={f.cloak} />}
      {has('cape_boue') && <path d="M-9 -12 l1.5 -1 l1 1.4 M-8 -8 l2 0.4" stroke="#6b5a3a" strokeWidth={1.4} strokeLinecap="round" />}
      {/* jambes et bottes */}
      {!long && (
        <g>
          <rect x={-4.6} y={-13} width={3.6} height={11} rx={1.2} fill={bare ? f.skin : '#3a3229'} />
          <rect x={1} y={-13} width={3.6} height={11} rx={1.2} fill={bare ? f.skin : '#2f2822'} />
          <rect x={-5} y={-5} width={4.4} height={3.4} rx={1} fill="#1d1712" />
          <rect x={0.8} y={-5} width={4.4} height={3.4} rx={1} fill="#1d1712" />
        </g>
      )}
      {f.shield && (
        <g>
          <ellipse cx={-7} cy={-19} rx={4.4} ry={6.4} fill="#7a5a34" stroke="#3a2a18" strokeWidth={1} />
          <circle cx={-7} cy={-19} r={1.3} fill="#c9b07a" />
        </g>
      )}
      {/* bras arrière */}
      <path d="M-4.5 -25 L-7 -15" stroke={bare ? f.skin : f.tunic} strokeWidth={3.4} strokeLinecap="round" />
      {/* torse */}
      <g transform={torsoScale}>
        {long ? (
          <g>
            <path d="M-6 -28 Q0 -30 6 -28 L8.5 -3 Q0 -1 -8.5 -3 Z" fill={f.outfit === 'voile' ? '#1c1a20' : f.tunic} />
            <path d="M0 -27 L0 -3" stroke="rgba(0,0,0,.18)" strokeWidth={0.8} />
            {f.weapon === 'baton' && <path d="M-8.5 -3 Q0 -1 8.5 -3 L8.3 -4.6 Q0 -2.6 -8.3 -4.6 Z" fill="#c9a84a" opacity={0.8} />}
          </g>
        ) : coat ? (
          <g>
            <path d="M-6 -28 Q0 -30 6 -28 L7.5 -7 Q0 -5.5 -7.5 -7 Z" fill={f.tunic} />
            <path d="M-2.6 -28.6 L0 -25 L2.6 -28.6" fill="none" stroke="rgba(0,0,0,.35)" strokeWidth={0.8} />
            {[-24, -20.5, -17, -13.5].map((y) => (
              <circle key={y} cx={1.4} cy={y} r={0.6} fill="#d8c070" />
            ))}
          </g>
        ) : bare ? (
          <path d="M-6 -28 Q0 -30 6 -28 L7 -11 L4.5 -13 L2.5 -10.5 L0 -13 L-2.5 -10.5 L-4.5 -13 L-7 -11 Z" fill={f.tunic} />
        ) : (
          <path d="M-6 -28 Q0 -30 6 -28 L7 -12 Q0 -10 -7 -12 Z" fill={f.tunic} />
        )}
        {f.outfit === 'tablier' && <path d="M-4.6 -22 L4.6 -22 L5.6 -9 Q0 -8 -5.6 -9 Z" fill="#d8ccb0" stroke="rgba(0,0,0,.15)" strokeWidth={0.5} />}
        {f.outfit === 'armure' && (
          <g>
            <path d="M-5.5 -26 L5.5 -26 L6 -17 L-6 -17 Z" fill="url(#iso-mail)" opacity={0.85} />
            <ellipse cx={-6} cy={-27} rx={3.4} ry={2.4} fill="#9aa4ab" stroke="#4e575d" strokeWidth={0.6} />
            <ellipse cx={6} cy={-27} rx={3.4} ry={2.4} fill="#aab4bb" stroke="#4e575d" strokeWidth={0.6} />
          </g>
        )}
        {has('tabard') && (
          <g>
            <path d="M-3.6 -27.6 L3.6 -27.6 L4 -9 L-4 -9 Z" fill="#17171c" />
            <path d="M0 -23 Q-2 -19.6 0 -18 Q2 -19.6 0 -23 Z" fill="#cfe0ea" />
          </g>
        )}
        <path d="M-6 -28 Q0 -30 6 -28 L6.3 -24 Q0 -26 -6.3 -24 Z" fill="rgba(255,255,255,.12)" />
        {!long && !bare && (
          <g>
            <rect x={-7} y={-16} width={14} height={2.2} fill="#3a2716" />
            <rect x={-1.2} y={-16.3} width={2.4} height={2.8} rx={0.5} fill="#c9a84a" />
          </g>
        )}
        {has('ambre') && [-4, -2, 0, 2, 4].map((x) => <circle key={x} cx={x} cy={-26.4 + Math.abs(x) * 0.25} r={0.9} fill="#e09a2a" stroke="#7a4a10" strokeWidth={0.3} />)}
      </g>
      {has('noeud') && (
        <g>
          <ellipse cx={0} cy={-27.6} rx={3.6} ry={1.3} fill="none" stroke="#a08a5a" strokeWidth={1.2} />
          <path d="M-2.6 -27 Q-4 -22 -2 -17" stroke="#a08a5a" strokeWidth={1} fill="none" />
        </g>
      )}
      {/* arme puis bras avant */}
      <WeaponShape w={f.weapon} />
      <path d="M4.5 -25 L9 -17.5" stroke={bare ? f.skin : f.tunic} strokeWidth={3.4} strokeLinecap="round" />
      <circle cx={9.3} cy={-17} r={1.7} fill={f.weapon === 'griffes' && f.skin !== UNDEAD_SKIN && !f.ghost ? '#1a1410' : f.skin} />
      {has('bagues') && <circle cx={10.2} cy={-16.4} r={0.6} fill="#e0b040" />}
      <Head f={f} />
      {has('goutte') && (
        <g fill="#8cc6e0" opacity={0.85}>
          <ellipse cx={-7.6} cy={-11} rx={0.7} ry={1.1} />
          <ellipse cx={8.6} cy={-9} rx={0.7} ry={1.1} />
          <ellipse cx={-2} cy={-1} rx={6} ry={1.4} opacity={0.4} />
        </g>
      )}
      {has('racines') && (
        <g stroke="#5a4028" strokeWidth={0.9} fill="none" strokeLinecap="round">
          <path d="M-2 -38 Q-4 -43 -2 -46 M1 -39 Q1 -44 3.5 -46 M3.5 -38 Q6 -42 8 -42" />
          <path d="M-4 -2 Q-8 0 -11 -1 M3 -2 Q7 0 10 -0.5" />
        </g>
      )}
    </g>
  )
}

function Quadruped({ f }: { f: Figure }) {
  const big = f.heavy
  const has = (e: Extra) => f.extras.includes(e)
  return (
    <g transform={`scale(${big ? 1.25 : 1})`}>
      {has('brume') && (
        <g fill="#dfe8ee" opacity={0.28}>
          <ellipse cx={-8} cy={-6} rx={10} ry={3} />
          <ellipse cx={8} cy={-3} rx={9} ry={2.4} />
        </g>
      )}
      <path d={big ? 'M-12 -12 Q-14 -13 -14 -15' : f.hairless ? 'M-10.5 -13 Q-15 -12 -17 -16' : 'M-10.5 -13 Q-16 -16 -15 -23'} fill="none" stroke={f.fur} strokeWidth={f.hairless ? 1.6 : 2.6} strokeLinecap="round" />
      <rect x={-9} y={-11} width={2.6} height={10} rx={1} fill={f.furDark} />
      <rect x={-5.5} y={-11} width={2.6} height={10} rx={1} fill={f.fur} />
      <rect x={4} y={-11} width={2.6} height={10} rx={1} fill={f.furDark} />
      <rect x={7.4} y={-11} width={2.6} height={10} rx={1} fill={f.fur} />
      <ellipse cx={0} cy={-13} rx={11} ry={big ? 6.8 : 5.4} fill={f.fur} />
      {!f.hairless && <path d="M-8 -17.4 l1.4 -1.6 l1 1.4 l1.4 -1.8 l1 1.6 l1.4 -1.6 l1 1.4" stroke={f.furDark} strokeWidth={0.6} fill="none" />}
      {f.hairless && <path d="M-6 -14 q2 -1 4 0 M-2 -11 q2 -1 4 0 M3 -14 q2 -1 4 0" stroke="rgba(0,0,0,.3)" strokeWidth={0.6} fill="none" />}
      <ellipse cx={-1} cy={-15.5} rx={8} ry={2.2} fill="rgba(255,255,255,.12)" />
      <ellipse cx={0} cy={-10} rx={8} ry={2} fill={f.furDark} opacity={0.6} />
      {has('boue') && (
        <g fill="#5a4a30" opacity={0.85}>
          <ellipse cx={-5} cy={-10.5} rx={2.4} ry={1.2} />
          <ellipse cx={3} cy={-9.6} rx={2} ry={1} />
          <ellipse cx={-7.8} cy={-3} rx={1.6} ry={0.8} />
        </g>
      )}
      <ellipse cx={10} cy={-18} rx={5.2} ry={4.4} fill={f.fur} />
      <path d="M13 -19.5 L19 -16.5 L13.5 -14.5 Z" fill={f.furDark} />
      <path d="M14 -15.4 l1 1.4 l1 -1.2 l1 1.2" stroke="#f4ecd8" strokeWidth={0.5} fill="none" />
      <circle cx={18.6} cy={-16.6} r={0.9} fill="#14100c" />
      <path d={big ? 'M7.5 -21 a2 2 0 0 1 3.6 -0.6' : 'M7.6 -21 L8.8 -27 L11.2 -21.4 Z'} fill={f.furDark} />
      <circle cx={11.8} cy={-19.2} r={0.95} fill={f.ghost ? '#d8f2ff' : '#f3d36a'} />
    </g>
  )
}

function Serpent({ f }: { f: Figure }) {
  const lamprey = f.mouth === 'ventouse'
  return (
    <g transform={`scale(${f.scale})`}>
      <ellipse cx={-2} cy={-1} rx={14} ry={5} fill="rgba(90,150,180,.35)" stroke="rgba(170,220,235,.5)" strokeWidth={0.8} />
      <path d="M-12 -2 C-14 -12 -3 -14 -1 -22 C1 -30 6 -34 11 -33" fill="none" stroke={f.furDark} strokeWidth={8.4} strokeLinecap="round" />
      <path d="M-12 -2 C-14 -12 -3 -14 -1 -22 C1 -30 6 -34 11 -33" fill="none" stroke={f.fur} strokeWidth={6.6} strokeLinecap="round" />
      <path d="M-10.4 -3 C-12 -11 -1.6 -13 0.4 -21 C2.2 -28 6 -31 10 -31" fill="none" stroke="rgba(255,255,255,.22)" strokeWidth={1.4} strokeLinecap="round" />
      {!lamprey && <path d="M-6 -12 l1 -3 M-2 -17 l1.2 -3 M2 -26 l1.4 -2.6" stroke={f.furDark} strokeWidth={1} />}
      {lamprey ? (
        <g>
          <ellipse cx={13} cy={-33} rx={5} ry={5} fill={f.fur} stroke={f.furDark} strokeWidth={0.8} />
          <circle cx={15} cy={-33} r={3.4} fill="#5a2a2a" />
          {[0, 60, 120, 180, 240, 300].map((a) => (
            <circle key={a} cx={15 + 2.4 * Math.cos((a * Math.PI) / 180)} cy={-33 + 2.4 * Math.sin((a * Math.PI) / 180)} r={0.55} fill="#f4ecd8" />
          ))}
          {[-4, -6.5, -9].map((x) => (
            <circle key={x} cx={13 + x} cy={-31.2 - x * 0.2} r={0.7} fill={f.furDark} />
          ))}
        </g>
      ) : (
        <g>
          <path d="M8 -36.5 Q14 -39 19 -35 L13 -33 Z" fill={f.fur} stroke={f.furDark} strokeWidth={0.6} />
          <path d="M8 -30 Q14 -27 19 -29.6 L13 -32.4 Z" fill={f.furDark} />
          <path d="M13.5 -34.4 l1 1.4 l1 -1.6 l1 1.6 l1 -1.4 M13.5 -31.6 l1 -1.2 l1 1.2 l1 -1.2" stroke="#f4ecd8" strokeWidth={0.6} fill="none" />
          <circle cx={10.6} cy={-35.6} r={0.9} fill="#e8d36a" />
        </g>
      )}
    </g>
  )
}

function Fish({ f }: { f: Figure }) {
  return (
    <g transform={`scale(${f.scale})`}>
      <path d="M-14 -9 L-21 -15 L-20 -3 Z" fill={f.furDark} />
      <ellipse cx={0} cy={-9} rx={14} ry={6.4} fill={f.fur} />
      <ellipse cx={1} cy={-6} rx={11} ry={2.6} fill="#c9c2a8" opacity={0.55} />
      <path d="M-6 -15 Q-1 -21 4 -15 Z" fill={f.furDark} />
      <path d="M-4 -10 l2 -1 M0 -11 l2 -1 M-8 -9 l2 -1" stroke={f.furDark} strokeWidth={0.6} />
      <circle cx={9.6} cy={-11} r={1.1} fill="#e8d36a" />
      <path d="M13.6 -8.2 L9 -7.4" stroke="#2a2018" strokeWidth={0.8} />
      <path d="M12 -9 Q20 -10 23 -4 M12 -8 Q18 -4 21 1 M11 -10 Q17 -15 22 -14" stroke={f.furDark} strokeWidth={0.9} fill="none" strokeLinecap="round" />
      <ellipse cx={0} cy={-3.4} rx={18} ry={4} fill="rgba(70,130,160,.55)" />
      <path d="M-14 -4 q4 -1.6 8 0 q4 1.6 8 0 q4 -1.6 8 0" stroke="rgba(190,230,240,.6)" strokeWidth={0.7} fill="none" />
    </g>
  )
}

function Spider({ f }: { f: Figure }) {
  const legs = [
    [-3, -10, -13, -26, -22, -2],
    [-2, -10, -8, -28, -16, 2],
    [2, -10, 8, -28, 14, 2],
    [3, -10, 14, -26, 23, -2],
    [-3, -9, -14, -22, -24, 4],
    [-1, -9, -5, -24, -9, 5],
    [1, -9, 6, -24, 9, 5],
    [3, -9, 15, -22, 25, 3],
  ]
  return (
    <g transform={`scale(${f.scale})`}>
      {legs.map(([ax, ay, kx, ky, fx, fy], i) => (
        <g key={i}>
          <path d={`M${ax} ${ay} L${kx} ${ky} L${fx} ${fy}`} fill="none" stroke={i < 4 ? f.furDark : f.fur} strokeWidth={1} strokeLinejoin="round" />
          <ellipse cx={fx} cy={fy + 0.6} rx={2} ry={0.7} fill="rgba(170,220,235,.35)" />
        </g>
      ))}
      <ellipse cx={-4} cy={-11} rx={5.6} ry={4} fill={f.fur} />
      <path d="M-8 -12 l2 -1.4 l2 1.4 l2 -1.4" stroke={f.furDark} strokeWidth={0.6} fill="none" />
      <ellipse cx={2.4} cy={-10.6} rx={3.2} ry={2.6} fill={f.furDark} />
      {[0, 1, 2].map((k) => (
        <circle key={k} cx={3.6 + k * 0.9} cy={-11.4 + (k % 2) * 0.8} r={0.5} fill="#ff6a4a" />
      ))}
      <path d="M-20 -26 L18 -30" stroke="rgba(230,230,220,.35)" strokeWidth={0.4} />
    </g>
  )
}

function Crab({ f }: { f: Figure }) {
  return (
    <g transform={`scale(${f.scale})`}>
      {[-9, -5, -1].map((x, i) => (
        <path key={`l${i}`} d={`M${x} -6 L${x - 4} -3 L${x - 5} 0`} stroke={f.furDark} strokeWidth={1.3} fill="none" />
      ))}
      {[3, 7].map((x, i) => (
        <path key={`r${i}`} d={`M${x} -6 L${x + 3} -3 L${x + 4} 0`} stroke={f.furDark} strokeWidth={1.3} fill="none" />
      ))}
      <ellipse cx={-1} cy={-10} rx={12} ry={6.6} fill={f.fur} stroke={f.furDark} strokeWidth={0.8} />
      <path d="M-11 -11 Q-1 -17 9 -11" stroke="rgba(0,0,0,.18)" strokeWidth={0.7} fill="none" />
      {[
        [-6, -14],
        [-2, -15.5],
        [2, -14.6],
        [-8, -10],
        [5, -11],
      ].map(([x, y], i) => (
        <polygon key={i} points={`${x},${y} ${x + 1.2},${y - 2.6} ${x + 2.2},${y}`} fill="#f6fbff" stroke="#b8c8d0" strokeWidth={0.3} />
      ))}
      <path d="M6 -13 L8 -18 M9 -12 L11.4 -16.4" stroke={f.furDark} strokeWidth={0.8} />
      <circle cx={8} cy={-18.4} r={1} fill="#14100c" />
      <circle cx={11.6} cy={-16.8} r={1} fill="#14100c" />
      <path d="M9 -8 L14 -11" stroke={f.furDark} strokeWidth={1.8} />
      <path d="M13 -13.6 Q20 -16 21 -10 L16.4 -11 L20 -8.6 Q16 -6 13 -9 Z" fill={f.fur} stroke={f.furDark} strokeWidth={0.7} />
      <path d="M9 -6 L13 -5" stroke={f.furDark} strokeWidth={1.6} />
      <path d="M12.4 -7 Q17 -8 17.6 -4 L14.6 -4.4 L16.8 -2.4 Q14 -1 12.4 -3.4 Z" fill={f.fur} stroke={f.furDark} strokeWidth={0.6} />
    </g>
  )
}

function Heron({ f }: { f: Figure }) {
  const has = (e: Extra) => f.extras.includes(e)
  return (
    <g transform={`scale(${f.scale})`}>
      <path d="M-2 -2 L-1 -16 M2 -2 L1.4 -16" stroke={f.furDark} strokeWidth={1.2} />
      <path d="M-4 -1 L0 -2 M0 -1 L4 -2" stroke={f.furDark} strokeWidth={0.8} />
      <ellipse cx={-1.6} cy={-20} rx={8} ry={5} fill="url(#fig-bronze)" />
      <path d="M-9 -20 Q-12 -17 -14 -14 L-7 -18 Z" fill={f.furDark} />
      <path d="M-6 -22 Q-2 -26 3 -22" stroke="rgba(0,0,0,.25)" strokeWidth={0.6} fill="none" />
      <path d="M4 -22 C8 -26 2 -32 5 -38" fill="none" stroke={f.fur} strokeWidth={2.6} strokeLinecap="round" />
      <ellipse cx={6} cy={-39.6} rx={3.2} ry={2.5} fill={f.fur} />
      <path d="M8.6 -40 L18 -38 L8.6 -38.4 Z" fill="#c9a050" stroke={f.furDark} strokeWidth={0.4} />
      <path d="M4.2 -41.6 Q1 -43 -1.6 -41.4" stroke={f.furDark} strokeWidth={0.8} fill="none" />
      {f.glow && <circle cx={7} cy={-40.2} r={2} fill={f.eyes} opacity={0.4} />}
      <circle cx={7} cy={-40.2} r={0.8} fill={f.eyes} />
      {has('patine') && (
        <g fill="#5f9a7a" opacity={0.75}>
          <ellipse cx={-4} cy={-19} rx={1.6} ry={0.9} />
          <ellipse cx={1} cy={-17.6} rx={1.2} ry={0.7} />
          <ellipse cx={4.6} cy={-30} rx={0.9} ry={1.3} />
        </g>
      )}
    </g>
  )
}

function Leeches({ f }: { f: Figure }) {
  const worms = [
    [-8, -4, 0],
    [-3, -6, 40],
    [3, -5, -30],
    [7, -3, 20],
    [-5, -9, -50],
    [1, -10, 70],
    [5, -8, 10],
    [-1, -3, -10],
    [-9, -8, 30],
    [3, -13, -20],
  ]
  return (
    <g>
      <ellipse cx={0} cy={-2} rx={13} ry={4.4} fill="#2a2a1c" opacity={0.7} />
      <path d="M-11 -2 Q-6 -16 0 -15 Q7 -16 11 -2 Z" fill={f.furDark} opacity={0.55} />
      {worms.map(([x, y, a], i) => (
        <path key={i} d={`M${x - 3} ${y} q1.5 -2 3 0 q1.5 2 3 0`} transform={`rotate(${a} ${x} ${y})`} stroke={i % 2 ? f.fur : '#4a3a2e'} strokeWidth={2.2} fill="none" strokeLinecap="round" />
      ))}
      {[
        [-2, -15],
        [4, -14],
      ].map(([x, y], i) => (
        <circle key={i} cx={x} cy={y} r={0.6} fill="#c03a2a" />
      ))}
    </g>
  )
}

function Crows({ f }: { f: Figure }) {
  const birds = [
    [-8, -10, 1],
    [6, -16, 0.9],
    [-2, -26, 1],
    [9, -32, 0.8],
    [-10, -36, 0.75],
  ]
  return (
    <g>
      <ellipse cx={0} cy={-1} rx={12} ry={4} fill="rgba(0,0,0,.25)" />
      {birds.map(([x, y, k], i) => (
        <g key={i} transform={`translate(${x},${y}) scale(${k})`}>
          <ellipse cx={0} cy={0} rx={4.2} ry={2.4} fill={f.fur} />
          <circle cx={3.8} cy={-1.4} r={1.8} fill={f.fur} />
          <path d="M5.4 -1.6 L8 -0.8 L5.4 -0.6 Z" fill="#c9b070" />
          <path d={i % 2 ? 'M-1 -1 L-5 -7 L2 -2 Z' : 'M-1 -1 L-6 3 L2 0 Z'} fill={f.furDark} />
          <path d="M-4 0 L-7 1.4" stroke={f.furDark} strokeWidth={1.2} />
          <circle cx={4.4} cy={-1.8} r={0.45} fill="#f4ecd8" />
        </g>
      ))}
    </g>
  )
}

function Wisp() {
  return (
    <g>
      <ellipse cx={0} cy={0} rx={7} ry={2.6} fill="rgba(140,190,255,.25)" />
      <circle cx={0} cy={-24} r={15} fill="url(#fig-halo)" />
      <path d="M-3 -18 Q-6 -10 -2 -6 Q0 -12 3 -17 Z" fill="#9fd0ff" opacity={0.45} />
      <path d="M0 -36 Q6 -28 4 -22 Q2 -18 0 -18 Q-2 -18 -4 -22 Q-6 -28 0 -36 Z" fill="#cde8ff" opacity={0.75} />
      <circle cx={0} cy={-24} r={6} fill="url(#fig-wisp)" />
      <circle cx={-1.6} cy={-25.4} r={1.4} fill="#ffffff" opacity={0.9} />
    </g>
  )
}

function Colossus({ f }: { f: Figure }) {
  const has = (e: Extra) => f.extras.includes(e)
  return (
    <g transform={`scale(${f.scale})`}>
      <path d="M-6 -2 L-5 -12 L-1 -12 L-1.6 -2 Z M1.6 -2 L1 -12 L5 -12 L6 -2 Z" fill={f.furDark} />
      <path d="M-10 -14 Q-12 -28 -6 -33 Q0 -36 6 -33 Q12 -28 10 -14 Q0 -10 -10 -14 Z" fill={f.fur} />
      <path d="M-8 -26 q3 -2 5 0 M1 -22 q3 -2 6 0 M-6 -18 q4 -1.6 7 0" stroke={f.furDark} strokeWidth={0.9} fill="none" />
      <ellipse cx={-5} cy={-24} rx={2.4} ry={1.6} fill="#5f6b3a" opacity={0.8} />
      <ellipse cx={5} cy={-17} rx={2} ry={1.3} fill="#5f6b3a" opacity={0.8} />
      <path d="M-9 -30 Q-15 -20 -13 -9" stroke={f.fur} strokeWidth={4.4} strokeLinecap="round" fill="none" />
      <path d="M9 -30 Q15 -22 14 -10" stroke={f.fur} strokeWidth={4.4} strokeLinecap="round" fill="none" />
      <path d="M-13 -9 l-1.6 2.4 M-13 -9 l0.4 2.8 M14 -10 l1.6 2.4 M14 -10 l-0.4 2.8" stroke={f.furDark} strokeWidth={1} />
      <ellipse cx={1} cy={-37} rx={5} ry={4.4} fill={f.fur} />
      {f.glow && (
        <g>
          <circle cx={3.2} cy={-37.6} r={2.4} fill={f.eyes} opacity={0.35} />
          <circle cx={-0.6} cy={-37.6} r={2.4} fill={f.eyes} opacity={0.35} />
        </g>
      )}
      <circle cx={3.2} cy={-37.6} r={1} fill={f.eyes} />
      <circle cx={-0.6} cy={-37.6} r={1} fill={f.eyes} />
      {has('racines') && (
        <g stroke="#6b4a2a" strokeWidth={1} fill="none" strokeLinecap="round">
          <path d="M-2 -41 Q-5 -46 -3 -50 M1 -41.4 Q2 -47 5 -49 M4 -40.6 Q8 -44 10 -43" />
          <path d="M-10 -14 Q-14 -10 -16 -11 M10 -14 Q14 -11 17 -12 M-6 -2 Q-10 0 -13 -1" />
        </g>
      )}
    </g>
  )
}

/** La figurine elle-même (sans socle), selon sa silhouette. */
export function FigureBody({ f }: { f: Figure }): ReactElement {
  let body: ReactElement
  switch (f.body) {
    case 'quadrupede':
      body = <Quadruped f={f} />
      break
    case 'serpent':
      body = <Serpent f={f} />
      break
    case 'poisson':
      body = <Fish f={f} />
      break
    case 'araignee':
      body = <Spider f={f} />
      break
    case 'crabe':
      body = <Crab f={f} />
      break
    case 'heron':
      body = <Heron f={f} />
      break
    case 'nuee_sangsues':
      body = <Leeches f={f} />
      break
    case 'nuee_corbeaux':
      body = <Crows f={f} />
      break
    case 'feu':
      body = <Wisp />
      break
    case 'colosse':
      body = <Colossus f={f} />
      break
    default:
      body = (
        <g transform={f.scale !== 1 ? `scale(${f.scale})` : undefined}>
          <Humanoid f={f} />
        </g>
      )
  }
  if (!f.ghost) return body
  return (
    <g>
      <ellipse cx={0} cy={-20} rx={16} ry={22} fill="url(#fig-halo)" />
      <g filter="url(#fig-ghost)" opacity={0.78}>
        {body}
      </g>
    </g>
  )
}

/** Le socle (couleur du camp), l'ombre et la figurine. */
export function Miniature({ f, ring, facing = 1, lying = false, dead = false }: { f: Figure; ring: string; facing?: 1 | -1; lying?: boolean; dead?: boolean }) {
  const floating = f.body === 'feu'
  return (
    <g>
      <ellipse cx={1.5} cy={1.5} rx={14} ry={6.5} fill="rgba(0,0,0,.42)" />
      <ellipse cx={0} cy={1.2} rx={12.5} ry={6.2} fill="#14100c" />
      <ellipse cx={0} cy={0} rx={12.5} ry={6.2} fill="#2a221b" stroke={ring} strokeWidth={2.4} />
      <g transform={lying ? 'translate(0,-2) rotate(-78) scale(0.9)' : `scale(${facing},1)`} filter={dead ? 'url(#iso-grey)' : undefined} opacity={floating && lying ? 0.4 : 1}>
        <FigureBody f={f} />
      </g>
    </g>
  )
}
