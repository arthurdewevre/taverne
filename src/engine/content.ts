/**
 * Contenu de base : classes, historiques, sorts, équipement de départ.
 * Les mondes peuvent ajouter leurs propres objets (bible), mais ces classes
 * garantissent qu'un personnage est toujours jouable.
 */
import type { Abilities, Ability, Attack, Character, CompanionRole, CompanionSpec, Item, NpcState, Spell } from './types'
import { abilityMod, armorClass } from './rules'
import { die, uid } from './dice'

export interface ClassDef {
  name: string
  description: string
  hitDie: number
  primary: Ability[]
  skills: Record<string, number> // rangs de départ
  items: Omit<Item, 'id' | 'quantity'>[]
  equip: Partial<Record<string, number>> // index d'objet -> emplacement (voir buildCharacter)
  spells: string[] // ids de sorts
  baseMp: number
}

const W = (name: string, damage: string, kind: string, value: number, range = 1, longRange?: number): Omit<Item, 'id' | 'quantity'> => ({
  name,
  category: 'arme',
  rarity: 'basique',
  kind,
  damage,
  value,
  range,
  longRange,
  slot: 'mains',
})
const A = (name: string, acBonus: number, slot: Item['slot'], value: number): Omit<Item, 'id' | 'quantity'> => ({
  name,
  category: 'armure',
  rarity: 'basique',
  acBonus,
  slot,
  value,
})

export const CLASSES: ClassDef[] = [
  {
    name: 'Épéiste',
    description: 'Combattant au corps à corps, solide et direct.',
    hitDie: 10,
    primary: ['FOR', 'CON'],
    skills: { 'Armes à une main': 2, Athlétisme: 1, Intimidation: 1, Endurance: 1 },
    items: [W('Épée longue', '1d8', 'une main', 15), A('Cotte de mailles', 4, 'corps', 50), A('Bouclier de bois', 2, 'bras', 10), W('Dague', '1d4', 'une main, finesse', 2)],
    equip: { 0: 1, 1: 0, 2: 0 },
    spells: [],
    baseMp: 0,
  },
  {
    name: 'Épéiste magique',
    description: 'Mêle la lame et les sorts de destruction.',
    hitDie: 8,
    primary: ['FOR', 'INT'],
    skills: { 'Armes à une main': 1, Destruction: 2, Arcanes: 1 },
    items: [W('Épée courte', '1d6', 'une main, finesse', 10), A('Brigandine', 3, 'corps', 35), W('Arbalète légère', '1d8', 'distance', 25, 16, 32)],
    equip: { 0: 1, 1: 0 },
    spells: ['trait-de-feu', 'bouclier-arcanique', 'mains-guerisseuses'],
    baseMp: 6,
  },
  {
    name: 'Rôdeur',
    description: 'Archer, pisteur, à l\'aise hors des murs.',
    hitDie: 10,
    primary: ['DEX', 'SAG'],
    skills: { Visée: 2, Survie: 2, Perception: 1, Discrétion: 1 },
    items: [W('Arc long', '1d8', 'distance', 50, 30, 60), W('Épée courte', '1d6', 'une main, finesse', 10), A('Armure de cuir', 2, 'corps', 10), A('Cape de voyage', 0, 'cape', 2)],
    equip: { 0: 1, 1: 2, 2: 0, 3: 4 },
    spells: [],
    baseMp: 0,
  },
  {
    name: 'Voleur',
    description: 'Discret, habile, dangereux quand on ne le voit pas.',
    hitDie: 8,
    primary: ['DEX', 'CHA'],
    skills: { Discrétion: 2, Crochetage: 2, Escamotage: 1, Tromperie: 1, Acrobatie: 1 },
    items: [W('Rapière', '1d8', 'une main, finesse', 25), W('Dague', '1d4', 'une main, finesse', 2), A('Armure de cuir', 2, 'corps', 10), { name: 'Outils de crochetage', category: 'outil', rarity: 'basique', value: 25 }],
    equip: { 0: 1, 1: 2, 2: 0 },
    spells: [],
    baseMp: 0,
  },
  {
    name: 'Mage',
    description: 'Fragile, savant, capable de plier le réel.',
    hitDie: 6,
    primary: ['INT', 'SAG'],
    skills: { Destruction: 2, Arcanes: 2, Altération: 1, Histoire: 1 },
    items: [W('Bâton', '1d6', 'deux mains', 2), A('Robe épaisse', 1, 'corps', 5), { name: 'Grimoire', category: 'outil', rarity: 'basique', value: 30 }],
    equip: { 0: 1, 1: 0 },
    spells: ['trait-de-feu', 'eclair-de-givre', 'boule-de-feu', 'bouclier-arcanique', 'lumiere', 'detection-de-la-magie'],
    baseMp: 12,
  },
  {
    name: 'Prêtre',
    description: 'Soigne, protège, et parle au nom d\'une puissance.',
    hitDie: 8,
    primary: ['SAG', 'CHA'],
    skills: { Restauration: 2, Religion: 2, Médecine: 1, Persuasion: 1 },
    items: [W('Masse d\'armes', '1d6', 'une main', 5), A('Chemise de mailles', 3, 'corps', 50), A('Bouclier de bois', 2, 'bras', 10), { name: 'Symbole sacré', category: 'bijou', rarity: 'basique', value: 5, slot: 'collier' }],
    equip: { 0: 1, 1: 0, 2: 0, 3: 0 },
    spells: ['mains-guerisseuses', 'benediction', 'flamme-sacree', 'lumiere'],
    baseMp: 8,
  },
  {
    name: 'Barde',
    description: 'Charme, mensonge, et chansons qui ouvrent les portes.',
    hitDie: 8,
    primary: ['CHA', 'DEX'],
    skills: { Persuasion: 2, Représentation: 2, Tromperie: 1, Perspicacité: 1 },
    items: [W('Rapière', '1d8', 'une main, finesse', 25), A('Armure de cuir', 2, 'corps', 10), { name: 'Luth', category: 'outil', rarity: 'basique', value: 35 }],
    equip: { 0: 1, 1: 0 },
    spells: ['charme', 'moquerie-cruelle', 'mains-guerisseuses'],
    baseMp: 6,
  },
]

