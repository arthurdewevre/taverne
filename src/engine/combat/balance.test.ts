import { describe, expect, it } from 'vitest'
import { balanceEncounter, expectedDamageTaken, setupCombat, weakenDamage } from './engine'
import { autoResolve } from './ai'
import { buildCharacter, CLASSES, standardArray } from '../content'
import { seededRng, setRng } from '../dice'
import type { CombatSetup } from '../schemas'

const enemy = (name: string, hp: number, ac: number, bonus: number, damage: string, x: number, y: number): CombatSetup['combatants'][number] => ({
  ref_id: null,
  name,
  side: 'ennemi',
  level: 1,
  hp,
  ac,
  speed: 6,
  dex: 1,
  attacks: [{ name: 'Coup', bonus, damage, range: 1, long_range: null }],
  x,
  y,
  personality: 'soldat',
  morale: 0,
})

const setup = (combatants: CombatSetup['combatants']): CombatSetup => ({ description: 'ruelle', width: 14, height: 10, light: 'nuit', terrain: [], player_x: 2, player_y: 4, quick: false, combatants })
const hero = () => buildCharacter({ name: 'Edric', appearance: '', className: 'Épéiste', background: '', abilities: standardArray(CLASSES[0]) })

/** Taux de victoire sur 300 combats joués automatiquement. */
function winRate(make: () => ReturnType<typeof setupCombat>): number {
  let wins = 0
  for (let i = 0; i < 300; i++) {
    const restore = setRng(seededRng(1000 + i))
    const s = make()
    autoResolve(s)
    restore()
    if (s.status === 'victoire' || s.status === 'reddition' || s.status === 'fuite') wins++
  }
  return wins / 300
}

describe('équilibrage des rencontres', () => {
  it('abaisse un dé de dégâts d’un cran', () => {
    expect(weakenDamage('1d8+2')).toBe('1d8+1')
    expect(weakenDamage('1d8')).toBe('1d6')
    expect(weakenDamage('2d4')).toBe('1d4')
  })

  it('rend gagnable un combat trop dur au niveau 1', () => {
    const foes = [enemy('Brigand des digues', 11, 12, 3, '1d6+1', 6, 4), enemy('Chien de vase', 15, 12, 4, '1d8+2', 8, 6)]
    const s = setupCombat(setup(foes), hero(), [], 1)
    const { taken, pool } = expectedDamageTaken(s)
    expect(taken).toBeLessThanOrEqual(0.3 * pool + 0.01)
    // Sans équilibrage, le même combat est bien plus meurtrier
    const raw = setupCombat(setup(foes), hero(), [], 1)
    raw.combatants.filter((c) => c.side === 'ennemi').forEach((c, i) => Object.assign(c, { hp: foes[i].hp, maxHp: foes[i].hp, ac: foes[i].ac, attacks: [{ name: 'Coup', bonus: foes[i].attacks[0].bonus, damage: foes[i].attacks[0].damage, range: 1 }] }))
    expect(expectedDamageTaken(raw).taken).toBeGreaterThan(taken * 1.5)
    const before = winRate(() => {
      const r = setupCombat(setup(foes), hero(), [], 1)
      r.combatants.filter((c) => c.side === 'ennemi').forEach((c, i) => Object.assign(c, { hp: foes[i].hp, maxHp: foes[i].hp, ac: foes[i].ac, attacks: [{ name: 'Coup', bonus: foes[i].attacks[0].bonus, damage: foes[i].attacks[0].damage, range: 1 }] }))
      return r
    })
    const after = winRate(() => setupCombat(setup(foes), hero(), [], 1))
    console.log(`victoires : ${Math.round(before * 100)} % avant, ${Math.round(after * 100)} % après équilibrage`)
    expect(after).toBeGreaterThan(0.75)
    expect(after).toBeGreaterThan(before)
  })

  it('ne touche pas à un combat déjà facile', () => {
    const s = setupCombat(setup([enemy('Rat géant', 5, 10, 2, '1d4', 6, 4)]), hero(), [], 1)
    const rat = s.combatants.find((c) => c.side === 'ennemi')!
    expect(rat.hp).toBe(5)
    expect(rat.attacks[0].damage).toBe('1d4')
  })

  it('renvoie les ennemis en surnombre, jamais le dernier', () => {
    const horde = Array.from({ length: 6 }, (_, i) => enemy(`Goule ${i + 1}`, 20, 13, 5, '2d6+3', 8 + (i % 3), 2 + i))
    const s = setupCombat(setup(horde), hero(), [], 1)
    const left = s.combatants.filter((c) => c.side === 'ennemi')
    expect(left.length).toBeGreaterThanOrEqual(1)
    expect(left.length).toBeLessThan(6)
    const { taken, pool } = expectedDamageTaken(s)
    expect(taken).toBeLessThanOrEqual(0.3 * pool + 0.01)
    balanceEncounter(s) // idempotent
    expect(s.combatants.filter((c) => c.side === 'ennemi').length).toBe(left.length)
  })
})
