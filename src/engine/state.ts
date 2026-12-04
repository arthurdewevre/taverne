/**
 * Registre d'état (source de vérité, section J2).
 *
 * L'IA propose des changements structurés ; cette fonction les valide un par
 * un et n'applique que ceux qui sont légaux : objet présent, cible vivante,
 * identifiant existant… Les refus sont renvoyés pour le panneau de debug.
 */
import type { Attitude, CampaignState, Character, Clock, EquipSlot, Item, NpcState, SystemEvent, WorldBible, WorldEntry } from './types'
import { ATTITUDES } from './types'
import type { Change, ItemSpec } from './schemas'
import { armorClass, findSkill, gainXp, normalize, trainSkill } from './rules'
import { field, parseAttitude, parseStats } from './world'
import { uid } from './dice'

export type AdditionMode = 'strict' | 'souple'

export interface ApplyResult {
  applied: string[]
  rejected: string[]
  events: SystemEvent[]
}

export interface ApplyContext {
  world: WorldBible
  turn: number
  additionMode: AdditionMode
  revealed: Set<string>
}

const SLOTS: EquipSlot[] = ['tete', 'corps', 'bras', 'jambes', 'cape', 'anneau1', 'anneau2', 'collier', 'main1', 'main2']
const SLOT_ALIASES: Record<string, EquipSlot> = {
  tete: 'tete',
  casque: 'tete',
  corps: 'corps',
  torse: 'corps',
  armure: 'corps',
  bras: 'bras',
  bouclier: 'bras',
  jambes: 'jambes',
  bottes: 'jambes',
  cape: 'cape',
  manteau: 'cape',
  anneau: 'anneau1',
  anneau1: 'anneau1',
  anneau2: 'anneau2',
  collier: 'collier',
  amulette: 'collier',
  main: 'main1',
  main1: 'main1',
  'main principale': 'main1',
  main2: 'main2',
  'main secondaire': 'main2',
}

export function findItem(c: Character, idOrName: string | null): Item | undefined {
  if (!idOrName) return undefined
  const n = normalize(idOrName)
  return c.inventory.find((i) => i.id === idOrName) ?? c.inventory.find((i) => normalize(i.name) === n) ?? c.inventory.find((i) => normalize(i.name).includes(n) && n.length >= 4)
}

export function itemFromSpec(spec: ItemSpec, quantity = 1): Item {
  const range = spec.category === 'arme' && /distance|arc|arbal|fronde|pistol|fusil/i.test(`${spec.kind} ${spec.name}`) ? 16 : 1
  return {
    id: spec.world_id && /^objet:/.test(spec.world_id) ? `${spec.world_id}#${uid()}` : uid('obj-'),
    name: spec.name,
    category: spec.category,
    rarity: spec.rarity,
    kind: spec.kind ?? undefined,
    value: Math.max(0, Math.round(spec.value || 0)),
    damage: spec.damage ?? undefined,
    range,
    longRange: range > 1 ? range * 2 : undefined,
    acBonus: spec.ac_bonus ?? undefined,
    bonuses: spec.bonus_skill && spec.bonus_value ? { [findSkill(spec.bonus_skill)?.name ?? spec.bonus_skill]: spec.bonus_value } : undefined,
    slot: spec.category === 'arme' ? 'mains' : spec.category === 'armure' ? 'corps' : spec.category === 'bijou' ? 'anneau1' : undefined,
    drawback: spec.drawback ?? undefined,
    description: spec.description ?? undefined,
    quantity: Math.max(1, Math.round(quantity)),
  }
}

/** Crée la fiche vivante d'un PNJ ou monstre de la bible. */
export function npcFromWorld(e: WorldEntry, turn: number): NpcState {
  const stats = parseStats(field(e, 'statistiques'))
  return {
    id: e.id,
    name: e.name,
    kind: e.type === 'monstre' ? 'monstre' : 'pnj',
    attitude: e.type === 'monstre' ? 'HOSTILE' : parseAttitude(field(e, 'attitude de départ envers le joueur')),
    status: 'vivant',
    location: (field(e, 'lieu habituel') ?? '').match(/(ville|lieu):[a-z0-9_-]+/)?.[0],
    knows: (field(e, 'ce qu’il sait') ?? field(e, "ce qu'il sait") ?? '').split(/\s*;\s*|\.\s+/).filter(Boolean).slice(0, 8),
    voice: field(e, 'voix et manière de parler'),
    hp: stats.hp,
    maxHp: stats.hp,
    ac: stats.ac,
    attacks: stats.attacks,
    level: stats.level,
    metAtTurn: turn,
  }
}

