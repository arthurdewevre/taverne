/**
 * Boucle de jeu : chaîne de vérité d'un tour (section J2 / L1).
 *   1. l'app lit l'action ;
 *   2. l'ARBITRE (JSON strict) décide du jet, de la difficulté et des conséquences ;
 *   3. l'app lance les dés et applique les changements légaux ;
 *   4. le NARRATEUR raconte le résultat figé (streaming) et renvoie fin_de_tour ;
 *   5. la PASSE DE CONTRÔLE vérifie la continuité ; correction ciblée du passage fautif si besoin.
 *
 * Ce module ne dépend pas de React : il manipule une Campaign et des callbacks.
 */
import type Anthropic from '@anthropic-ai/sdk'
import type { AiConfig, BetaMessageParam, BetaTextBlockParam, Usage } from '../ai/client'
import { addUsage, cachedText, callJSON, callStream, toolSchema, ZERO_USAGE } from '../ai/client'
import { arbiterSystem, DIRECTOR_SYSTEM, MEMORY_SYSTEM, narratorSystem, PATCH_SYSTEM, PREVIOUSLY_SYSTEM, REVIEW_SYSTEM, SUMMARY_SYSTEM } from '../ai/prompts'
import type { ArbiterOutput, Change, MemoryOut, TurnEnd } from '../engine/schemas'
import { ArbiterSchema, DirectorSchema, PatchSchema, PreviouslySchema, ReviewSchema, SummarySchema, TurnEndSchema } from '../engine/schemas'
import type { Campaign, Memory, RollResult, Suggestion, SystemEvent, Turn, WorldBible } from '../engine/types'
import { chance, DC_TABLE, findSkill, resultLabel, skillCheck, skillModifier, SKILL_NAMES, normalize } from '../engine/rules'
import { advanceTime, applyChanges, clockLabel, trainAfterRoll, turnXp } from '../engine/state'
import type { ApplyContext } from '../engine/state'
import { dynamicContext, historyBlocks, keywords, presentNpcs } from '../engine/context'
import { revealedSet, saveRevealed, snapshot, zoneFor } from '../engine/campaign'
import { entryToText, field, worldIndex, worldSummary } from '../engine/world'
import { uid } from '../engine/dice'
import type { Settings } from './settings'
import { styleOf } from './settings'
import { setupCombat } from '../engine/combat/engine'
import { autoResolve } from '../engine/combat/ai'
import { finishCombat, partyCombatants } from './combatFlow'

export interface GameDeps {
  cfg: AiConfig
  settings: Settings
  world: WorldBible
  camp: Campaign
  onText?: (full: string) => void
  onPhase?: (phase: string) => void
  signal?: AbortSignal
}

export interface PendingRoll {
  skill: string | null
  ability: RollResult['ability']
  difficulty: RollResult['difficulty']
  advantage: RollResult['advantage']
  modifier: number
  dc: number
  chance: number
  reason: string | null
}

export type Prepared =
  | { kind: 'clarifier'; question: string; usage: Usage }
  | { kind: 'refuser'; refus: string; alternative: string | null; usage: Usage }
  | { kind: 'pret'; action: string; actionKind: Turn['actionKind']; arbiter: ArbiterOutput; roll: PendingRoll | null; usage: Usage; contextChars: number }

// ---------------------------------------------------------------------------
// Contexte commun (prompts système en cache)
// ---------------------------------------------------------------------------

/** Contexte fixe du monde (résumé + index), mis en cache côté API. */
function worldBlock(world: WorldBible): string {
  return `${worldSummary(world)}\n\nINDEX DE LA BIBLE (identifiants existants — n'en utilise aucun autre) :\n${worldIndex(world)}\n\nCOMPÉTENCES DU JEU : ${SKILL_NAMES.join(', ')}`
}

function systemBlocks(deps: GameDeps, role: 'arbitre' | 'narrateur'): BetaTextBlockParam[] {
  const ttl = deps.cfg.cacheTtl
  const head = role === 'arbitre' ? arbiterSystem(deps.settings.language) : narratorSystem(styleOf(deps.settings))
  return [{ type: 'text', text: head }, cachedText(worldBlock(deps.world), ttl)]
}

/**
 * Messages : historique (un bloc par tour, point de cache sur le dernier) puis
 * contexte dynamique et consigne du tour. D'un tour à l'autre, seul le bloc du
 * nouveau tour est écrit en cache : les précédents sont relus (10 fois moins cher).
 */
function turnMessages(deps: GameDeps, dynamic: string, instruction: string, excludeLast = false): BetaMessageParam[] {
  const camp = excludeLast ? { ...deps.camp, turns: deps.camp.turns.slice(0, -1) } : deps.camp
  const blocks = historyBlocks(camp)
  const history: BetaTextBlockParam[] = blocks.map((text, i) => (i === blocks.length - 1 ? cachedText(text, deps.cfg.cacheTtl) : { type: 'text', text }))
  return [{ role: 'user', content: [...history, { type: 'text', text: `${dynamic}\n\n${instruction}` }] }]
}

function addCost(camp: Campaign, u: Usage): void {
  camp.cost.usd += u.usd
  camp.cost.input += u.input
  camp.cost.output += u.output
  camp.cost.cacheRead += u.cacheRead
  camp.cost.cacheWrite += u.cacheWrite
}