export const BACKGROUNDS = ['Soldat déserteur', 'Orphelin des docks', 'Novice défroqué', 'Fils ou fille de marchand ruiné', 'Chasseur de primes', 'Érudit banni', 'Ancien forçat', 'Noble déchu', 'Contrebandier', 'Pèlerin']

// Grimoire : six écoles (annexe H)
export const SPELLS: Spell[] = [
  { id: 'trait-de-feu', name: 'Trait de feu', school: 'Destruction', rank: 'Novice', dice: '1d10', cost: 1, range: 24, effect: 'degats', description: 'Un trait de flammes frappe une cible (attaque de sort).' },
  { id: 'eclair-de-givre', name: 'Éclair de givre', school: 'Destruction', rank: 'Novice', dice: '1d8', cost: 1, range: 12, save: 'CON', effect: 'degats', condition: 'ralenti', description: 'Rayon glacé ; la cible ralentie perd 2 cases de déplacement.' },
  { id: 'boule-de-feu', name: 'Boule de feu', school: 'Destruction', rank: 'Adepte', dice: '6d6', cost: 5, range: 30, area: { shape: 'cercle', size: 4 }, save: 'DEX', effect: 'degats', description: 'Explosion en cercle de 4 cases de rayon ; sauvegarde DEX pour moitié.' },
  { id: 'souffle-de-flammes', name: 'Souffle de flammes', school: 'Destruction', rank: 'Apprenti', dice: '3d6', cost: 2, range: 3, area: { shape: 'cone', size: 3 }, save: 'DEX', effect: 'degats', description: 'Cône de flammes de 3 cases.' },
  { id: 'eclair', name: 'Éclair', school: 'Destruction', rank: 'Adepte', dice: '6d6', cost: 5, range: 20, area: { shape: 'ligne', size: 20 }, save: 'DEX', effect: 'degats', description: 'Ligne de foudre de 20 cases.' },
  { id: 'mains-guerisseuses', name: 'Mains guérisseuses', school: 'Restauration', rank: 'Novice', dice: '1d4', cost: 1, range: 1, effect: 'soin', description: 'Soigne 1d4 + modificateur de SAG au toucher.' },
  { id: 'benediction', name: 'Bénédiction', school: 'Restauration', rank: 'Novice', dice: '1d4', cost: 1, range: 6, effect: 'etat', condition: 'béni', description: 'Un allié gagne +1d4 à ses jets jusqu\'à la fin du combat.' },
  { id: 'flamme-sacree', name: 'Flamme sacrée', school: 'Restauration', rank: 'Novice', dice: '1d8', cost: 1, range: 12, save: 'DEX', effect: 'degats', description: 'Une lumière brûlante tombe sur la cible.' },
  { id: 'bouclier-arcanique', name: 'Bouclier arcanique', school: 'Altération', rank: 'Novice', dice: '0', cost: 1, range: 0, effect: 'etat', condition: 'protégé', description: '+5 CA jusqu\'au début de votre prochain tour.' },
  { id: 'lumiere', name: 'Lumière', school: 'Altération', rank: 'Novice', dice: '0', cost: 0, range: 1, effect: 'utilitaire', description: 'Un objet brille comme une torche pendant une heure.' },
  { id: 'charme', name: 'Charme', school: 'Illusion', rank: 'Novice', dice: '0', cost: 2, range: 6, save: 'SAG', effect: 'etat', condition: 'charmé', description: 'La cible vous considère comme un ami pendant une heure.' },
  { id: 'moquerie-cruelle', name: 'Moquerie cruelle', school: 'Illusion', rank: 'Novice', dice: '1d4', cost: 0, range: 12, save: 'SAG', effect: 'degats', description: 'Une insulte chargée de magie ; la cible a un désavantage à sa prochaine attaque.' },
  { id: 'loup-spectral', name: 'Loup spectral', school: 'Invocation', rank: 'Apprenti', dice: '1d6', cost: 3, range: 6, effect: 'utilitaire', description: 'Invoque un loup spectral qui combat à vos côtés.' },
  { id: 'detection-de-la-magie', name: 'Détection de la magie', school: 'Divination', rank: 'Novice', dice: '0', cost: 1, range: 6, effect: 'utilitaire', description: 'Perçoit la magie à proximité.' },
]

