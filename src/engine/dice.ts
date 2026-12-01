/**
 * Dés : tirés par l'application (RNG local), jamais par l'IA.
 * On utilise crypto.getRandomValues quand il existe (navigateur et Node ≥ 19).
 * Un générateur déterministe peut être injecté pour les tests.
 */

export type Rng = () => number // renvoie un réel dans [0, 1[

let currentRng: Rng = defaultRng

function defaultRng(): number {
  const c = (globalThis as { crypto?: Crypto }).crypto
  if (c?.getRandomValues) {
    const buf = new Uint32Array(1)
    c.getRandomValues(buf)
    return buf[0] / 4294967296
  }
  return Math.random()
}

/** Remplace le générateur (tests). Renvoie une fonction pour restaurer. */
export function setRng(rng: Rng): () => void {
  const prev = currentRng
  currentRng = rng
  return () => {
    currentRng = prev
  }
}

/** Générateur déterministe (mulberry32) pour les tests et les rejeux. */
export function seededRng(seed: number): Rng {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function die(sides: number): number {
  return 1 + Math.floor(currentRng() * sides)
}

export function d20(): number {
  return die(20)
}

export interface DiceRoll {
  expr: string
  rolls: number[]
  bonus: number
  total: number
}

const DICE_RE = /^\s*(\d*)d(\d+)\s*$/i

/**
 * Lance une expression de dés : « 1d8 », « 2d6+3 », « 1d4 + 1d8 », « 5 ».
 * `critical` double le nombre de dés (règle D&D).
 */
export function rollExpr(expr: string, critical = false): DiceRoll {
  const rolls: number[] = []
  let bonus = 0
  const parts = expr.replace(/\s+/g, '').replace(/-/g, '+-').split('+').filter(Boolean)
  for (const part of parts) {
    const neg = part.startsWith('-')
    const p = neg ? part.slice(1) : part
    const m = DICE_RE.exec(p)
    if (m) {
      const count = (m[1] ? parseInt(m[1], 10) : 1) * (critical ? 2 : 1)
      const sides = parseInt(m[2], 10)
      for (let i = 0; i < count; i++) {
        const r = die(sides)
        rolls.push(neg ? -r : r)
      }
    } else if (/^\d+$/.test(p)) {
      bonus += neg ? -parseInt(p, 10) : parseInt(p, 10)
    }
  }
  const total = Math.max(0, rolls.reduce((a, b) => a + b, 0) + bonus)
  return { expr, rolls, bonus, total }
}

/** Moyenne d'une expression (pour estimer une menace ou équilibrer). */
export function averageExpr(expr: string): number {
  let avg = 0
  const parts = expr.replace(/\s+/g, '').replace(/-/g, '+-').split('+').filter(Boolean)
  for (const part of parts) {
    const neg = part.startsWith('-')
    const p = neg ? part.slice(1) : part
    const m = DICE_RE.exec(p)
    const v = m ? (m[1] ? parseInt(m[1], 10) : 1) * ((parseInt(m[2], 10) + 1) / 2) : /^\d+$/.test(p) ? parseInt(p, 10) : 0
    avg += neg ? -v : v
  }
  return avg
}

export function isValidDiceExpr(expr: string): boolean {
  const parts = expr.replace(/\s+/g, '').replace(/-/g, '+-').split('+').filter(Boolean)
  return parts.length > 0 && parts.every((p) => DICE_RE.test(p.replace(/^-/, '')) || /^-?\d+$/.test(p))
}

/** d20 avec avantage / désavantage. */
export function rollD20(adv: 'avantage' | 'desavantage' | null): { rolls: number[]; natural: number } {
  if (!adv) {
    const r = d20()
    return { rolls: [r], natural: r }
  }
  const a = d20()
  const b = d20()
  return { rolls: [a, b], natural: adv === 'avantage' ? Math.max(a, b) : Math.min(a, b) }
}

export function uid(prefix = ''): string {
  const r = Math.floor(defaultRng() * 0xffffffff)
    .toString(36)
    .padStart(7, '0')
  return prefix + Date.now().toString(36).slice(-4) + r
}
