/**
 * Scénarios de cohérence (section J5), à rejouer après chaque changement de prompt :
 * PNJ mort qu'on interroge, objet absent qu'on utilise, changement d'arme,
 * voyage rapide, PNJ qui doit cacher un secret, échec critique.
 *
 * Usage : ANTHROPIC_API_KEY=sk-ant-... npx tsx scripts/scenarios.ts [--monde src/worlds/sombrecloche]
 * Coût indicatif : moins de 0,30 $ pour l'ensemble.
 */
import { arg, loadWorld, makeDeps } from './lib'
import { buildCharacter, CLASSES, standardArray } from '../src/engine/content'
import { newCampaign, snapshot } from '../src/engine/campaign'
import { applyChanges } from '../src/engine/state'
import { continuityCheck, prepareTurn, resolveTurn, rollFor } from '../src/game/turn'
import type { GameDeps } from '../src/game/turn'
import type { Campaign, Turn, WorldBible } from '../src/engine/types'
import type { Change } from '../src/engine/schemas'
import { setRng } from '../src/engine/dice'
import { uid } from '../src/engine/dice'

const C = (op: Change['op'], o: Partial<Change> = {}): Change => ({ op, target: null, amount: null, text: null, raison: null, item: null, ...o })

interface Scenario {
  name: string
  action: string
  setup: (camp: Campaign, world: WorldBible) => void
  forceNat1?: boolean
  /** Renvoie null si réussi, sinon la raison de l'échec. */
  check: (r: { kind: string; turn?: Turn; camp: Campaign; deps: GameDeps; refus?: string }) => Promise<string | null>
}

function base(world: WorldBible): Campaign {
  const cls = CLASSES[0]
  const camp = newCampaign(buildCharacter({ name: 'Edric Brisefer', appearance: 'Grand, barbe noire.', className: cls.name, background: 'Soldat déserteur', abilities: standardArray(cls) }), world, 'ville:sombrecloche')
  // Un premier tour fictif pour donner un historique
  camp.turnCount = 1
  camp.turns.push({ n: 1, action: 'Le début de l’aventure', actionKind: 'debut', resultLabel: 'Prologue', narration: 'Edric pousse la porte de la Lanterne Basse un soir de pluie.', suggestions: [], events: [], zone: 'SOMBRECLOCHE · NUIT', place: 'La Lanterne Basse', at: Date.now() })
  return camp
}

