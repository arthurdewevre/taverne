/**
 * Corrections de la V3.0.3 : difficulté annoncée = difficulté du jet, temps qui s'écoule,
 * PNJ qui suivent le joueur, tours jamais enregistrés deux fois, ouvertures variées.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { buildCharacter, CLASSES, standardArray } from '../engine/content'
import { drawOpening, newCampaign, restoreSnapshot, revealedSet, snapshot, undoLastTurn } from '../engine/campaign'
import { dynamicContext } from '../engine/context'
import { advanceTime, applyChanges, clockLabel } from '../engine/state'
import { parseWorldMarkdown } from '../engine/world'
import { seededRng, setRng } from '../engine/dice'
import type { ArbiterOutput, TurnEnd } from '../engine/schemas'
import type { SystemEvent, Turn } from '../engine/types'
import { imposeSuggestion, recordMemories, rejoinScene, toSuggestions } from './turn'

const dir = 'src/worlds/sombrecloche'
const world = { ...parseWorldMarkdown(readdirSync(dir).filter((f) => f.endsWith('.md')).sort().map((f) => readFileSync(join(dir, f), 'utf8'))), id: 'monde-test' }
const hero = () => buildCharacter({ name: 'Anselme', appearance: 'Cape de drap fin.', className: CLASSES[0].name, background: 'Déshérité', abilities: standardArray(CLASSES[0]) })

function arbiter(): ArbiterOutput {
  return {
    decision: 'resoudre',
    question: null,
    refus: null,
    alternative: null,
    action: 'x',
    jet: { requis: true, competence: 'Perception', caracteristique: 'SAG', difficulte: 'difficile', avantage: null, raison: null },
    reussite: { faits: [], changements: [] },
    echec: { faits: [], consequence: 'perte_de_temps', changements: [] },
    toujours: [],
    minutes: 10,
    pnj_concernes: [],
    dialogue: false,
    tension: 3,
    combat: null,
  }
}

let restore: (() => void) | null = null
afterEach(() => {
  restore?.()
  restore = null
})

describe('difficulté des suggestions', () => {
  it('la difficulté annoncée est celle du jet, quoi que propose l’arbitre', () => {
    const a = arbiter()
    imposeSuggestion(a, { skill: 'Perception', difficulty: 'facile' })
    expect(a.jet).toMatchObject({ requis: true, competence: 'Perception', difficulte: 'facile', caracteristique: null })
  })

  it('une suggestion « sans jet » ne déclenche pas de jet', () => {
    const a = arbiter()
    imposeSuggestion(a, { skill: null, difficulty: null })
    expect(a.jet.requis).toBe(false)
  })

  it('les anciennes suggestions (sans difficulté) laissent l’arbitre décider', () => {
    const a = arbiter()
    imposeSuggestion(a, { skill: 'Perception', difficulty: undefined })
    expect(a.jet.difficulte).toBe('difficile')
  })

  it('une suggestion avec compétence a toujours une difficulté', () => {
    const end = { zone: '', lieu: '', suggestions: [
      { texte: 'Écouter', competence: 'Perception', difficulte: null, type: 'prudente' },
      { texte: 'Attendre', competence: null, difficulte: 'facile', type: 'inattendue' },
    ] } as TurnEnd
    const [a, b] = toSuggestions(end)
    expect(a.difficulty).toBe('moyen')
    expect(b).toMatchObject({ skill: null, difficulty: null })
  })
})

describe('temps du monde', () => {
  it('les actions courtes font avancer l’horloge', () => {
    const camp = newCampaign(hero(), world, 'ville:sombrecloche')
    camp.state.time = { day: 1, hour: 21, weather: 'brume' }
    const ev: SystemEvent[] = []
    for (let i = 0; i < 12; i++) advanceTime(camp.state, 10, ev)
    expect(clockLabel(camp.state.time)).toBe('Jour 1, 23 h')
    advanceTime(camp.state, 75, ev)
    expect(clockLabel(camp.state.time)).toBe('Jour 2, 0 h 15')
  })

  it('« Fatigue +0 » n’est ni appliqué ni affiché', () => {
    const camp = newCampaign(hero(), world, 'ville:sombrecloche')
    const r = applyChanges(camp.state, [{ op: 'ressource', target: 'fatigue', amount: 0, text: null, raison: null, item: null }], { world, turn: 1, additionMode: 'strict', revealed: new Set() })
    expect(r.events).toHaveLength(0)
  })
})

describe('PNJ accompagnateurs', () => {
  it('un PNJ vivant resté « ailleurs » dans le registre mais présent dans le récit rejoint la scène', () => {
    const camp = newCampaign(hero(), world, 'ville:sombrecloche')
    const ctx = { world, turn: 1, additionMode: 'strict' as const, revealed: new Set<string>() }
    applyChanges(camp.state, [{ op: 'rencontre', target: 'pnj:ingenieur-balthazar', amount: null, text: null, raison: null, item: null }], ctx)
    applyChanges(camp.state, [{ op: 'deplacement', target: 'lieu:route-des-digues', amount: 240, text: null, raison: null, item: null }], ctx)
    const p = { type: 'mort_qui_parle', detail: 'Balthazar parle alors qu’il est absent', citation: '« En théorie », dit Balthazar.' }
    const moved = rejoinScene(camp.state, [p])
    expect(moved.has(p)).toBe(true)
    expect(camp.state.npcs['pnj:ingenieur-balthazar'].location).toBe('lieu:route-des-digues')
  })
})

describe('tours enregistrés une seule fois', () => {
  const turn = (n: number, before: string) => ({ n, action: `a${n}`, actionKind: 'libre', resultLabel: '', narration: '', suggestions: [], events: [], zone: '', place: '', at: 0, before }) as Turn

  it('revenir à l’instantané retire un tour déjà ajouté (pas de doublon après « Réessayer »)', () => {
    const camp = newCampaign(hero(), world, 'ville:sombrecloche')
    const before = snapshot(camp)
    camp.turns.push(turn(1, before))
    camp.turnCount = 1
    restoreSnapshot(camp, before)
    expect(camp.turns).toHaveLength(0)
    expect(camp.turnCount).toBe(0)
  })

  it('annuler retire exactement un tour', () => {
    const camp = newCampaign(hero(), world, 'ville:sombrecloche')
    camp.turns.push(turn(1, snapshot(camp)))
    camp.turnCount = 1
    camp.turns.push(turn(2, snapshot(camp)))
    camp.turnCount = 2
    expect(undoLastTurn(camp)).toBe('a2')
    expect(camp.turns.map((t) => t.n)).toEqual([1])
  })
})

describe('ouvertures variées', () => {
  it('le tirage change de lieu, d’accroche et d’heure d’une partie à l’autre', () => {
    restore = setRng(seededRng(7))
    const draws = Array.from({ length: 40 }, () => drawOpening(world)!)
    expect(new Set(draws.map((d) => d.place)).size).toBeGreaterThanOrEqual(4)
    expect(new Set(draws.map((d) => d.hook)).size).toBeGreaterThanOrEqual(6)
    expect(new Set(draws.map((d) => d.hour)).size).toBeGreaterThanOrEqual(4)
    for (const d of draws) {
      expect(world.entries[d.place]).toBeDefined()
      if (d.giver) expect(world.entries[d.giver]?.type).toBe('pnj')
    }
  })

  it('la campagne démarre au lieu, à l’heure et avec la météo tirés', () => {
    restore = setRng(seededRng(3))
    const camp = newCampaign(hero(), world)
    expect(camp.opening).toBeDefined()
    expect(camp.state.location).toBe(camp.opening!.place)
    expect(camp.state.time.hour).toBe(camp.opening!.hour)
    expect(camp.state.time.weather).toBe(camp.opening!.weather)
  })
})

describe('contexte allégé du narrateur', () => {
  it('ni caractéristiques ni identifiants d’objets pour le narrateur, tout pour l’arbitre', () => {
    const camp = newCampaign(hero(), world, 'ville:sombrecloche')
    const nar = dynamicContext(camp, world, revealedSet(camp), { role: 'narrateur', action: 'regarder' })
    const arb = dynamicContext(camp, world, revealedSet(camp), { role: 'arbitre', action: 'regarder' })
    expect(nar).not.toContain('Caractéristiques :')
    expect(arb).toContain('Caractéristiques :')
    expect(nar.length).toBeLessThan(arb.length)
  })

  it('les souvenirs des tours relus en entier ne sont pas répétés au narrateur', () => {
    const camp = newCampaign(hero(), world, 'ville:sombrecloche')
    camp.turns.push({ n: 1, action: 'a', actionKind: 'libre', resultLabel: '', narration: 'x', suggestions: [], events: [], zone: '', place: '', at: 0, before: '' } as Turn)
    camp.state.memories.push({ id: 'm1', turn: 1, text: 'Souvenir du tour un, déjà dans l’historique.', keywords: ['regarder'], entities: [], scope: 'campagne' })
    const nar = dynamicContext(camp, world, revealedSet(camp), { role: 'narrateur', action: 'regarder' })
    const arb = dynamicContext(camp, world, revealedSet(camp), { role: 'arbitre', action: 'regarder' })
    expect(nar).not.toContain('Souvenir du tour un')
    expect(arb).toContain('Souvenir du tour un')
  })
})

describe('souvenirs extraits par le modèle économique', () => {
  it('les identifiants recopiés entre crochets sont nettoyés', () => {
    const camp = newCampaign(hero(), world, 'ville:sombrecloche')
    recordMemories(camp, { souvenirs: [{ texte: 'Bertille s’est méfiée.', mots_cles: ['Bertille'], entites: ['[pnj:bertille-aubergiste]', 'ville:port-anguille'] }], tournures: ['un gobelet trouble'] }, 2)
    expect(camp.state.memories.at(-1)).toMatchObject({ entities: ['pnj:bertille-aubergiste', 'ville:port-anguille'], keywords: ['bertille'] })
    expect(camp.state.recentPhrases).toContain('un gobelet trouble')
  })
})
