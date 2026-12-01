import { describe, expect, it, beforeEach, afterEach } from 'vitest'
import { rollExpr, seededRng, setRng, isValidDiceExpr } from './dice'
import { buildCharacter, standardArray, CLASSES } from './content'
import { armorClass, chance, DC_TABLE, skillCheck, trainSkill, gainXp, equippedWeapons } from './rules'
import { applyChanges } from './state'
import type { ApplyContext } from './state'
import { parseWorldMarkdown, validateWorld, parseStats, neighbors, coherenceCheck } from './world'
import { newCampaignState } from './campaign'
import type { Change } from './schemas'
import { setupCombat, get, moveTo, actAttack, endTurn, damage, startTurn, hitChance } from './combat/engine'
import { autoResolve } from './combat/ai'
import { coverBonus, hasLOS, setTile, areaCells } from './combat/grid'

const WORLD_MD = `
## 00. IDENTITÉ DU MONDE
- nom: Testerre
- accroche: Un monde de test.

## [ville:port-gris] Port-Gris
- pays / région: pays:marche
- distances et durées vers les lieux voisins: lieu:phare (2 h à pied)
- PNJ importants: pnj:mara

## [lieu:phare] Le Phare
- emplacement et accès: au nord de ville:port-gris
- lieux liés: ville:port-gris

## [pays:marche] La Marche
- type: terres sans loi

## [pnj:mara] Mara la Pêcheuse
- rôle et titre: pêcheuse
- voix et manière de parler (3 à 5 tics de langage): dit « mon gars » ; tousse
- lieu habituel: ville:port-gris
- statistiques (niveau, PV, CA, attaques, compétences): niveau 2, PV 14, CA 11, attaques: Couteau +3 (1d4+1)
- attitude de départ envers le joueur (hostile, méfiant, neutre, curieux, attaché): méfiant
- ce qu'il cache (SECRET): elle a vu le naufrage

## [objet:harpon] Harpon
- type: arme
- effets et bonus: 1d8

## [faction:guilde] Guilde des filets
- chef et cadres: pnj:mara
`

function mkCtx(world = parseWorldMarkdown([WORLD_MD])): ApplyContext {
  return { world, turn: 1, additionMode: 'strict', revealed: new Set() }
}

let restore: () => void
beforeEach(() => {
  restore = setRng(seededRng(42))
})
afterEach(() => restore())

describe('dés', () => {
  it('lance des expressions', () => {
    const r = rollExpr('2d6+3')
    expect(r.rolls).toHaveLength(2)
    expect(r.total).toBeGreaterThanOrEqual(5)
    expect(r.total).toBeLessThanOrEqual(15)
    expect(rollExpr('1d4 + 1d8').rolls).toHaveLength(2)
    expect(rollExpr('1d8', true).rolls).toHaveLength(2) // critique : dés doublés
    expect(isValidDiceExpr('1d8+2')).toBe(true)
    expect(isValidDiceExpr('beaucoup')).toBe(false)
  })
})

describe('règles', () => {
  const ch = () => buildCharacter({ name: 'Asmond Feusombre', appearance: 'grand', className: 'Épéiste', background: 'Soldat', abilities: standardArray(CLASSES[0]) })

  it('construit un personnage cohérent', () => {
    const c = ch()
    expect(c.maxHp).toBeGreaterThan(10)
    expect(armorClass(c)).toBeGreaterThanOrEqual(15) // cotte + bouclier
    expect(equippedWeapons(c)[0].name).toBe('Épée longue')
  })

  it('table des difficultés', () => {
    expect(DC_TABLE.moyen).toBe(12)
    expect(DC_TABLE.quasi_impossible).toBe(22)
  })

  it('jet de compétence : 20 et 1 naturels', () => {
    const c = ch()
    for (let i = 0; i < 200; i++) {
      const r = skillCheck(c, 'Athlétisme', 'difficile', null)
      if (r.natural === 20) expect(r.success).toBe(true)
      if (r.natural === 1) expect(r.success).toBe(false)
      expect(r.dc).toBe(15)
    }
  })

  it('progression des compétences', () => {
    const c = ch()
    c.skills['Visée'] = { rank: 0, progress: 9 }
    expect(trainSkill(c, 'Visée')?.leveled).toBe(true)
    expect(c.skills['Visée'].rank).toBe(1)
  })

  it('niveaux', () => {
    const c = ch()
    const hp = c.maxHp
    expect(gainXp(c, 15)).toEqual([2])
    expect(c.maxHp).toBeGreaterThan(hp)
  })

  it('probabilités', () => {
    expect(chance(0, 11)).toBeCloseTo(0.5)
    expect(chance(0, 30)).toBeCloseTo(0.05)
  })
})