export function spellById(id: string): Spell | undefined {
  return SPELLS.find((s) => s.id === id)
}

/** 4d6, on garde les 3 meilleurs. */
export function rollAbilities(): Abilities {
  const roll = () => {
    const r = [die(6), die(6), die(6), die(6)].sort((a, b) => b - a)
    return r[0] + r[1] + r[2]
  }
  return { FOR: roll(), DEX: roll(), CON: roll(), INT: roll(), SAG: roll(), CHA: roll() }
}

/** Coût en points (achat par points, 27 points, scores 8 à 15). */
export const POINT_COST: Record<number, number> = { 8: 0, 9: 1, 10: 2, 11: 3, 12: 4, 13: 5, 14: 7, 15: 9 }
export const POINT_BUDGET = 27

export function pointsSpent(a: Abilities): number {
  return Object.values(a).reduce((s, v) => s + (POINT_COST[v] ?? 99), 0)
}

/** Répartition standard orientée vers les caractéristiques principales de la classe. */
export function standardArray(cls: ClassDef): Abilities {
  const order: Ability[] = [...cls.primary, ...(['CON', 'DEX', 'SAG', 'FOR', 'INT', 'CHA'] as Ability[]).filter((a) => !cls.primary.includes(a))]
  const values = [15, 14, 13, 12, 10, 8]
  const res = {} as Abilities
  order.forEach((ab, i) => (res[ab] = values[i]))
  return res
}

export interface CharacterDraft {
  name: string
  appearance: string
  className: string
  background: string
  abilities: Abilities
  portrait?: string
  companion?: CompanionSpec
}

