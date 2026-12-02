import { describe, expect, it } from 'vitest'
import { buildCharacter, CLASSES, companionId, standardArray } from './content'
import { newCampaign } from './campaign'
import { setupCombat } from './combat/engine'
import { partyCombatants } from '../game/combatFlow'
import type { GameDeps } from '../game/turn'
import type { WorldBible } from './types'

const world = { id: 'monde:test', name: 'Test', version: 1, entries: { 'ville:port': { id: 'ville:port', type: 'ville', name: 'Port', fields: {} } } } as unknown as WorldBible
const hero = () =>
  buildCharacter({
    name: 'Edric',
    appearance: '',
    className: 'Épéiste',
    background: '',
    abilities: standardArray(CLASSES[0]),
    companion: { name: ' Cendre ', kind: 'animal', role: 'bete', description: 'Une louve grise.', personality: 'protectrice' },
  })

describe('compagnon de départ', () => {
  it('rejoint le groupe dès la création de la campagne', () => {
    const camp = newCampaign(hero(), world, 'ville:port')
    const n = camp.state.npcs[companionId({ name: 'Cendre' } as never)]
    expect(n).toBeDefined()
    expect(n.inParty).toBe(true)
    expect(n.name).toBe('Cendre')
    expect(n.location).toBe('ville:port')
    expect(n.attacks?.[0].name).toBe('Morsure')
  })

  it('combat aux côtés du joueur et progresse avec lui', () => {
    const camp = newCampaign(hero(), world, 'ville:port')
    camp.state.character.level = 4
    const deps = { camp } as unknown as GameDeps
    const party = partyCombatants(deps)
    expect(party).toHaveLength(1)
    expect(party[0].side).toBe('allie')
    expect(party[0].level).toBe(4)
    expect(party[0].maxHp).toBe(11 + 5 * 3)
    const s = setupCombat({ description: 'x', width: 12, height: 8, light: 'jour', terrain: [], player_x: 2, player_y: 4, quick: false, combatants: [{ ref_id: null, name: 'Brigand', side: 'ennemi', level: 1, hp: 11, ac: 12, speed: 6, dex: 1, attacks: [{ name: 'Gourdin', bonus: 3, damage: '1d6+1', range: 1, long_range: null }], x: 8, y: 4, personality: 'soldat', morale: 0 }] }, camp.state.character, party, 1)
    expect(s.combatants.some((c) => c.name === 'Cendre' && c.side === 'allie')).toBe(true)
  })

  it('aucun compagnon si le nom est vide', () => {
    const c = buildCharacter({ name: 'Solo', appearance: '', className: 'Épéiste', background: '', abilities: standardArray(CLASSES[0]), companion: { name: '  ', kind: 'humain', role: 'combattant', description: '', personality: '' } })
    expect(c.companion).toBeUndefined()
    expect(Object.keys(newCampaign(c, world, 'ville:port').state.npcs)).toHaveLength(0)
  })
})