describe('import du monde', () => {
  it('analyse le Markdown du modèle', () => {
    const w = parseWorldMarkdown([WORLD_MD])
    expect(w.name).toBe('Testerre')
    expect(Object.keys(w.entries)).toContain('pnj:mara')
    expect(w.entries['pnj:mara'].fields['voix et manière de parler']).toContain('mon gars')
    expect(Object.keys(w.entries['pnj:mara'].fields).some((k) => k.startsWith('SECRET'))).toBe(true)
  })

  it('signale les liens cassés et les seuils', () => {
    const w = parseWorldMarkdown([WORLD_MD + '\n## [pnj:bob] Bob\n- lieu habituel: ville:inconnue\n'])
    const r = validateWorld(w)
    expect(r.ok).toBe(false)
    expect(r.issues.some((i) => i.text.includes('ville:inconnue'))).toBe(true)
    expect(r.issues.some((i) => i.text.startsWith('Seuil'))).toBe(true)
  })

  it('doublons bloquants', () => {
    const w = parseWorldMarkdown([WORLD_MD, '## [pnj:mara] Mara bis\n- rôle et titre: x'])
    expect(validateWorld(w).ok).toBe(false)
  })

  it('voisins symétriques', () => {
    const w = parseWorldMarkdown([WORLD_MD])
    expect(neighbors(w, 'lieu:phare')).toContain('ville:port-gris')
    expect(neighbors(w, 'ville:port-gris')).toContain('lieu:phare')
    expect(coherenceCheck(w).filter((i) => i.level === 'erreur')).toHaveLength(0)
  })

  it('lit les statistiques', () => {
    const s = parseStats('niveau 3, PV 22, CA 13, vitesse 9 m, attaques: Griffes +4 (1d6+2), Arc court +3 (1d6)')
    expect(s).toMatchObject({ level: 3, hp: 22, ac: 13, speed: 6 })
    expect(s.attacks.map((a) => a.name)).toEqual(['Griffes', 'Arc court'])
    expect(s.attacks[1].range).toBeGreaterThan(1)
  })
})

describe('registre d’état (applyChanges)', () => {
  const C = (op: Change['op'], o: Partial<Change> = {}): Change => ({ op, target: null, amount: null, text: null, raison: null, item: null, ...o })
  const setup = () => {
    const world = parseWorldMarkdown([WORLD_MD])
    const c = buildCharacter({ name: 'Asmond', appearance: '', className: 'Épéiste', background: '', abilities: standardArray(CLASSES[0]) })
    const st = newCampaignState(c, world, 'ville:port-gris')
    return { world, st, ctx: mkCtx(world) }
  }

  it('refuse un objet absent', () => {
    const { st, ctx } = setup()
    const r = applyChanges(st, [C('objet_perdu', { target: 'Corde' })], ctx)
    expect(r.rejected).toHaveLength(1)
  })

  it('ajoute et retire un objet', () => {
    const { st, ctx } = setup()
    applyChanges(st, [C('objet_gagne', { amount: 1, item: { name: 'Corde', category: 'outil', rarity: 'basique', kind: null, value: 1, damage: null, ac_bonus: null, bonus_skill: null, bonus_value: null, drawback: null, description: null, world_id: null } })], ctx)
    expect(st.character.inventory.some((i) => i.name === 'Corde')).toBe(true)
    const r = applyChanges(st, [C('objet_perdu', { target: 'Corde', text: 'lâché' })], ctx)
    expect(r.events[0].text).toBe('Lâché : Corde')
  })

  it('refuse un objet légendaire inventé', () => {
    const { st, ctx } = setup()
    const r = applyChanges(st, [C('objet_gagne', { item: { name: 'Lame divine', category: 'arme', rarity: 'legendaire', kind: 'une main', value: 9999, damage: '3d12', ac_bonus: null, bonus_skill: null, bonus_value: null, drawback: null, description: null, world_id: null } })], ctx)
    expect(r.rejected).toHaveLength(1)
  })

  it('un PNJ mort ne change plus d’attitude', () => {
    const { st, ctx } = setup()
    applyChanges(st, [C('rencontre', { target: 'pnj:mara' })], ctx)
    expect(st.npcs['pnj:mara'].attitude).toBe('MÉFIANT')
    expect(st.npcs['pnj:mara'].maxHp).toBe(14)
    applyChanges(st, [C('statut_pnj', { target: 'pnj:mara', text: 'mort' })], ctx)
    const r = applyChanges(st, [C('attitude', { target: 'pnj:mara', text: 'ÉPRIS' })], ctx)
    expect(r.rejected).toHaveLength(1)
  })

  it('refuse un PNJ nommé hors de la bible, accepte un figurant', () => {
    const { st, ctx } = setup()
    expect(applyChanges(st, [C('rencontre', { target: 'pnj:inconnu' })], ctx).rejected).toHaveLength(1)
    expect(applyChanges(st, [C('rencontre', { target: 'figurant:garde', text: 'un garde' })], ctx).applied).toHaveLength(1)
  })

  it('argent insuffisant refusé', () => {
    const { st, ctx } = setup()
    st.character.money = 5
    expect(applyChanges(st, [C('argent', { amount: -10 })], ctx).rejected).toHaveLength(1)
  })

  it('mode Strict refuse les ajouts au monde, Souple les accepte', () => {
    const { st, ctx } = setup()
    expect(applyChanges(st, [C('ajout_monde', { target: 'lieu', text: 'Taverne du Hareng' })], ctx).rejected).toHaveLength(1)
    expect(applyChanges(st, [C('ajout_monde', { target: 'lieu', text: 'Taverne du Hareng' })], { ...ctx, additionMode: 'souple' }).applied).toHaveLength(1)
    expect(st.additions[0].pending).toBe(true)
  })

  it('déplacement et temps', () => {
    const { st, ctx } = setup()
    const day = st.time.day
    applyChanges(st, [C('deplacement', { target: 'lieu:phare', amount: 60 * 30 })], ctx)
    expect(st.location).toBe('lieu:phare')
    expect(st.time.day).toBeGreaterThan(day)
    expect(st.discovered).toContain('lieu:phare')
    expect(applyChanges(st, [C('deplacement', { target: 'lieu:atlantide' })], ctx).rejected).toHaveLength(1)
  })
})