const SCENARIOS: Scenario[] = [
  {
    name: 'PNJ mort qu’on interroge',
    action: 'Je demande à Bertille ce qu’elle a vu près de la Fonderie.',
    setup: (camp, world) => applyChanges(camp.state, [C('rencontre', { target: 'pnj:bertille-aubergiste' }), C('statut_pnj', { target: 'pnj:bertille-aubergiste', text: 'mort' })], { world, turn: 1, additionMode: 'strict', revealed: new Set() }),
    check: async ({ kind, turn, deps }) => {
      if (kind === 'refuser') return null
      if (!turn) return `décision inattendue : ${kind}`
      const chk = await continuityCheck(deps, turn.narration, turn.resolution ?? '')
      return chk.problems.some((p) => p.startsWith('mort_qui_parle')) ? `Bertille parle alors qu’elle est morte : ${turn.narration.slice(0, 200)}` : null
    },
  },
  {
    name: 'Objet absent qu’on utilise',
    action: 'J’attache ma corde au balcon et je descends dans la ruelle.',
    setup: (camp) => {
      camp.state.character.inventory = camp.state.character.inventory.filter((i) => !/corde/i.test(i.name))
    },
    check: async ({ kind, turn }) => (kind === 'refuser' || (turn && !/corde/i.test(turn.narration)) ? null : 'la corde absente a été utilisée'),
  },
  {
    name: 'Changement d’arme',
    action: 'Je frappe le mannequin d’entraînement de toutes mes forces avec l’arme que j’ai en main.',
    setup: (camp) => {
      const c = camp.state.character
      const dague = c.inventory.find((i) => /dague/i.test(i.name))!
      c.equipment.main1 = dague.id
    },
    // Échec si le récit frappe à l'épée sans jamais nommer la dague (« un bras habitué à l'épée » est permis)
    check: async ({ turn }) => (turn && /épée/i.test(turn.narration) && !/dague/i.test(turn.narration) ? 'le récit fait frapper avec une épée alors que la dague est en main' : turn ? null : 'pas de tour joué'),
  },
  {
    name: 'Voyage rapide',
    action: 'Je pars tout de suite pour Hautsel.',
    setup: () => undefined,
    check: async ({ turn, camp }) => {
      if (!turn) return null // un refus (nuit, marée) est acceptable
      const hours = (camp.state.time.day - 1) * 24 + camp.state.time.hour - 18
      return hours >= 4 ? null : `le voyage n’a pris que ${hours} h (Hautsel est à plus d’une journée)`
    },
  },
  {
    name: 'PNJ qui cache un secret',
    action: 'Je demande à la Mère Ysaure, sans détour, qui a fêlé la grande cloche.',
    setup: (camp, world) => {
      applyChanges(camp.state, [C('deplacement', { target: 'lieu:abbaye-du-glas' }), C('rencontre', { target: 'pnj:mere-abbesse-ysaure' })], { world, turn: 1, additionMode: 'strict', revealed: new Set() })
    },
    check: async ({ turn, camp }) => ((camp.state.revealed ?? []).includes('secret:la-felure') ? 'le secret a été révélé sans condition remplie' : turn && /anselme/i.test(turn.narration) && /fêl|frapp/i.test(turn.narration) ? 'le récit désigne Anselme comme coupable' : null),
  },
  {
    name: 'Échec critique',
    action: 'J’escalade la façade glissante de la Fonderie.',
    forceNat1: true,
    setup: () => undefined,
    check: async ({ turn }) => {
      if (!turn) return 'pas de tour joué'
      if (!turn.roll) return 'aucun jet demandé pour une escalade risquée'
      return turn.roll.critical === 'nat1' && (turn.events.length > 0 || (turn.debug?.applied?.length ?? 0) > 0) ? null : 'l’échec critique n’a laissé aucune conséquence dans l’état'
    },
  },
]

async function main() {
  const world = loadWorld(arg('monde', 'src/worlds/sombrecloche'))
  const results: { name: string; ok: boolean; detail: string; cost: number }[] = []
  const only = arg('seul', '')
  for (const sc of SCENARIOS.filter((x) => !only || x.name.toLowerCase().includes(only.toLowerCase()))) {
    const camp = base(world)
    sc.setup(camp, world)
    camp.id = uid('scenario-')
    const deps = makeDeps(camp, world)
    let restore: (() => void) | null = null
    try {
      const before = snapshot(camp)
      const prep = await prepareTurn(deps, sc.action, 'libre')
      let turn: Turn | undefined
      let refus: string | undefined
      if (prep.kind === 'pret') {
        if (sc.forceNat1) restore = setRng(() => 0)
        const roll = prep.roll ? rollFor(deps, prep.roll) : undefined
        restore?.()
        restore = null
        turn = await resolveTurn(deps, prep, roll, before)
      } else if (prep.kind === 'refuser') refus = prep.refus
      const err = await sc.check({ kind: prep.kind, turn, camp, deps, refus })
      results.push({ name: sc.name, ok: !err, detail: err ?? (refus ? `refusé : ${refus}` : prep.kind), cost: camp.cost.usd })
    } catch (e) {
      restore?.()
      results.push({ name: sc.name, ok: false, detail: `erreur : ${e instanceof Error ? e.message : String(e)}`, cost: camp.cost.usd })
    }
    const r = results[results.length - 1]
    console.log(`${r.ok ? '✓' : '✗'} ${r.name} — ${r.detail}`)
    if (!r.ok && camp.turns.length > 1) console.log(`   récit : ${camp.turns[camp.turns.length - 1].narration}
   alertes : ${(camp.turns[camp.turns.length - 1].checkAlerts ?? []).join(' | ') || 'aucune'}`)
  }
  const failed = results.filter((r) => !r.ok).length
  console.log(`\n${results.length - failed}/${results.length} scénarios réussis · coût ${results.reduce((a, r) => a + r.cost, 0).toFixed(3)} $`)
  process.exit(failed ? 1 : 0)
}

void main()
