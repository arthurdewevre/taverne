import { describe, expect, it } from 'vitest'
import { runNpcTurn } from './combatFlow'
import type { GameDeps } from './turn'
import { activeCombatant, setupCombat } from '../engine/combat/engine'
import { buildCharacter, CLASSES, standardArray } from '../engine/content'

const deps = { settings: { enemyAI: 'script' }, cfg: { apiKey: '' }, camp: { cost: { usd: 0 } } } as unknown as GameDeps
const make = () =>
  setupCombat(
    { description: 'ruelle', width: 12, height: 8, light: 'jour', terrain: [], player_x: 2, player_y: 4, quick: false, combatants: [{ ref_id: null, name: 'Brigand', side: 'ennemi', level: 1, hp: 11, ac: 12, speed: 6, dex: 1, attacks: [{ name: 'Gourdin', bonus: 3, damage: '1d6+1', range: 1, long_range: null }], x: 3, y: 4, personality: 'soldat', morale: 0 }] },
    buildCharacter({ name: 'Edric', appearance: '', className: 'Épéiste', background: '', abilities: standardArray(CLASSES[0]) }),
    [],
    1,
  )

describe('tours ennemis', () => {
  it('ne saute jamais le tour du joueur', async () => {
    const s = make()
    s.order = ['pj', s.combatants[1].id]
    s.active = 0
    await runNpcTurn(deps, s)
    expect(activeCombatant(s).isPlayer).toBe(true)
  })

  it('deux boucles ennemies simultanées rendent quand même la main au joueur', async () => {
    const s = make()
    s.order = [s.combatants[1].id, 'pj']
    s.active = 0
    await Promise.all([runNpcTurn(deps, s), runNpcTurn(deps, s)])
    expect(activeCombatant(s).isPlayer).toBe(true)
    expect(s.round).toBe(1)
  })
})