function applyCtx(deps: GameDeps): ApplyContext {
  return { world: deps.world, turn: deps.camp.turnCount + 1, additionMode: deps.settings.additionMode, revealed: revealedSet(deps.camp) }
}

// ---------------------------------------------------------------------------
// 1-2. Arbitre
// ---------------------------------------------------------------------------

function isComplex(action: string, kind: Turn['actionKind'], deps: GameDeps): boolean {
  // Rare exprès : l'arbitre économique suffit dans la grande majorité des cas.
  return kind === 'libre' && action.length > 140 && deps.camp.state.tension >= 7
}

/** Suggestion choisie par le joueur : sa compétence et sa difficulté annoncées font foi. */
export type PickedSuggestion = Pick<Suggestion, 'skill' | 'difficulty'>

/** La difficulté annoncée sur une suggestion est un engagement : l'app impose ce jet à l'arbitre. */
function suggestionHint(sug: PickedSuggestion | undefined): string {
  if (!sug) return ''
  if (sug.skill && sug.difficulty) return `\n(Le joueur a choisi une suggestion annoncée avec un jet de ${sug.skill}, difficulté ${sug.difficulty} (DD ${DC_TABLE[sug.difficulty]}). L'application lancera exactement ce jet : écris les conséquences de réussite et d'échec en conséquence.)`
  if (!sug.skill && sug.difficulty === null) return "\n(Le joueur a choisi une suggestion annoncée sans jet : l'application n'en lancera pas ; décris le résultat d'une action réussie.)"
  return `\n(Le joueur a choisi une suggestion ${sug.skill ? `associée à la compétence ${sug.skill}` : 'sans jet'} ; garde-la sauf incohérence.)`
}

export function imposeSuggestion(data: ArbiterOutput, sug: PickedSuggestion | undefined): void {
  if (!sug || data.decision !== 'resoudre') return
  if (sug.skill && sug.difficulty) data.jet = { ...data.jet, requis: true, competence: sug.skill, caracteristique: null, difficulte: sug.difficulty }
  else if (!sug.skill && sug.difficulty === null) data.jet = { ...data.jet, requis: false }
}

export async function prepareTurn(deps: GameDeps, action: string, actionKind: Turn['actionKind'], suggestion?: PickedSuggestion): Promise<Prepared> {
  const { camp, cfg } = deps
  deps.onPhase?.('Le narrateur réfléchit…')
  const dynamic = dynamicContext(camp, deps.world, revealedSet(camp), { role: 'arbitre', action })
  const hint = suggestionHint(suggestion)
  const instruction = `ACTION DU JOUEUR (tour ${camp.turnCount + 1}) : « ${action} »${hint}\n\nDécide en JSON selon tes règles.`
  const model = cfg.strongArbiter && isComplex(action, actionKind, deps) ? cfg.narratorModel : cfg.arbiterModel
  const { data, usage } = await callJSON(cfg, ArbiterSchema, {
    model,
    system: systemBlocks(deps, 'arbitre'),
    messages: turnMessages(deps, dynamic, instruction),
    maxTokens: 6000,
    effort: 'low',
    signal: deps.signal,
  })
  addCost(camp, usage)
  imposeSuggestion(data, suggestion)
  if (data.decision === 'clarifier' && data.question) return { kind: 'clarifier', question: data.question, usage }
  if (data.decision === 'refuser' && data.refus) return { kind: 'refuser', refus: data.refus, alternative: data.alternative, usage }
  let roll: PendingRoll | null = null
  if (data.jet.requis) {
    const difficulty = data.jet.difficulte ?? 'moyen'
    const skill = findSkill(data.jet.competence)?.name ?? data.jet.competence
    const { mod, ability } = skillModifier(camp.state.character, skill, data.jet.caracteristique ?? undefined)
    roll = { skill, ability, difficulty, advantage: data.jet.avantage, modifier: mod, dc: DC_TABLE[difficulty], chance: chance(mod, DC_TABLE[difficulty], data.jet.avantage), reason: data.jet.raison }
  }
  return { kind: 'pret', action, actionKind, arbiter: data, roll, usage, contextChars: dynamic.length }
}

/** Le dé est tiré par l'app (jamais par l'IA), au moment du geste du joueur. */
export function rollFor(deps: GameDeps, p: PendingRoll): RollResult {
  return skillCheck(deps.camp.state.character, p.skill, p.difficulty, p.advantage, p.ability)
}

// ---------------------------------------------------------------------------
// 3. Application déterministe
// ---------------------------------------------------------------------------

interface Resolution {
  facts: string[]
  events: SystemEvent[]
  applied: string[]
  rejected: string[]
  combatIntro: string | null
}

