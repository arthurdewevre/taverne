/**
 * Règles légères inspirées de D&D 5e : difficultés, compétences, progression,
 * niveaux, classe d'armure. Tout est déterministe et calculé par l'app.
 */
import type { Abilities, Ability, Character, Difficulty, EquipSlot, Item, RollResult, SkillState } from './types'
import { rollD20 } from './dice'

// --- Table des difficultés (J3 / L3) : l'IA choisit un niveau, l'app donne le chiffre.
export const DC_TABLE: Record<Difficulty, number> = {
  trivial: 5,
  facile: 8,
  moyen: 12,
  difficile: 15,
  tres_difficile: 18,
  quasi_impossible: 22,
}

export const DIFFICULTY_LABEL: Record<Difficulty, string> = {
  trivial: 'trivial',
  facile: 'facile',
  moyen: 'moyen',
  difficile: 'difficile',
  tres_difficile: 'très difficile',
  quasi_impossible: 'quasi impossible',
}

export function abilityMod(score: number): number {
  return Math.floor((score - 10) / 2)
}

// --- Compétences, regroupées par classe d'origine (annexe D.2)
export interface SkillDef {
  name: string
  ability: Ability
  origin: 'Aventurier' | 'Guerrier' | 'Voleur' | 'Mage' | 'Diplomate'
}

export const SKILLS: SkillDef[] = [
  { name: 'Athlétisme', ability: 'FOR', origin: 'Aventurier' },
  { name: 'Perception', ability: 'SAG', origin: 'Aventurier' },
  { name: 'Survie', ability: 'SAG', origin: 'Aventurier' },
  { name: 'Médecine', ability: 'SAG', origin: 'Aventurier' },
  { name: 'Investigation', ability: 'INT', origin: 'Aventurier' },
  { name: 'Dressage', ability: 'SAG', origin: 'Aventurier' },
  { name: 'Armes à une main', ability: 'FOR', origin: 'Guerrier' },
  { name: 'Armes à deux mains', ability: 'FOR', origin: 'Guerrier' },
  { name: 'Visée', ability: 'DEX', origin: 'Guerrier' },
  { name: 'Intimidation', ability: 'CHA', origin: 'Guerrier' },
  { name: 'Endurance', ability: 'CON', origin: 'Guerrier' },
  { name: 'Discrétion', ability: 'DEX', origin: 'Voleur' },
  { name: 'Escamotage', ability: 'DEX', origin: 'Voleur' },
  { name: 'Acrobatie', ability: 'DEX', origin: 'Voleur' },
  { name: 'Crochetage', ability: 'DEX', origin: 'Voleur' },
  { name: 'Tromperie', ability: 'CHA', origin: 'Voleur' },
  { name: 'Destruction', ability: 'INT', origin: 'Mage' },
  { name: 'Restauration', ability: 'SAG', origin: 'Mage' },
  { name: 'Arcanes', ability: 'INT', origin: 'Mage' },
  { name: 'Altération', ability: 'INT', origin: 'Mage' },
  { name: 'Histoire', ability: 'INT', origin: 'Mage' },
  { name: 'Religion', ability: 'INT', origin: 'Mage' },
  { name: 'Persuasion', ability: 'CHA', origin: 'Diplomate' },
  { name: 'Perspicacité', ability: 'SAG', origin: 'Diplomate' },
  { name: 'Représentation', ability: 'CHA', origin: 'Diplomate' },
  { name: 'Marchandage', ability: 'CHA', origin: 'Diplomate' },
]

export const SKILL_NAMES = SKILLS.map((s) => s.name)

/** Associe une compétence (même mal orthographiée) à la définition connue. */
export function findSkill(name: string | null | undefined): SkillDef | undefined {
  if (!name) return undefined
  const n = normalize(name)
  return SKILLS.find((s) => normalize(s.name) === n) ?? SKILLS.find((s) => normalize(s.name).startsWith(n) || n.startsWith(normalize(s.name)))
}