// ---------------------------------------------------------------------------
// Compagnon de départ
// ---------------------------------------------------------------------------

export const COMPANION_ROLES: Record<CompanionRole, { label: string; kind: 'humain' | 'animal'; hint: string; hp: number; perLevel: number; ac: number; attacks: Attack[] }> = {
  combattant: { label: 'Combattant', kind: 'humain', hint: 'au contact, encaisse les coups', hp: 12, perLevel: 5, ac: 15, attacks: [{ name: 'Épée', bonus: 0, damage: '1d8+2', range: 1 }] },
  tireur: { label: 'Tireur', kind: 'humain', hint: 'arc ou arbalète, reste à distance', hp: 10, perLevel: 4, ac: 13, attacks: [{ name: 'Arc court', bonus: 0, damage: '1d6+2', range: 12 }, { name: 'Dague', bonus: 0, damage: '1d4+1', range: 1 }] },
  eclaireur: { label: 'Éclaireur', kind: 'humain', hint: 'agile, rapière, sens aiguisés', hp: 10, perLevel: 4, ac: 14, attacks: [{ name: 'Rapière', bonus: 0, damage: '1d6+3', range: 1 }] },
  bete: { label: 'Bête agile', kind: 'animal', hint: 'chien, loup, lynx… rapide et mordant', hp: 11, perLevel: 5, ac: 13, attacks: [{ name: 'Morsure', bonus: 0, damage: '1d6+2', range: 1 }] },
  bete_lourde: { label: 'Bête massive', kind: 'animal', hint: 'ours, sanglier… lent mais robuste', hp: 15, perLevel: 6, ac: 12, attacks: [{ name: 'Griffes', bonus: 0, damage: '1d8+2', range: 1 }] },
}

/** Chiffres d'un compagnon de départ au niveau donné (un peu en dessous du personnage). */
export function companionStats(role: CompanionRole, level: number): { maxHp: number; ac: number; attacks: Attack[] } {
  const r = COMPANION_ROLES[role] ?? COMPANION_ROLES.combattant
  const L = Math.max(1, level)
  return { maxHp: r.hp + r.perLevel * (L - 1), ac: r.ac + Math.floor((L - 1) / 4), attacks: r.attacks.map((a) => ({ ...a, bonus: 3 + Math.floor(L / 2) })) }
}

export function companionId(spec: CompanionSpec): string {
  const slug = spec.name.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
  return `compagnon:${slug || 'compagnon'}`
}

/** Fiche de PNJ du compagnon de départ, déjà membre du groupe. */
export function companionNpc(spec: CompanionSpec, level: number, location: string, owner: string): NpcState {
  const st = companionStats(spec.role, level)
  const r = COMPANION_ROLES[spec.role] ?? COMPANION_ROLES.combattant
  return {
    id: companionId(spec),
    name: spec.name,
    kind: 'pnj',
    attitude: 'ATTACHÉ',
    status: 'vivant',
    location,
    knows: [`voyage avec ${owner} depuis le début`],
    voice: spec.kind === 'animal' ? 'ne parle pas : s’exprime par grognements, postures, regards' : spec.personality,
    opinion: `fidèle à ${owner}`,
    inParty: true,
    hp: st.maxHp,
    maxHp: st.maxHp,
    ac: st.ac,
    attacks: st.attacks,
    level,
    companionRole: spec.role,
    notes: `Compagnon de départ (${spec.kind === 'animal' ? 'animal' : 'personnage'}, ${r.label.toLowerCase()}). ${spec.description}${spec.personality ? ` Caractère : ${spec.personality}.` : ''} Joué par le MJ : agit et réagit de lui-même, sans décider à la place du joueur.`,
    metAtTurn: 0,
  }
}