function resolve(deps: GameDeps, prep: Extract<Prepared, { kind: 'pret' }>, roll: RollResult | undefined): Resolution {
  const { camp } = deps
  const st = camp.state
  const a = prep.arbiter
  const success = roll ? roll.success : true
  const branch = success ? a.reussite : a.echec
  const ctx = applyCtx(deps)
  const changes: Change[] = [...branch.changements, ...a.toujours]
  const fromLoc = st.location
  const res = applyChanges(st, changes, ctx)
  // Les PNJ impliqués qui étaient sur place suivent le personnage (escorte, guide) :
  // sinon ils « disparaissent » du registre et le narrateur cesse de les faire exister.
  if (st.location !== fromLoc) followers(st, fromLoc, a.pnj_concernes)
  saveRevealed(camp, ctx.revealed)
  const events = [...res.events]
  // Le temps passe (hors trajet déjà compté par un déplacement)
  const travelled = changes.some((c) => c.op === 'deplacement' && (c.amount ?? 0) > 0)
  if (!travelled) advanceTime(st, Math.max(1, a.minutes || 5), events)
  // Progression : compétence utilisée, XP de base, statistiques de réussite
  if (roll) {
    const ev = trainAfterRoll(st.character, roll.skill)
    if (ev) events.push(ev)
    st.rollHistory.push(roll.success)
    if (st.rollHistory.length > 60) st.rollHistory.splice(0, st.rollHistory.length - 60)
  }
  applyChanges(st, [{ op: 'xp', amount: turnXp(roll ? roll.success : null), target: null, text: null, raison: null, item: null }], ctx)
  st.dialogueStreak = a.dialogue ? st.dialogueStreak + 1 : 0
  st.tension = Math.max(0, Math.min(10, Math.round(a.tension)))
  // Zone et moment à jour
  st.zone = zoneFor(deps.world, st.location, st.time.hour)

  const facts = [...branch.faits]
  if (!success && a.echec.consequence !== 'aucune') facts.push(`Conséquence durable de l'échec : ${a.echec.consequence.replace(/_/g, ' ')}.`)

  // Combat déclenché par l'arbitre
  let combatIntro: string | null = null
  if (a.combat && !st.combat) {
    const party = partyCombatants(deps)
    const cs = setupCombat(a.combat, st.character, party, camp.turnCount + 1)
    if (a.combat.quick && deps.settings.quickCombatAuto) {
      autoResolve(cs)
      st.combat = cs
      const end = finishCombat(deps, cs, null)
      events.push(...end.events)
      facts.push(`Escarmouche résolue : ${cs.log.filter((l) => l.notable).map((l) => l.text).slice(-6).join(' ; ')}. Issue : ${cs.status}.`)
      st.combat = undefined
    } else {
      st.combat = cs
      combatIntro = `UN COMBAT COMMENCE : ${a.combat.description}. Ordre d'initiative : ${cs.order.map((id) => cs.combatants.find((c) => c.id === id)!.name).join(', ')}. Écris seulement 2 à 3 phrases qui posent la scène au moment où l'initiative est lancée, sans résoudre aucune attaque.`
      events.push({ kind: 'info', text: '⚔ COMBAT' })
    }
  }
  return { facts, events, applied: res.applied, rejected: res.rejected, combatIntro }
}

function followers(st: Campaign['state'], fromLoc: string, ids: string[]): void {
  for (const id of ids) {
    const n = st.npcs[id]
    if (n && !n.inParty && n.status !== 'mort' && n.status !== 'parti' && n.location === fromLoc) n.location = st.location
  }
}

function rollText(r: RollResult | undefined): string {
  if (!r) return 'Aucun jet (action sans risque).'
  const adv = r.advantage ? ` avec ${r.advantage === 'avantage' ? 'avantage' : 'désavantage'} (dés ${r.rolls.join(' et ')})` : ''
  return `Jet de ${r.skill ?? r.ability}${adv} : d20 = ${r.natural}, ${r.modifier >= 0 ? '+' : ''}${r.modifier} → ${r.total} contre difficulté ${r.dc}. ${r.critical === 'nat20' ? 'RÉUSSITE CRITIQUE (20 naturel).' : r.critical === 'nat1' ? 'ÉCHEC CRITIQUE (1 naturel) : échec spectaculaire.' : r.success ? 'RÉUSSITE.' : 'ÉCHEC.'}`
}

function resolutionText(action: string, roll: RollResult | undefined, r: Resolution): string {
  const parts = [`ACTION DU JOUEUR : « ${action} »`, `RÉSULTAT FIGÉ : ${rollText(roll)}`, `FAITS À RACONTER :\n${r.facts.map((f) => `- ${f}`).join('\n') || '- (aucun fait particulier)'}`]
  if (r.events.length) parts.push(`CHANGEMENTS D'ÉTAT APPLIQUÉS (à refléter fidèlement) :\n${r.events.map((e) => `- ${e.text}`).join('\n')}`)
  if (r.rejected.length) parts.push(`CHANGEMENTS REFUSÉS PAR L'APPLICATION (ils N'ONT PAS eu lieu, ne les raconte pas) :\n${r.rejected.map((e) => `- ${e}`).join('\n')}`)
  if (r.combatIntro) parts.push(r.combatIntro)
  return parts.join('\n\n')
}

// ---------------------------------------------------------------------------
// 4. Narrateur
// ---------------------------------------------------------------------------

const FIN_DE_TOUR = {
  name: 'fin_de_tour',
  description: 'Termine le tour : zone, lieu précis et 3 suggestions. À appeler une fois, après la narration.',
  input_schema: toolSchema(TurnEndSchema),
  strict: true,
} as Anthropic.Beta.BetaTool