export function normalize(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

/** Seuil de progression pour passer au rang suivant (Armes à une main 6/10…). */
export function skillCap(rank: number): number {
  return 10 + Math.max(0, rank) * 5
}

/** Bonus d'équipement pour une compétence (ex. « +2 Destruction »). */
export function equipmentSkillBonus(c: Character, skill: string): number {
  let b = 0
  for (const id of Object.values(c.equipment)) {
    const it = c.inventory.find((i) => i.id === id)
    if (it?.bonuses) {
      for (const [k, v] of Object.entries(it.bonuses)) if (normalize(k) === normalize(skill)) b += v
    }
  }
  return b
}

export function skillModifier(c: Character, skillName: string | null, ability?: Ability): { mod: number; ability: Ability } {
  const def = findSkill(skillName)
  const ab = def?.ability ?? ability ?? 'SAG'
  const rank = def ? (c.skills[def.name]?.rank ?? 0) : 0
  const equip = def ? equipmentSkillBonus(c, def.name) : 0
  return { mod: abilityMod(c.abilities[ab]) + rank + equip, ability: ab }
}

/** Effets mécaniques de la fatigue et des blessures (L8). */
export function conditionAdvantage(c: Character, ability: Ability): 'desavantage' | null {
  const physical = ability === 'FOR' || ability === 'DEX' || ability === 'CON'
  if (c.resources.fatigue >= 3) return 'desavantage'
  if (c.resources.fatigue >= 2 && physical) return 'desavantage'
  if (c.conditions.some((x) => /empoison|aveugl|terroris|entrav/i.test(x))) return 'desavantage'
  return null
}

function combineAdvantage(a: 'avantage' | 'desavantage' | null, b: 'avantage' | 'desavantage' | null) {
  if (!a) return b
  if (!b) return a
  return a === b ? a : null // avantage + désavantage s'annulent
}

/** Jet de compétence complet, tiré par l'app. */
export function skillCheck(
  c: Character,
  skill: string | null,
  difficulty: Difficulty,
  adv: 'avantage' | 'desavantage' | null,
  ability?: Ability,
): RollResult {
  const { mod, ability: ab } = skillModifier(c, skill, ability)
  const finalAdv = combineAdvantage(adv, conditionAdvantage(c, ab))
  const { rolls, natural } = rollD20(finalAdv)
  const dc = DC_TABLE[difficulty]
  const total = natural + mod
  const critical = natural === 20 ? 'nat20' : natural === 1 ? 'nat1' : null
  // 20 naturel = réussite, 1 naturel = échec, sinon total contre DD.
  const success = natural === 20 ? true : natural === 1 ? false : total >= dc
  return { skill: findSkill(skill)?.name ?? skill, ability: ab, modifier: mod, dc, difficulty, rolls, natural, total, success, critical, advantage: finalAdv }
}

/** Libellé du résultat affiché dans le bloc d'action. */
export function resultLabel(r: RollResult | undefined): string {
  if (!r) return 'Pas de lancer'
  if (r.critical === 'nat20') return 'NAT 20'
  if (r.critical === 'nat1') return 'NAT 1'
  return r.success ? 'Succès' : 'Échec'
}

/** Fait progresser une compétence ; renvoie le nouveau rang si elle monte. */
export function trainSkill(c: Character, skill: string, amount = 1): { leveled: boolean; rank: number } | null {
  const def = findSkill(skill)
  if (!def) return null
  const s: SkillState = c.skills[def.name] ?? { rank: 0, progress: 0 }
  s.progress += amount
  let leveled = false
  while (s.progress >= skillCap(s.rank)) {
    s.progress -= skillCap(s.rank)
    s.rank += 1
    leveled = true
  }
  c.skills[def.name] = s
  return { leveled, rank: s.rank }
}

// --- Niveaux et XP
export function xpForNext(level: number): number {
  return 15 * level
}

export function gainXp(c: Character, amount: number): number[] {
  const levels: number[] = []
  c.xp += Math.max(0, Math.round(amount))
  while (c.xp >= xpForNext(c.level)) {
    c.xp -= xpForNext(c.level)
    c.level += 1
    const hpGain = Math.max(1, 5 + abilityMod(c.abilities.CON))
    c.maxHp += hpGain
    c.hp += hpGain
    c.maxMp += Math.max(0, 2 + abilityMod(c.abilities.INT))
    levels.push(c.level)
  }
  return levels
}

// --- Équipement et classe d'armure
export function equippedItem(c: Character, slot: EquipSlot): Item | undefined {
  const id = c.equipment[slot]
  return id ? c.inventory.find((i) => i.id === id) : undefined
}

export function armorClass(c: Character): number {
  let ac = 10 + abilityMod(c.abilities.DEX)
  for (const id of new Set(Object.values(c.equipment))) {
    const it = c.inventory.find((i) => i.id === id)
    if (it?.acBonus) ac += it.acBonus
  }
  return ac
}

/** Armes équipées (au moins « Poings » si rien). Toujours en français (J1). */
export function equippedWeapons(c: Character): Item[] {
  const ws: Item[] = []
  for (const slot of ['main1', 'main2'] as EquipSlot[]) {
    const it = equippedItem(c, slot)
    if (it && it.category === 'arme' && !ws.includes(it)) ws.push(it)
  }
  if (ws.length === 0) ws.push(UNARMED)
  return ws
}

export const UNARMED: Item = {
  id: 'poings',
  name: 'Poings',
  category: 'arme',
  rarity: 'basique',
  kind: 'mains nues',
  value: 0,
  damage: '1d2',
  range: 1,
  quantity: 1,
}

export function weaponSkill(w: Item): string {
  if ((w.range ?? 1) > 1) return 'Visée'
  if (/deux/i.test(w.kind ?? '')) return 'Armes à deux mains'
  return 'Armes à une main'
}

export function weaponAbility(w: Item, abilities: Abilities): Ability {
  if ((w.range ?? 1) > 1) return 'DEX'
  if (/finesse|dague|rapi/i.test(`${w.kind} ${w.name}`)) return abilities.DEX > abilities.FOR ? 'DEX' : 'FOR'
  return 'FOR'
}

/** Taux de réussite sur les N derniers jets (L3). */
export function successRate(history: boolean[], n = 30): number | null {
  const h = history.slice(-n)
  if (h.length < 5) return null
  return h.filter(Boolean).length / h.length
}

/** Conseil de calibrage donné à l'arbitre pour viser 55 à 65 % de réussite. */
export function calibrationHint(history: boolean[]): string {
  const r = successRate(history)
  if (r === null) return 'Pas encore assez de jets pour calibrer : vise environ 60 % de réussite.'
  const pct = Math.round(r * 100)
  if (r > 0.65) return `Taux de réussite récent : ${pct} % (trop haut). Choisis des difficultés plus élevées quand c'est justifié.`
  if (r < 0.55) return `Taux de réussite récent : ${pct} % (trop bas). Choisis des difficultés un peu plus basses quand c'est justifié.`
  return `Taux de réussite récent : ${pct} % (dans la cible 55-65 %).`
}

/** Probabilité de réussite d'un d20 + mod contre DD (pour afficher les chances). */
export function chance(mod: number, dc: number, adv: 'avantage' | 'desavantage' | null = null): number {
  let p = 0
  for (let n = 1; n <= 20; n++) if (n === 20 || (n !== 1 && n + mod >= dc)) p++
  p /= 20
  if (adv === 'avantage') return 1 - (1 - p) * (1 - p)
  if (adv === 'desavantage') return p * p
  return p
}