export function ensureNpc(state: CampaignState, ctx: ApplyContext, id: string, name?: string | null): NpcState | undefined {
  if (state.npcs[id]) return state.npcs[id]
  const e = ctx.world.entries[id] ?? state.additions.find((a) => a.id === id)
  if (e && (e.type === 'pnj' || e.type === 'monstre')) {
    state.npcs[id] = npcFromWorld(e, ctx.turn)
    return state.npcs[id]
  }
  if (id.startsWith('figurant:')) {
    state.npcs[id] = { id, name: name || id.slice(9).replace(/-/g, ' '), kind: 'figurant', attitude: 'NEUTRE', status: 'vivant', location: state.location, knows: [], metAtTurn: ctx.turn }
    return state.npcs[id]
  }
  return undefined
}

function toAttitude(text: string | null): Attitude | undefined {
  if (!text) return undefined
  const n = normalize(text)
  return ATTITUDES.find((a) => normalize(a) === n) ?? ATTITUDES.find((a) => normalize(a).startsWith(n.slice(0, 5)))
}

/** Avance le temps de jeu ; consomme provisions et horloges de menace (L8, L2). */
export function advanceTime(state: CampaignState, minutes: number, events: SystemEvent[]): void {
  if (!minutes || minutes <= 0) return
  const before = state.time.day * 24 + state.time.hour
  // Les minutes sont conservées d'une action à l'autre : avant, chaque action de moins
  // d'une heure était arrondie à zéro et l'horloge du monde restait figée.
  const totalMin = state.time.hour * 60 + (state.time.minute ?? 0) + Math.round(minutes)
  state.time.day += Math.floor(totalMin / (24 * 60))
  state.time.hour = Math.floor((totalMin % (24 * 60)) / 60)
  state.time.minute = totalMin % 60
  const after = state.time.day * 24 + state.time.hour
  const c = state.character
  // Une ration par jour entamé
  const daysCrossed = Math.floor(after / 24) - Math.floor(before / 24)
  for (let i = 0; i < daysCrossed; i++) {
    if (c.resources.provisions > 0) {
      c.resources.provisions -= 1
      events.push({ kind: 'ressource', text: 'Une ration consommée' })
    } else {
      c.resources.fatigue = Math.min(5, c.resources.fatigue + 1)
      events.push({ kind: 'etat', text: 'Faim : fatigue +1' })
    }
  }
  // Les menaces avancent avec le temps : un segment toutes les 12 heures de jeu.
  const halfDays = Math.floor(after / 12) - Math.floor(before / 12)
  if (halfDays > 0) {
    for (const clk of state.clocks.filter((k) => k.kind === 'menace' && !k.done)) {
      advanceClock(clk, halfDays, events)
    }
  }
  if (minutes >= 60) events.push({ kind: 'temps', text: `${formatDuration(minutes)} passent` })
}

/** « Jour 2, 7 h 40 » */
export function clockLabel(t: { day: number; hour: number; minute?: number }): string {
  return `Jour ${t.day}, ${t.hour} h${t.minute ? ` ${String(t.minute).padStart(2, '0')}` : ''}`
}

export function formatDuration(min: number): string {
  if (min < 60) return `${Math.round(min)} min`
  const h = Math.round(min / 60)
  if (h < 48) return `${h} h`
  return `${Math.round(h / 24)} jours`
}

export function advanceClock(clk: Clock, n: number, events: SystemEvent[]): void {
  if (clk.done) return
  clk.filled = Math.max(0, Math.min(clk.segments, clk.filled + n))
  events.push({ kind: 'horloge', text: `${clk.name} : ${clk.filled}/${clk.segments}` })
  if (clk.filled >= clk.segments) {
    clk.done = true
    events.push({ kind: 'horloge', text: `⚠ ${clk.name} est arrivé à son terme : ${clk.outcome}` })
  }
}