export interface Narration {
  text: string
  end: TurnEnd
  usage: Usage
}

export async function narrate(deps: GameDeps, resolution: string, opts: { excludeLast?: boolean; correction?: string; phase?: string } = {}): Promise<Narration> {
  const { camp, cfg } = deps
  deps.onPhase?.(opts.phase ?? 'Le narrateur écrit…')
  const dynamic = dynamicContext(camp, deps.world, revealedSet(camp), { role: 'narrateur', action: resolution })
  const correction = opts.correction ? `\n\nCORRECTION DEMANDÉE : ${opts.correction}\nRéécris ce tour en corrigeant ces points, sans rien changer au résultat.` : ''
  const instruction = `${resolution}${correction}\n\nÉcris maintenant la narration de ce tour, puis appelle fin_de_tour.`
  const res = await callStream(cfg, {
    model: cfg.narratorModel,
    system: systemBlocks(deps, 'narrateur'),
    messages: turnMessages(deps, dynamic, instruction, opts.excludeLast),
    maxTokens: 8000,
    effort: cfg.effort,
    noThinking: !cfg.narratorThinking,
    tools: [FIN_DE_TOUR],
    signal: deps.signal,
    onText: (_d, full) => deps.onText?.(full),
  })
  let usage = res.usage
  addCost(camp, res.usage)
  const call = res.toolInputs.find((t) => t.name === 'fin_de_tour')
  const parsed = call ? TurnEndSchema.safeParse(call.input) : null
  let end: TurnEnd
  if (parsed?.success) end = parsed.data
  else {
    // Le narrateur n'a pas appelé l'outil (tool_choice auto) : on le reconstitue à part.
    const r = await callJSON(cfg, TurnEndSchema, {
      model: cfg.cheapModel,
      system: [{ type: 'text', text: 'À partir de cette narration de jeu de rôle et de l’état, produis la fin de tour (zone, lieu, 3 suggestions prudente/audacieuse/inattendue avec compétence et difficulté). Compétences possibles : ' + SKILL_NAMES.join(', ') }],
      messages: [{ role: 'user', content: `${dynamic.slice(0, 6000)}\n\nNARRATION :\n${res.text}` }],
      maxTokens: 2000,
      signal: deps.signal,
    })
    usage = addUsage(usage, r.usage)
    addCost(camp, r.usage)
    end = r.data
  }
  return { text: res.text.trim(), end, usage }
}

// ---------------------------------------------------------------------------
// 5. Passe de contrôle de continuité
// ---------------------------------------------------------------------------

function registryText(deps: GameDeps): string {
  const st = deps.camp.state
  const dead = Object.values(st.npcs).filter((n) => n.status === 'mort' || n.status === 'parti').map((n) => `${n.name} [${n.id}] (${n.status})`)
  const present = presentNpcs(st).map((n) => `${n.name} [${n.id}] (${n.attitude})`)
  return `REGISTRE D'ÉTAT :\n- Personnage : ${st.character.name}, PV ${st.character.hp}/${st.character.maxHp}\n- Apparence et tenue (fixes, ce ne sont pas des objets d'inventaire) : ${st.character.appearance}\n- Armes équipées et inventaire : ${st.character.inventory.map((i) => i.name).join(', ')}\n- Lieu : ${st.locationName} [${st.location}], jour ${st.time.day} ${st.time.hour} h\n- PNJ présents : ${present.join(', ') || 'aucun'}\n- Morts ou partis : ${dead.join(', ') || 'aucun'}\n- PNJ connus : ${Object.values(st.npcs).map((n) => `${n.name} [${n.id}]`).join(', ')}`
}

/** Comparaison tolérante (espaces, apostrophes et guillemets typographiques). */
function loose(s: string): string {
  return s.replace(/[’']/g, "'").replace(/[«»"“”]/g, '"').replace(/\s+/g, ' ').trim().toLowerCase()
}

/** Contradictions qui justifient une correction automatique ; les autres sont seulement signalées. */
const SERIOUS = new Set(['mort_qui_parle', 'objet_absent', 'arme_differente', 'connaissance_impossible', 'lieu_incoherent', 'nombre_ennemis', 'degats_incoherents', 'resultat_modifie', 'langue_etrangere', 'nom_ou_apparence'])

export interface CheckProblem {
  type: string
  detail: string
  citation: string
}

export interface Review {
  problems: string[]
  found: CheckProblem[]
  memories: MemoryOut
  usage: Usage
  raw: unknown
}

/**
 * Relecture d'une narration par le modèle économique, en UN appel : contrôle de continuité
 * (si `check`) + souvenirs + tournures. Le narrateur (modèle cher) n'écrit plus que le récit,
 * le lieu et les suggestions.
 */