/** Construit un personnage complet et cohérent à partir d'un brouillon. */
export function buildCharacter(d: CharacterDraft): Character {
  const cls = CLASSES.find((c) => c.name === d.className) ?? CLASSES[0]
  const inventory: Item[] = cls.items.map((it) => ({ ...it, id: uid('obj-'), quantity: 1 }))
  const equipment: Character['equipment'] = {}
  // Équipement automatique : première arme en main1, armures dans leur emplacement.
  inventory.forEach((it, idx) => {
    if (cls.equip[idx] === undefined) return
    if (it.category === 'arme') {
      if (!equipment.main1) equipment.main1 = it.id
      else if (!equipment.main2 && (it.range ?? 1) > 1) equipment.main2 = it.id
    } else if (it.slot && it.slot !== 'mains') {
      if (!equipment[it.slot]) equipment[it.slot] = it.id
    }
  })
  const conMod = abilityMod(d.abilities.CON)
  const maxHp = cls.hitDie + conMod + 6 // un peu de marge au niveau 1
  const skills: Character['skills'] = {}
  for (const [k, v] of Object.entries(cls.skills)) skills[k] = { rank: v ?? 0, progress: 0 }
  const isRanged = inventory.some((i) => (i.range ?? 1) > 1)
  const c: Character = {
    id: uid('pj-'),
    name: d.name.trim() || 'Sans-Nom',
    appearance: d.appearance,
    className: cls.name,
    background: d.background,
    level: 1,
    xp: 0,
    abilities: d.abilities,
    hp: maxHp,
    maxHp,
    mp: cls.baseMp + (cls.baseMp ? Math.max(0, abilityMod(d.abilities.INT)) : 0),
    maxMp: cls.baseMp + (cls.baseMp ? Math.max(0, abilityMod(d.abilities.INT)) : 0),
    skills,
    inventory,
    equipment,
    spells: cls.spells.map((id) => spellById(id)).filter((s): s is Spell => !!s),
    money: 30 + die(20),
    conditions: [],
    resources: { provisions: 5, light: 6, ammo: isRanged ? 20 : 0, fatigue: 0 },
    portrait: d.portrait ?? initials(d.name),
    ...(d.companion?.name.trim() ? { companion: { ...d.companion, name: d.companion.name.trim() } } : {}),
    reputation: {},
    createdAt: Date.now(),
  }
  return c
}

export function initials(name: string): string {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((p) => p[0]?.toUpperCase())
      .join('') || '?'
  )
}

export function characterSummary(c: Character): string {
  return `${c.name}, ${c.className} niv. ${c.level} (PV ${c.hp}/${c.maxHp}, CA ${armorClass(c)})`
}

// Noms aléatoires pour l'aventure rapide (sans appel IA, pour démarrer en < 10 s)
const FIRST = ['Asmond', 'Edric', 'Maëlle', 'Ysolde', 'Corwin', 'Brune', 'Tanguy', 'Ilse', 'Garance', 'Odric', 'Sélène', 'Wendel', 'Ombeline', 'Ravel', 'Hélis']
const LAST = ['Feusombre', 'Courtecendre', 'Valtorde', 'Morne-Rive', 'de Hautbrise', 'Pierrefroide', 'Ventgris', 'Brisefer', 'Lanternier', 'Sauvemont']
const LOOKS = [
  'Grand, sec, une cicatrice blanche en travers du sourcil gauche, cheveux noirs noués.',
  'Trapu, barbe rousse tressée, yeux gris calmes, mains couvertes de vieilles brûlures.',
  'Mince, cheveux courts couleur de cendre, regard vif, un anneau de cuivre à l\'oreille.',
  'Visage anguleux, teint hâlé, un tatouage de corbeau sur la nuque, manteau rapiécé.',
  'Silhouette souple, longs cheveux châtains, sourire en coin, toujours un brin de paille entre les dents.',
]

export function randomDraft(): CharacterDraft {
  const pick = <T,>(arr: T[]) => arr[die(arr.length) - 1]
  const cls = pick(CLASSES)
  const name = `${pick(FIRST)} ${pick(LAST)}`
  return { name, appearance: pick(LOOKS), className: cls.name, background: pick(BACKGROUNDS), abilities: standardArray(cls) }
}