export function timeLabel(hour: number): string {
  if (hour < 5) return 'NUIT'
  if (hour < 8) return 'AUBE'
  if (hour < 12) return 'MATIN'
  if (hour < 14) return 'MIDI'
  if (hour < 18) return 'APRÈS-MIDI'
  if (hour < 21) return 'CRÉPUSCULE'
  return 'NUIT'
}

/**
 * Applique une liste de changements. Chaque changement est validé ;
 * un changement illégal est refusé et n'altère rien.
 */
export function applyChanges(state: CampaignState, changes: Change[], ctx: ApplyContext): ApplyResult {
  const res: ApplyResult = { applied: [], rejected: [], events: [] }
  const c = state.character
  const ok = (s: string, ev?: SystemEvent) => {
    res.applied.push(s)
    if (ev) res.events.push(ev)
  }
  const no = (s: string) => res.rejected.push(s)

  for (const ch of changes) {
    const t = ch.target?.trim() || null
    const amt = ch.amount ?? 0
    switch (ch.op) {
      case 'pv': {
        if (!t || t === 'pj' || t === c.id || normalize(t) === normalize(c.name)) {
          if (c.hp <= 0 && amt < 0) {
            no(`PV : ${c.name} est déjà à terre`)
            break
          }
          const before = c.hp
          c.hp = Math.max(0, Math.min(c.maxHp, c.hp + Math.round(amt)))
          const d = c.hp - before
          if (d < 0) ok(`pv ${d}`, { kind: 'degats', text: `${c.name} perd ${-d} PV${ch.text ? ` (${ch.text})` : ''} [${c.hp}/${c.maxHp}]` })
          else if (d > 0) ok(`pv +${d}`, { kind: 'soin', text: `${c.name} récupère ${d} PV [${c.hp}/${c.maxHp}]` })
          if (c.hp === 0) res.events.push({ kind: 'mort', text: `${c.name} s'effondre, inconscient` })
        } else {
          const n = ensureNpc(state, ctx, t)
          if (!n) {
            no(`PV : entité inconnue ${t}`)
            break
          }
          if (n.status === 'mort') {
            no(`PV : ${n.name} est mort`)
            break
          }
          if (n.hp !== undefined && n.maxHp !== undefined) {
            n.hp = Math.max(0, Math.min(n.maxHp, n.hp + Math.round(amt)))
            if (n.hp === 0) n.status = 'mort'
            else if (amt < 0) n.status = 'blessé'
          } else if (amt < 0) n.status = 'blessé'
          ok(`pv ${n.name} ${amt}`, { kind: amt < 0 ? 'degats' : 'soin', text: amt < 0 ? `${n.name} subit ${-amt} dégâts${n.status === 'mort' ? ' [Mort]' : ' [Blessé]'}` : `${n.name} récupère ${amt} PV` })
          if (n.status === 'mort') res.events.push({ kind: 'mort', text: `${n.name} est mort` })
        }
        break
      }
      case 'objet_gagne': {
        if (!ch.item) {
          no('objet_gagne sans objet')
          break
        }
        const spec = ch.item
        // Un objet notable doit venir de la bible (règle 2) ; sinon il reste « basique ».
        if (spec.world_id && !ctx.world.entries[spec.world_id]) {
          no(`Objet ${spec.name} : ${spec.world_id} n'existe pas dans la bible`)
          break
        }
        if (!spec.world_id && (spec.rarity === 'epique' || spec.rarity === 'legendaire')) {
          no(`Objet ${spec.name} : un objet ${spec.rarity} doit venir de la bible`)
          break
        }
        const qty = Math.max(1, Math.round(amt || 1))
        const existing = c.inventory.find((i) => normalize(i.name) === normalize(spec.name) && (i.category === 'consommable' || i.category === 'munition'))
        if (existing) existing.quantity += qty
        else c.inventory.push(itemFromSpec(spec, qty))
        if (spec.category === 'munition') c.resources.ammo += qty
        ok(`+${qty} ${spec.name}`, { kind: 'objet+', text: `Obtenu : ${spec.name}${qty > 1 ? ` ×${qty}` : ''}` })
        break
      }
      case 'objet_perdu': {
        const it = findItem(c, t)
        if (!it) {
          no(`Objet absent de l'inventaire : ${t}`)
          break
        }
        const qty = Math.max(1, Math.round(amt || 1))
        it.quantity -= qty
        if (it.quantity <= 0) {
          c.inventory = c.inventory.filter((i) => i !== it)
          for (const s of SLOTS) if (c.equipment[s] === it.id) delete c.equipment[s]
        }
        const how = ch.text ? ch.text.charAt(0).toUpperCase() + ch.text.slice(1) : 'Perdu'
        ok(`-${qty} ${it.name}`, { kind: 'objet-', text: `${how} : ${it.name}${qty > 1 ? ` ×${qty}` : ''}` })
        break
      }
      case 'objet_ameliore': {
        const it = findItem(c, t)
        if (!it || !ch.item) {
          no(`Amélioration impossible : ${t}`)
          break
        }
        const old = it.name
        it.name = ch.item.name || it.name
        it.rarity = ch.item.rarity
        if (ch.item.damage) it.damage = ch.item.damage
        if (ch.item.ac_bonus) it.acBonus = ch.item.ac_bonus
        if (ch.item.bonus_skill && ch.item.bonus_value) it.bonuses = { ...(it.bonuses ?? {}), [findSkill(ch.item.bonus_skill)?.name ?? ch.item.bonus_skill]: ch.item.bonus_value }
        if (ch.item.drawback) it.drawback = ch.item.drawback
        it.value = Math.max(it.value, Math.round(ch.item.value || 0))
        ok(`amélioré ${old}`, { kind: 'objet+', text: `Amélioré : ${old} → ${it.name}` })
        break
      }
      case 'equiper': {
        const it = findItem(c, t)
        if (!it) {
          no(`Équiper : objet absent ${t}`)
          break
        }
        const slot = SLOT_ALIASES[normalize(ch.text ?? '')] ?? (it.category === 'arme' ? 'main1' : it.slot && it.slot !== 'mains' ? it.slot : undefined)
        if (!slot) {
          no(`Équiper : emplacement inconnu pour ${it.name}`)
          break
        }
        c.equipment[slot] = it.id
        ok(`équipe ${it.name}`, { kind: 'info', text: `Équipé : ${it.name}` })
        break
      }
      case 'argent': {
        const a = Math.round(amt)
        if (a < 0 && c.money + a < 0) {
          no(`Argent insuffisant (${c.money} pour ${-a})`)
          break
        }
        c.money += a
        ok(`argent ${a}`, { kind: 'argent', text: `${a >= 0 ? '+' : ''}${a} pièces${ch.raison ? ` (${ch.raison})` : ''}` })
        break
      }
      case 'xp': {
        const a = Math.max(0, Math.min(25, Math.round(amt))) // plafonné : l'XP ne s'emballe pas
        const lv = gainXp(c, a)
        ok(`xp +${a}`)
        for (const l of lv) res.events.push({ kind: 'niveau', text: `Niveau ${l} atteint !` })
        break
      }
      case 'deplacement': {
        const dest = t ? (ctx.world.entries[t] ?? state.additions.find((a) => a.id === t)) : undefined
        if (t && !dest) {
          no(`Déplacement : lieu inconnu ${t}`)
          break
        }
        if (dest) {
          if (state.location && state.location !== dest.id) state.links.push([state.location, dest.id])
          state.location = dest.id
          if (!state.discovered.includes(dest.id)) state.discovered.push(dest.id)
        }
        state.locationName = ch.text || dest?.name || state.locationName
        if (amt > 0) advanceTime(state, amt, res.events)
        ok(`déplacement ${state.locationName}`, { kind: 'lieu', text: `Lieu : ${state.locationName}` })
        break
      }
      case 'etat_ajout':
      case 'etat_retrait': {
        const cond = (ch.text ?? '').trim().toLowerCase()
        if (!cond) {
          no('État vide')
          break
        }
        const add = ch.op === 'etat_ajout'
        if (!t || t === 'pj' || t === c.id) {
          if (add) {
            if (!c.conditions.includes(cond)) c.conditions.push(cond)
          } else c.conditions = c.conditions.filter((x) => normalize(x) !== normalize(cond))
          ok(`${add ? '+' : '-'}état ${cond}`, { kind: 'etat', text: `${c.name} ${add ? 'est désormais' : "n'est plus"} ${cond}` })
        } else {
          const n = ensureNpc(state, ctx, t)
          if (!n) {
            no(`État : entité inconnue ${t}`)
            break
          }
          n.notes = add ? `${n.notes ?? ''} [${cond}]`.trim() : (n.notes ?? '').replace(`[${cond}]`, '').trim()
          ok(`état ${n.name} ${cond}`, { kind: 'etat', text: `${n.name} : ${add ? '' : 'plus '}${cond}` })
        }
        break
      }
      case 'attitude': {
        const n = t ? ensureNpc(state, ctx, t) : undefined
        const a = toAttitude(ch.text)
        if (!n || !a) {
          no(`Attitude : ${t} / ${ch.text}`)
          break
        }
        if (n.status === 'mort') {
          no(`Attitude : ${n.name} est mort`)
          break
        }
        if (n.attitude !== a) {
          const prev = n.attitude
          n.attitude = a
          ok(`attitude ${n.name} ${prev}→${a}`, { kind: 'attitude', text: `${n.name} : ${prev} → ${a}${ch.raison ? ` (${ch.raison})` : ''}` })
        }
        break
      }
      case 'rencontre': {
        if (!t) {
          no('Rencontre sans identifiant')
          break
        }
        const isNew = !state.npcs[t]
        const n = ensureNpc(state, ctx, t, ch.text)
        if (!n) {
          no(`Rencontre : ${t} n'existe pas dans la bible (utiliser figurant:… pour un anonyme)`)
          break
        }
        n.location = state.location
        if (isNew) ok(`rencontre ${n.name}`, { kind: 'info', text: `Rencontre : ${n.name}` })
        break
      }
      case 'statut_pnj': {
        const n = t ? ensureNpc(state, ctx, t) : undefined
        const s = normalize(ch.text ?? '') as NpcState['status']
        if (!n || !['vivant', 'blesse', 'mort', 'parti'].includes(s)) {
          no(`Statut : ${t} / ${ch.text}`)
          break
        }
        if (n.status === 'mort' && s !== 'mort') {
          no(`Statut : ${n.name} est mort (résurrection non enregistrée)`)
          break
        }
        n.status = (s === ('blesse' as string) ? 'blessé' : s) as NpcState['status']
        if (n.status === 'mort') n.inParty = false
        ok(`statut ${n.name} ${n.status}`, { kind: n.status === 'mort' ? 'mort' : 'info', text: `${n.name} : ${n.status}` })
        break
      }
      case 'pnj_apprend': {
        const n = t ? ensureNpc(state, ctx, t) : undefined
        if (!n || !ch.text) {
          no(`pnj_apprend : ${t}`)
          break
        }
        if (n.status === 'mort') {
          no(`pnj_apprend : ${n.name} est mort`)
          break
        }
        if (!n.knows.includes(ch.text)) n.knows.push(ch.text)
        ok(`${n.name} apprend`)
        break
      }
      case 'horloge': {
        const clk = state.clocks.find((k) => k.id === t || normalize(k.name) === normalize(t ?? ''))
        if (!clk) {
          no(`Horloge inconnue : ${t}`)
          break
        }
        advanceClock(clk, Math.round(amt || 1), res.events)
        ok(`horloge ${clk.name} ${amt}`)
        break
      }
      case 'quete_ajout': {
        const we = t ? ctx.world.entries[t] : undefined
        if (t && !we) {
          no(`Quête : ${t} absente de la bible`)
          break
        }
        const id = we?.id ?? uid('quete-')
        if (state.quests.some((q) => q.id === id && q.status === 'active')) {
          no(`Quête déjà active : ${id}`)
          break
        }
        const segs = Math.max(4, Math.min(8, Math.round(amt || 6)))
        const clock: Clock = {
          id: `horloge:${id}`,
          name: we?.name ?? ch.text ?? 'Quête',
          segments: segs,
          filled: 0,
          kind: 'quete',
          outcome: 'L’échéance est passée : l’occasion est perdue ou la situation empire.',
          steps: (field(we, 'horloge') ?? '').split(/\s*;\s*|\d+\.\s*/).filter(Boolean),
        }
        state.clocks.push(clock)
        state.quests.push({ id, name: we?.name ?? ch.text ?? 'Quête', objective: field(we, 'objectif') ?? ch.raison ?? '', status: 'active', clockId: clock.id, giver: field(we, 'commanditaire et lieu de départ'), startedAtTurn: ctx.turn })
        ok(`quête ${clock.name}`, { kind: 'quete', text: `Nouvelle quête : ${clock.name}` })
        break
      }
      case 'quete_statut': {
        const q = state.quests.find((x) => x.id === t || normalize(x.name) === normalize(t ?? ''))
        const s = normalize(ch.text ?? '') as 'active' | 'terminee' | 'echouee' | 'abandonnee'
        if (!q || !['active', 'terminee', 'echouee', 'abandonnee'].includes(s)) {
          no(`Statut de quête : ${t} / ${ch.text}`)
          break
        }
        q.status = s
        const clk = state.clocks.find((k) => k.id === q.clockId)
        if (clk && s !== 'active') clk.done = true
        const label = { active: 'relancée', terminee: 'terminée', echouee: 'échouée', abandonnee: 'abandonnée' }[s]
        ok(`quête ${q.name} ${s}`, { kind: 'quete', text: `Quête ${label} : ${q.name}` })
        break
      }
      case 'reputation': {
        if (!t || !ctx.world.entries[t]) {
          no(`Réputation : faction inconnue ${t}`)
          break
        }
        const rep = (c.reputation[ctx.world.id] = c.reputation[ctx.world.id] ?? {})
        rep[t] = Math.max(-10, Math.min(10, (rep[t] ?? 0) + Math.max(-5, Math.min(5, Math.round(amt)))))
        ok(`réputation ${t} ${amt}`, { kind: 'attitude', text: `Réputation ${ctx.world.entries[t].name} : ${rep[t] >= 0 ? '+' : ''}${rep[t]}` })
        break
      }
      case 'ressource': {
        const map: Record<string, keyof Character['resources']> = { provisions: 'provisions', rations: 'provisions', lumiere: 'light', lumière: 'light', munitions: 'ammo', fatigue: 'fatigue' }
        const key = map[normalize(t ?? '')] ?? map[t ?? '']
        if (!key) {
          no(`Ressource inconnue : ${t}`)
          break
        }
        const a = Math.round(amt)
        if (a === 0) break // « Fatigue +0 » : rien à appliquer ni à afficher
        if (a < 0 && key !== 'fatigue' && c.resources[key] + a < 0) {
          no(`Ressource insuffisante : ${t}`)
          break
        }
        c.resources[key] = key === 'fatigue' ? Math.max(0, Math.min(5, c.resources[key] + a)) : c.resources[key] + a
        const label = { provisions: 'Provisions', light: 'Lumière', ammo: 'Munitions', fatigue: 'Fatigue' }[key]
        ok(`${label} ${a}`, { kind: 'ressource', text: `${label} ${a >= 0 ? '+' : ''}${a} (${c.resources[key]})` })
        break
      }
      case 'groupe': {
        const n = t ? ensureNpc(state, ctx, t) : undefined
        if (!n || n.status === 'mort') {
          no(`Groupe : ${t}`)
          break
        }
        const join = amt >= 1
        if (join && Object.values(state.npcs).filter((x) => x.inParty).length >= 5) {
          no('Groupe complet (6 membres)')
          break
        }
        n.inParty = join
        ok(`groupe ${n.name} ${join}`, { kind: 'info', text: `${n.name} ${join ? 'rejoint le groupe' : 'quitte le groupe'}` })
        break
      }
      case 'secret_revele': {
        if (!t || !ctx.world.entries[t]) {
          no(`Secret inconnu : ${t}`)
          break
        }
        ctx.revealed.add(t)
        ok(`secret ${t}`, { kind: 'info', text: `Révélation : ${ctx.world.entries[t].name}` })
        break
      }
      case 'plan': {
        if (!t || !ctx.world.entries[t] || ctx.world.entries[t].type !== 'plan') {
          no(`Plan inconnu : ${t}`)
          break
        }
        state.plane = t
        ok(`plan ${t}`, { kind: 'lieu', text: `Passage vers : ${ctx.world.entries[t].name}` })
        break
      }
      case 'ajout_monde': {
        const name = ch.text ?? 'Sans nom'
        if (ctx.additionMode === 'strict') {
          no(`Ajout refusé (mode Strict) : ${name}`)
          break
        }
        const type = (t ?? 'lieu').replace(/:.*/, '')
        const slug = normalize(name).replace(/\s+/g, '-').slice(0, 30)
        const id = `${type}:${slug}`
        if (ctx.world.entries[id] || state.additions.some((a) => a.id === id)) {
          no(`Ajout en conflit : ${id} existe déjà`)
          break
        }
        state.additions.push({ id, type, name, fields: { description: ch.raison ?? '' }, pending: true })
        ok(`ajout ${id}`, { kind: 'info', text: `Ajout de campagne (à valider) : ${name}` })
        break
      }
      default:
        no(`Opération inconnue : ${(ch as Change).op}`)
    }
  }
  return res
}