export async function reviewNarration(deps: GameDeps, text: string, resolution: string, check: boolean): Promise<Review> {
  const { camp, cfg } = deps
  const { data, usage } = await callJSON(cfg, ReviewSchema, {
    model: cfg.cheapModel,
    system: [{ type: 'text', text: check ? REVIEW_SYSTEM : MEMORY_SYSTEM }],
    messages: [{ role: 'user', content: `${registryText(deps)}\n\n${resolution}\n\nTEXTE ${check ? 'À CONTRÔLER' : 'DE NARRATION'} :\n${text}` }],
    maxTokens: 2500,
    signal: deps.signal,
  })
  addCost(camp, usage)
  // Une contradiction dont la citation n'existe pas dans le texte est une fausse alerte.
  const body = loose(text)
  const found = check ? data.contradictions.filter((c) => c.citation.trim().length > 3 && body.includes(loose(c.citation))) : []
  return { problems: found.map((c) => `${c.type} : ${c.detail}`), found, memories: { souvenirs: data.souvenirs.slice(0, 3), tournures: data.tournures.slice(0, 5) }, usage, raw: data }
}

/** Contrôle de continuité seul (scripts de scénarios). */
export function continuityCheck(deps: GameDeps, text: string, resolution: string): Promise<Review> {
  return reviewNarration(deps, text, resolution, true)
}

/** Souvenirs d'un texte sans contrôle (ouverture, régénération) ; un échec n'empêche rien. */
async function memoriesOf(deps: GameDeps, text: string, resolution: string): Promise<{ memories: MemoryOut; usage: Usage }> {
  try {
    const r = await reviewNarration(deps, text, resolution, false)
    return { memories: r.memories, usage: r.usage }
  } catch {
    return { memories: { souvenirs: [], tournures: [] }, usage: ZERO_USAGE }
  }
}

/**
 * Corrige seulement les passages fautifs (modèle économique), au lieu de faire
 * réécrire tout le tour par le narrateur. Renvoie le texte corrigé, ou null.
 */
export async function patchNarration(deps: GameDeps, text: string, problems: CheckProblem[]): Promise<{ text: string | null; usage: Usage }> {
  const { data, usage } = await callJSON(deps.cfg, PatchSchema, {
    model: deps.cfg.cheapModel,
    system: [{ type: 'text', text: PATCH_SYSTEM }],
    messages: [{ role: 'user', content: `${registryText(deps)}\n\nCONTRADICTIONS :\n${problems.map((p) => `- ${p.type} : ${p.detail}\n  citation : « ${p.citation} »`).join('\n')}\n\nTEXTE :\n${text}` }],
    maxTokens: 1500,
    signal: deps.signal,
  })
  addCost(deps.camp, usage)
  let out = text
  let changed = false
  for (const r of data.remplacements) {
    if (!r.avant.trim() || r.avant === r.apres) continue
    if (out.includes(r.avant)) {
      out = out.replace(r.avant, r.apres)
      changed = true
    }
  }
  return { text: changed ? out : null, usage }
}

/**
 * Contradictions « PNJ absent qui agit » portant sur un PNJ vivant et connu : il a
 * accompagné le joueur sans que le registre le suive. On le replace dans la scène
 * (au lieu de réécrire le texte, ce qui faisait parler le personnage du joueur à sa place).
 */
function namedIn(name: string, hay: string): boolean {
  const full = normalize(name)
  const last = full.split(' ').pop() ?? ''
  return hay.includes(full) || (last.length >= 5 && ` ${hay} `.includes(` ${last} `))
}

export function rejoinScene(st: Campaign['state'], found: CheckProblem[]): Set<CheckProblem> {
  const out = new Set<CheckProblem>()
  const present = new Set(presentNpcs(st).map((n) => n.id))
  for (const p of found) {
    if (p.type !== 'mort_qui_parle' && p.type !== 'autre') continue
    const hay = normalize(`${p.citation} ${p.detail}`)
    const n = Object.values(st.npcs).find((x) => x.status !== 'mort' && x.status !== 'parti' && !present.has(x.id) && x.kind !== 'figurant' && namedIn(x.name, hay))
    if (!n) continue
    n.location = st.location
    out.add(p)
  }
  return out
}

// ---------------------------------------------------------------------------
// Assemblage d'un tour
// ---------------------------------------------------------------------------

export function toSuggestions(end: TurnEnd): Suggestion[] {
  return end.suggestions.slice(0, 3).map((s) => {
    const skill = s.competence ? (findSkill(s.competence)?.name ?? s.competence) : null
    // Une compétence sans difficulté (ou l'inverse) n'aurait pas de jet cohérent : on complète.
    const difficulty = skill ? (s.difficulte ?? 'moyen') : null
    return { text: s.texte, skill, difficulty, kind: s.type }
  })
}

export function recordMemories(camp: Campaign, end: MemoryOut, turn: number): void {
  for (const m of end.souvenirs) {
    // Le modèle recopie parfois les identifiants avec leurs crochets « [pnj:x] » : on les retire.
    const entities = m.entites.map((e) => e.replace(/^\s*\[|\]\s*$/g, '').trim()).filter(Boolean)
    const mem: Memory = { id: uid('mem-'), turn, text: m.texte, keywords: m.mots_cles.map((k) => k.toLowerCase()), entities, scope: 'campagne' }
    // Conflits signalés plutôt qu'écrasés (J2)
    const kw = new Set(keywords(m.texte))
    const rival = camp.state.memories.find((o) => o.entities.some((e) => mem.entities.includes(e)) && keywords(o.text).filter((w) => kw.has(w)).length >= 3 && normalize(o.text) !== normalize(mem.text))
    if (rival && /\bne\b|\bpas\b|jamais|plus\b/.test(normalize(m.texte)) !== /\bne\b|\bpas\b|jamais|plus\b/.test(normalize(rival.text))) mem.conflict = `Possible conflit avec le souvenir du tour ${rival.turn} : « ${rival.text} »`
    camp.state.memories.push(mem)
  }
  camp.state.recentPhrases.push(...end.tournures)
  if (camp.state.recentPhrases.length > 40) camp.state.recentPhrases.splice(0, camp.state.recentPhrases.length - 40)
}