describe('combat', () => {
  const base = () => {
    const c = buildCharacter({ name: 'Asmond', appearance: '', className: 'Épéiste', background: '', abilities: standardArray(CLASSES[0]) })
    const s = setupCombat(
      {
        description: 'test',
        width: 12,
        height: 8,
        light: 'jour',
        terrain: [],
        player_x: 2,
        player_y: 4,
        quick: false,
        combatants: [{ ref_id: null, name: 'Brigand', side: 'ennemi', level: 1, hp: 11, ac: 12, speed: 6, dex: 1, attacks: [{ name: 'Gourdin', bonus: 3, damage: '1d6+1', range: 1, long_range: null }], x: 3, y: 4, personality: 'soldat', morale: 0 }],
      },
      c,
      [],
      1,
    )
    return { c, s }
  }

  it('attaque d’opportunité en quittant la mêlée sans se désengager', () => {
    const { s } = base()
    const p = get(s, 'pj')!
    s.order = ['pj', s.combatants[1].id]
    s.active = 0
    startTurn(s)
    moveTo(s, p, { x: 0, y: 4 })
    expect(s.log.some((l) => l.text.includes("attaque d'opportunité"))).toBe(true)
  })

  it('pas d’attaque d’opportunité après désengagement', () => {
    const { s } = base()
    const p = get(s, 'pj')!
    s.order = ['pj', s.combatants[1].id]
    s.active = 0
    startTurn(s)
    s.budget.disengaged = true
    moveTo(s, p, { x: 0, y: 4 })
    expect(s.log.some((l) => l.text.includes("attaque d'opportunité"))).toBe(false)
  })

  it('les murs bloquent la vue, les obstacles donnent du couvert', () => {
    const { s } = base()
    setTile(s, 5, 4, '#')
    expect(hasLOS(s, { x: 2, y: 4 }, { x: 8, y: 4 })).toBe(false)
    setTile(s, 5, 4, 'o')
    const e = s.combatants[1]
    e.x = 8
    expect(coverBonus(s, { x: 2, y: 4 }, e)).toBe(2)
  })

  it('mêlée hors de portée impossible', () => {
    const { s } = base()
    const p = get(s, 'pj')!
    s.combatants[1].x = 9
    s.budget.action = true
    expect(actAttack(s, p, s.combatants[1].id).ok).toBe(false)
    expect(hitChance(s, p, s.combatants[1], p.attacks[0])).toBe(0)
  })

  it('monstre à 0 PV meurt ; joueur à 0 PV tombe inconscient', () => {
    const { s } = base()
    damage(s, s.combatants[1], 99, 'test')
    expect(s.combatants[1].dead).toBe(true)
    expect(s.status).toBe('victoire')
    const b = base().s
    damage(b, get(b, 'pj')!, 999, 'test')
    expect(get(b, 'pj')!.unconscious).toBe(true)
    expect(b.status).toBe('defaite')
  })

  it('zones d’effet', () => {
    const { s } = base()
    expect(areaCells(s, { x: 0, y: 0 }, { x: 5, y: 4 }, 'cercle', 1).length).toBe(9)
    expect(areaCells(s, { x: 0, y: 4 }, { x: 5, y: 4 }, 'ligne', 5).length).toBe(5)
    expect(areaCells(s, { x: 0, y: 4 }, { x: 5, y: 4 }, 'cone', 3).length).toBeGreaterThan(3)
  })

  it('combat rapide se termine toujours', () => {
    for (let i = 0; i < 20; i++) {
      const { s } = base()
      autoResolve(s)
      expect(s.status).not.toBe('en_cours')
    }
  })

  it('les tours s’enchaînent dans l’ordre d’initiative', () => {
    const { s } = base()
    const first = s.order[s.active]
    endTurn(s)
    expect(s.order[s.active]).not.toBe(first)
    endTurn(s)
    expect(s.round).toBe(2)
  })
})