export function currentAC(c: Character): number {
  return armorClass(c) + (c.conditions.includes('protégé') ? 5 : 0)
}

/** XP de base par tour : l'XP monte à chaque action (annexe D), un peu plus en cas de réussite. */
export function turnXp(success: boolean | null): number {
  return success === null ? 1 : success ? 2 : 1
}

/** Entraîne la compétence utilisée et renvoie l'événement « Visée +1 » le cas échéant. */
export function trainAfterRoll(c: Character, skill: string | null): SystemEvent | null {
  if (!skill) return null
  const r = trainSkill(c, skill, 1)
  if (r?.leveled) return { kind: 'competence', text: `${findSkill(skill)?.name ?? skill} +${r.rank}` }
  return null
}

/** Objet d'inventaire à partir d'une fiche objet:… de la bible (butin, récompenses). */
export function worldItemSpec(e: WorldEntry): ItemSpec {
  const type = normalize(field(e, 'type') ?? '')
  const category: ItemSpec['category'] = /arme/.test(type) ? 'arme' : /armure|bouclier/.test(type) ? 'armure' : /bijou|anneau|amulette|collier/.test(type) ? 'bijou' : /consom|potion/.test(type) ? 'consommable' : /relique/.test(type) ? 'relique' : /outil/.test(type) ? 'outil' : 'divers'
  const rv = normalize(field(e, 'rareté et valeur') ?? '')
  const rarity: ItemSpec['rarity'] = /legend/.test(rv) ? 'legendaire' : /epiq/.test(rv) ? 'epique' : /rare/.test(rv) ? 'rare' : /ameli|peu commun|inhabituel/.test(rv) ? 'ameliore' : 'basique'
  const value = parseInt(/(\d+)/.exec(field(e, 'rareté et valeur') ?? '')?.[1] ?? '10', 10)
  const fx = field(e, 'effets et bonus') ?? ''
  const dmg = /(\d*d\d+(?:\s*[+-]\s*\d+)?)/i.exec(fx)?.[1]?.replace(/\s+/g, '') ?? null
  const ac = /CA\s*\+?\s*(\d+)|\+(\d+)\s*(?:à la\s*)?CA/i.exec(fx)
  const bonus = /\+(\d+)\s+(?:en\s+|à\s+|aux?\s+)?([A-ZÀ-Ýa-zà-ÿ][a-zà-ÿ ]{3,25})/.exec(fx)
  const skill = bonus ? findSkill(bonus[2].trim()) : undefined
  return {
    name: e.name,
    category,
    rarity,
    kind: category === 'arme' ? (/distance|arc|arbal|fronde/i.test(fx + type) ? 'distance' : /deux mains/i.test(fx + type) ? 'deux mains' : 'une main') : null,
    value,
    damage: category === 'arme' ? dmg : category === 'consommable' ? dmg : null,
    ac_bonus: ac ? parseInt(ac[1] ?? ac[2], 10) : null,
    bonus_skill: skill?.name ?? null,
    bonus_value: skill && bonus ? parseInt(bonus[1], 10) : null,
    drawback: field(e, 'contreparties') ?? null,
    description: fx || null,
    world_id: e.id,
  }
}