/** Résout un tour préparé : application, narration, contrôle. Renvoie le tour enregistré. */
export async function resolveTurn(deps: GameDeps, prep: Extract<Prepared, { kind: 'pret' }>, roll: RollResult | undefined, before: string): Promise<Turn> {
  const { camp } = deps
  const r = resolve(deps, prep, roll)
  const resolution = resolutionText(prep.action, roll, r)
  let nar = await narrate(deps, resolution)
  let usage = addUsage(prep.usage, nar.usage)
  let checkRaw: unknown
  let alerts: string[] = []
  let memories: MemoryOut = { souvenirs: [], tournures: [] }
  if (nar.text) {
    const check = deps.settings.continuityCheck
    deps.onPhase?.(check ? 'Vérification de la continuité…' : 'Le narrateur range ses souvenirs…')
    try {
      const chk = await reviewNarration(deps, nar.text, resolution, check)
      usage = addUsage(usage, chk.usage)
      memories = chk.memories
      checkRaw = chk.raw
      alerts = chk.problems
      for (const p of chk.problems) camp.alerts.push({ turn: camp.turnCount + 1, text: p, at: Date.now() })
      // Un PNJ vivant mais noté ailleurs qui parle dans la scène l'a suivie : on corrige le registre, pas le texte.
      const moved = rejoinScene(camp.state, chk.found)
      const serious = chk.found.filter((p) => SERIOUS.has(p.type) && !moved.has(p))
      if (serious.length) {
        // Correction ciblée et économique ; la réécriture complète reste manuelle (bouton Corriger).
        deps.onPhase?.('Correction d’un détail…')
        const fix = await patchNarration(deps, nar.text, serious)
        usage = addUsage(usage, fix.usage)
        if (fix.text) {
          nar = { ...nar, text: fix.text }
          deps.onText?.(fix.text)
        }
      }
    } catch {
      /* le contrôle est un filet de sécurité : son échec ne bloque pas le tour */
    }
  }
  camp.turnCount += 1
  const st = camp.state
  const turn: Turn = {
    n: camp.turnCount,
    action: prep.action,
    actionKind: prep.actionKind,
    roll,
    resultLabel: roll ? resultLabel(roll) : r.combatIntro ? 'Combat' : 'Pas de lancer',
    narration: nar.text,
    suggestions: toSuggestions(nar.end),
    events: r.events,
    zone: nar.end.zone || st.zone,
    place: nar.end.lieu || st.locationName,
    clock: clockLabel(st.time),
    at: Date.now(),
    before,
    checkAlerts: alerts,
    debug: { arbiter: prep.arbiter, applied: r.applied, rejected: r.rejected, check: checkRaw, contextChars: prep.contextChars, cost: usage.usd, tokens: usage },
  }
  turn.resolution = resolution
  st.zone = turn.zone
  recordMemories(camp, memories, turn.n)
  camp.turns.push(turn)
  camp.updatedAt = camp.lastPlayedAt = Date.now()
  updateDirector(camp)
  return turn
}

/** Régénère (ou corrige) la narration du dernier tour sans relancer les dés ni réappliquer l'état. */
export async function renarrateLast(deps: GameDeps, correction?: string): Promise<Turn | null> {
  const { camp } = deps
  const last = camp.turns[camp.turns.length - 1] as Turn | undefined
  if (!last?.resolution) return null
  camp.state.memories = camp.state.memories.filter((m) => m.turn !== last.n)
  const nar = await narrate(deps, last.resolution, { excludeLast: true, correction, phase: correction ? 'Correction…' : 'Le narrateur réécrit…' })
  last.narration = nar.text
  last.suggestions = toSuggestions(nar.end)
  last.zone = nar.end.zone || last.zone
  last.place = nar.end.lieu || last.place
  const mem = await memoriesOf(deps, nar.text, last.resolution)
  recordMemories(camp, mem.memories, last.n)
  if (correction) camp.reports.push({ turn: last.n, text: correction, context: last.resolution.slice(0, 2000), at: Date.now() })
  return last
}

// ---------------------------------------------------------------------------
// Ouverture, directeur, mémoire
// ---------------------------------------------------------------------------

/** Plan secret du directeur (L2) : arc en 3 actes, menaces et horloges. */
export async function prepareDirector(deps: GameDeps, quick = false): Promise<void> {
  const { camp, cfg, world } = deps
  deps.onPhase?.('Le directeur prépare la campagne…')
  const threats = Object.values(world.entries).filter((e) => e.type === 'menace' || e.type === 'faction' || e.type === 'quete' || e.type === 'secret')
  // L'accroche tirée au sort passe en tête, le reste est mélangé : le directeur ne relit plus toujours les mêmes fiches dans le même ordre.
  const op = camp.opening
  threats.sort((a, b) => (a.id === op?.hook ? -1 : b.id === op?.hook ? 1 : Math.random() - 0.5))
  const opening = op
    ? `\n\nOUVERTURE TIRÉE AU SORT (à respecter) : lieu de départ ${world.entries[op.place]?.name ?? op.place} [${op.place}]${op.hook ? ` ; accroche : ${world.entries[op.hook]?.name} [${op.hook}]` : ''}${op.giver ? ` ; PNJ lié : ${world.entries[op.giver]?.name} [${op.giver}]` : ''} ; situation : ${op.situation}. « lieu_depart » = ${op.place} ; « etape » décrit cette situation précise.`
    : ''
  const { data, usage } = await callJSON(cfg, DirectorSchema, {
    model: quick ? cfg.cheapModel : cfg.narratorModel,
    system: [{ type: 'text', text: DIRECTOR_SYSTEM }, cachedText(worldBlock(world), cfg.cacheTtl)],
    messages: [{ role: 'user', content: `PERSONNAGE : ${camp.state.character.name}, ${camp.state.character.className}, ${camp.state.character.background}.\n\nFICHES (menaces, factions, quêtes, secrets) :\n${threats.slice(0, 40).map((e) => entryToText(e, e.fields, 600)).join('\n\n')}${opening}` }],
    maxTokens: 6000,
    effort: quick ? 'low' : 'medium',
    signal: deps.signal,
  })
  addCost(camp, usage)
  const st = camp.state
  // Horloges des menaces choisies (en plus de celles de la bible)
  const threatsOut = data.menaces.map((m) => {
    const existing = st.clocks.find((k) => k.id === `horloge:${m.id}`)
    if (existing) return { id: m.id, name: m.nom, goal: m.but, clockId: existing.id }
    const clockId = `horloge:${m.id}`
    st.clocks.push({ id: clockId, name: m.nom, segments: Math.max(4, Math.min(8, Math.round(m.segments))), filled: 0, kind: 'menace', outcome: m.issue, steps: m.etapes })
    return { id: m.id, name: m.nom, goal: m.but, clockId }
  })
  camp.director = { acts: data.actes.map((a) => ({ title: a.titre, goal: a.but })), currentAct: 0, threats: threatsOut, secretsToReveal: data.secrets, hooks: data.accroches, currentStep: data.etape }
  // Lieu et PNJ de départ choisis dans la bible
  const ctx = applyCtx(deps)
  const start = op && world.entries[op.place] ? op.place : data.lieu_depart
  if (world.entries[start]) applyChanges(st, [{ op: 'deplacement', target: start, amount: 0, text: null, raison: null, item: null }], ctx)
  const startNpcs = [...new Set([...(op?.giver ? [op.giver] : []), ...data.pnj_depart])].filter((id) => world.entries[id]).slice(0, 3)
  applyChanges(
    st,
    startNpcs.map((id) => ({ op: 'rencontre' as const, target: id, amount: null, text: null, raison: null, item: null })),
    ctx,
  )
  // Le compagnon de départ est avec le joueur, où qu'il commence.
  for (const n of Object.values(st.npcs)) if (n.inParty) n.location = st.location
  st.zone = zoneFor(world, st.location, st.time.hour)
  camp.initialState = JSON.stringify(st)
}

/** Étape courante transmise au narrateur : acte en cours + menace la plus avancée + accroche. */
export function updateDirector(camp: Campaign): void {
  const d = camp.director
  if (!d) return
  const doneQuests = camp.state.quests.filter((q) => q.status !== 'active').length
  d.currentAct = Math.min(d.acts.length - 1, Math.max(d.currentAct, Math.floor(camp.turnCount / 35), doneQuests >= 2 ? 1 : 0, doneQuests >= 4 ? 2 : 0))
  const act = d.acts[d.currentAct]
  const threat = camp.state.clocks.filter((k) => k.kind === 'menace' && !k.done).sort((a, b) => b.filled / b.segments - a.filled / a.segments)[0]
  const hook = d.hooks[camp.turnCount % Math.max(1, d.hooks.length)]
  d.currentStep = [act ? `Acte ${d.currentAct + 1} « ${act.title} » : ${act.goal}.` : '', threat ? `Menace la plus avancée : ${threat.name} (${threat.filled}/${threat.segments})${threat.steps?.[threat.filled] ? `, prochaine étape : ${threat.steps[threat.filled]}` : ''} — fais-en sentir les signes.` : '', hook && camp.state.quests.filter((q) => q.status === 'active').length === 0 ? `Si le joueur manque de direction, glisse cette accroche : ${hook}.` : '']
    .filter(Boolean)
    .join(' ')
}

/** Scène d'ouverture (tour 1). */
export async function openingScene(deps: GameDeps): Promise<Turn> {
  const { camp } = deps
  const st = camp.state
  const before = snapshot(camp)
  const present = presentNpcs(st)
  const op = camp.opening
  const hook = op?.hook ? deps.world.entries[op.hook] : undefined
  const resolution = `SCÈNE D'OUVERTURE. Présente le personnage (${st.character.name}, ${st.character.className}, ${st.character.background}) dans ${st.locationName}, au jour ${st.time.day}, ${st.time.hour} h, météo : ${st.time.weather}. ${present.length ? `PNJ présents : ${present.map((n) => n.name).join(', ')}.` : ''} ${op ? `Situation de départ : ${op.situation}.` : ''} ${hook ? `Accroche à amorcer (sans tout révéler) : ${hook.name} — ${field(hook, 'objectif') ?? ''}.` : ''} ${camp.director ? `Situation voulue par le directeur : ${camp.director.currentStep}` : ''} Ouvre in medias res, au milieu de cette situation : au plus une phrase d'ambiance générale, pas d'arrivée en ville ni de panorama. 3 à 5 paragraphes courts, et termine sur une situation qui appelle une action.`
  const nar = await narrate(deps, resolution, { phase: 'Le narrateur plante le décor…' })
  camp.turnCount += 1
  const turn: Turn = { n: camp.turnCount, action: 'Le début de l’aventure', actionKind: 'debut', resultLabel: 'Prologue', narration: nar.text, suggestions: toSuggestions(nar.end), events: [], zone: nar.end.zone || st.zone, place: nar.end.lieu || st.locationName, at: Date.now(), before, debug: { cost: nar.usage.usd, tokens: nar.usage } }
  turn.resolution = resolution
  const mem = await memoriesOf(deps, nar.text, resolution)
  turn.debug!.cost = nar.usage.usd + mem.usage.usd
  recordMemories(camp, mem.memories, turn.n)
  camp.turns.push(turn)
  updateDirector(camp)
  return turn
}

/** Tous les ~10 tours : résumé cumulatif + mise à jour des fiches PNJ (modèle économique). */
export async function maybeSummarize(deps: GameDeps, force = false): Promise<boolean> {
  const { camp, cfg } = deps
  const st = camp.state
  const last = st.summarizedAt ?? 0
  if (!force && camp.turnCount - last < 10) return false
  const turns = camp.turns.filter((t) => t.n > last)
  if (!turns.length) return false
  const npcs = Object.values(st.npcs).filter((n) => n.kind !== 'monstre')
  const { data, usage } = await callJSON(cfg, SummarySchema, {
    model: cfg.cheapModel,
    system: [{ type: 'text', text: SUMMARY_SYSTEM }],
    messages: [
      {
        role: 'user',
        content: `RÉSUMÉ EXISTANT :\n${st.summary || '(aucun)'}\n\nHEURE ACTUELLE : ${clockLabel(st.time)}\n\nPNJ RENCONTRÉS :\n${npcs.map((n) => `[${n.id}] ${n.name} (${n.status}, ${n.attitude}${n.inParty ? ', dans le groupe' : ''}) — sait : ${n.knows.join(' ; ') || 'rien de particulier'}`).join('\n')}\n\nTOURS RÉCENTS :\n${turns.map((t) => `Tour ${t.n} (${t.clock ? `${t.clock}, ` : ''}${t.place}) — ${t.action} → ${t.resultLabel}\n${t.narration}\n${t.events.map((e) => e.text).join(' | ')}`).join('\n\n')}`,
      },
    ],
    maxTokens: 6000,
    signal: deps.signal,
  })
  addCost(camp, usage)
  st.summary = data.resume
  for (const p of data.pnj) {
    const n = st.npcs[p.id]
    if (!n || n.status === 'mort') continue
    n.mood = p.humeur
    n.knows = Array.from(new Set([...n.knows, ...p.sait])).slice(-20)
    n.opinion = p.pense_du_joueur
  }
  for (const c of data.chronologie) st.timeline.push({ turn: camp.turnCount, day: st.time.day, hour: st.time.hour, text: c })
  st.summarizedAt = camp.turnCount
  return true
}

/** Résumé « Précédemment… » après une absence de plus de 12 heures (L6). */
export async function previously(deps: GameDeps): Promise<string> {
  const { camp, cfg } = deps
  const st = camp.state
  const clocks = st.clocks.filter((k) => !k.done).map((k) => `${k.name} ${k.filled}/${k.segments}`)
  const lastTurns = camp.turns.slice(-3).map((t) => `${t.action} → ${t.resultLabel}. ${t.narration.slice(-500)}`)
  const { data, usage } = await callJSON(cfg, PreviouslySchema, {
    model: cfg.cheapModel,
    system: [{ type: 'text', text: PREVIOUSLY_SYSTEM }],
    messages: [{ role: 'user', content: `Lieu : ${st.locationName}. Groupe : ${presentNpcs(st).filter((n) => n.inParty).map((n) => n.name).join(', ') || 'seul'}.\nQuêtes : ${st.quests.filter((q) => q.status === 'active').map((q) => q.name).join(', ') || 'aucune'}.\nHorloges : ${clocks.join(', ')}.\nRésumé : ${st.summary}\nSouvenirs récents : ${st.memories.slice(-5).map((m) => m.text).join(' ; ')}\nDerniers tours :\n${lastTurns.join('\n')}` }],
    maxTokens: 1500,
    signal: deps.signal,
  })
  addCost(camp, usage)
  const text = data.lignes.slice(0, 5).join('\n')
  camp.previously = { text, at: Date.now() }
  return text
}

export { ZERO_USAGE }
