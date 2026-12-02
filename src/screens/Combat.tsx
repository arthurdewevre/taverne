/** Écran de combat tactique : plateau en cases, initiative, actions, journal. */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { z } from 'zod'
import { useStore } from '../store'
import type { CombatState, Combatant, Tile } from '../engine/combat/types'
import { actAttack, actDash, actDisengage, actDodge, actFlee, actHelp, actHide, actItem, actOffhand, actSecondWind, actStand, activeCombatant, castSpell, endTurn, get, giveOrder, hitChance, log, moveTo, spellTargets, statusLabel } from '../engine/combat/engine'
import type { ActionResult } from '../engine/combat/engine'
import { alive, areaCells, dist, onEdge, reachable, setTile, standing, tileAt } from '../engine/combat/grid'
import { endCombatFlow, narrateMoments, runNpcTurn } from '../game/combatFlow'
import { npcOptions, scriptedChoice } from '../engine/combat/ai'
import type { NpcOption } from '../engine/combat/ai'
import { callJSON } from '../ai/client'
import { skillCheck, skillModifier, SKILL_NAMES, DC_TABLE } from '../engine/rules'
import { DIFFICULTIES } from '../engine/schemas'
import { sfxDice, vibrate, playMood } from '../ui/fx'

const CELL = 40

export const BOARD_SKINS: Record<string, { floor: string; grid: string; wall: string; label: string }> = {
  taverne: { floor: '#2a2119', grid: '#3d3024', wall: '#0e0b08', label: 'Planches' },
  vide: { floor: '#111014', grid: '#24222b', wall: '#000', label: 'Vide' },
  pierre: { floor: '#3a3835', grid: '#4d4a45', wall: '#141312', label: 'Pierre' },
  aube: { floor: '#cdbb98', grid: '#b39f7a', wall: '#5a4a35', label: 'Aube' },
}

const TILE_FILL: Partial<Record<Tile, string>> = { '~': '#21485e', ':': '#5a4a3a', o: '#6b4f2f', c: '#5d5141', h: '#4a5a3a', '=': '#6d6458', O: '#050505', '*': '#2a2119', ',': '#3c4a2c' }
const TILE_LABEL: Record<Tile, string> = { '.': 'sol', '#': 'mur', '~': 'eau (difficile)', ':': 'décombres (difficile)', o: 'obstacle (demi-couvert)', c: 'muret (couvert, difficile)', h: 'hauteur', '=': 'escalier (difficile)', O: 'trou', '*': 'sol', ',': 'terrain difficile' }

type Mode = null | 'move' | 'attack' | 'spell' | 'help' | 'order'

const FreeActionSchema = z.object({
  legal: z.boolean(),
  refus: z.string().nullable(),
  competence: z.string(),
  difficulte: z.enum(DIFFICULTIES),
  effet: z.enum(['couvert', 'a_terre', 'aveugler', 'intimider', 'soigner_allie', 'autre']),
  cible_id: z.string().nullable(),
  description: z.string(),
})

export function CombatScreen() {
  const { camp, deps, persist, settings, notify, apiKey } = useStore()
  useStore((s) => s.rev)
  const s = camp!.state.combat as CombatState
  const ch = camp!.state.character
  const [mode, setMode] = useState<Mode>(null)
  const [atkIdx, setAtkIdx] = useState(0)
  const [spellId, setSpellId] = useState<string | null>(null)
  const [hover, setHover] = useState<{ x: number; y: number } | null>(null)
  const [info, setInfo] = useState<string | null>(null)
  const [logOpen, setLogOpen] = useState(false)
  const [running, setRunning] = useState(false)
  const [free, setFree] = useState('')
  const [ending, setEnding] = useState(false)
  const [targetId, setTargetId] = useState<string | null>(null)
  const [sheet, setSheet] = useState<null | 'items' | 'more'>(null)
  /** Où en était le journal quand le joueur a passé la main (résumé « pendant ton attente »). */
  const waitFrom = useRef<{ log: number; hp: number } | null>(null)
  const [, force] = useState(0)
  const rerender = () => force((x) => x + 1)
  const logRef = useRef<HTMLDivElement>(null)

  const active = activeCombatant(s)
  const player = s.combatants.find((c) => c.isPlayer)!
  const myTurn = active.isPlayer && s.status === 'en_cours' && !running

  useEffect(() => {
    logRef.current?.scrollTo({ top: logRef.current.scrollHeight })
  }, [s.log.length])

  useEffect(() => {
    vibrate([80, 60, 160])
    if (settings.musicAuto) void playMood('combat')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const save = useCallback(async () => {
    await persist() // sauvegarde à chaque action : on peut reprendre sur un autre appareil
  }, [persist])

  /** Tours des autres combattants jusqu'au retour du joueur (ou fin du combat). */
  const othersBusy = useRef(false)
  const runOthers = useCallback(async () => {
    // Une seule boucle de tours ennemis à la fois (sinon le tour du joueur pouvait être sauté)
    if (othersBusy.current) return
    othersBusy.current = true
    setRunning(true)
    const from = s.log.length
    let guard = 0
    try {
      while (s.status === 'en_cours' && !activeCombatant(s).isPlayer && guard++ < 50) {
        await runNpcTurn(deps(), s)
        rerender()
        await save()
        await new Promise((r) => setTimeout(r, 350))
      }
      if (s.log.slice(from).some((l) => l.notable) && apiKey) await narrateMoments(deps(), s, from)
    } finally {
      othersBusy.current = false
      setRunning(false)
      rerender()
      await save()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s])

  // Si le combat reprend sur le tour d'un ennemi (rechargement), on le joue.
  useEffect(() => {
    if (s.status === 'en_cours' && !activeCombatant(s).isPlayer) void runOthers()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const act = async (r: ActionResult, keepMode = false) => {
    if (!r.ok) {
      notify(r.error ?? 'Action impossible')
      return
    }
    if (!keepMode) setMode(null)
    sfxDice()
    rerender()
    await save()
  }

  const finishTurn = async () => {
    if (!myTurn) return
    setMode(null)
    setSheet(null)
    waitFrom.current = { log: s.log.length, hp: player.hp }
    endTurn(s)
    rerender()
    await save()
    await runOthers()
  }

  // Raccourcis clavier (PC) : M déplacer, A attaquer, S sort, Espace terminer le tour
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === 'INPUT' || (e.target as HTMLElement)?.tagName === 'TEXTAREA') return
      if (e.key === 'm' || e.key === 'M') setMode((m) => (m === 'move' ? null : 'move'))
      if (e.key === 'a' || e.key === 'A') setMode((m) => (m === 'attack' ? null : 'attack'))
      if (e.key === 's' || e.key === 'S') setMode((m) => (m === 'spell' ? null : 'spell'))
      if (e.key === 'Escape') setMode(null)
      if (e.key === ' ') {
        e.preventDefault()
        void finishTurn()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const reach = useMemo(() => (myTurn && mode === 'move' ? reachable(s, player, s.budget.movement) : new Map()), [myTurn, mode, s, player, s.budget.movement, player.x, player.y])
  const spell = ch.spells.find((x) => x.id === spellId)
  const aoe = mode === 'spell' && spell?.area && hover ? areaCells(s, player, hover, spell.area.shape, spell.area.size) : []

  const onCell = async (x: number, y: number) => {
    const occ = s.combatants.find((c) => alive(c) && c.x === x && c.y === y)
    if (!myTurn) {
      if (occ) setInfo(describe(occ))
      return
    }
    if (mode === 'move') {
      if (reach.has(`${x},${y}`)) await act(moveTo(s, player, { x, y }))
      return
    }
    if (mode === 'attack' && occ && occ.side === 'ennemi') {
      await act(actAttack(s, player, occ.id, atkIdx, ch))
      return
    }
    if (mode === 'spell' && spell) {
      await act(castSpell(s, player, ch, spell.id, { x, y }))
      return
    }
    if (mode === 'help' && occ && occ.side === 'allie') {
      await act(actHelp(s, player, occ.id))
      return
    }
    if (mode === 'order' && occ) {
      const ally = s.combatants.find((c) => c.side === 'allie' && alive(c))
      if (ally && occ.side === 'ennemi') await act(giveOrder(s, ally.id, 'attaquer', occ.id))
      return
    }
    if (occ) {
      if (occ.side === 'ennemi') setTargetId(occ.id)
      else setInfo(describe(occ))
    } else setInfo(`Case ${x},${y} : ${TILE_LABEL[tileAt(s, x, y)]}`)
  }

  const describe = (c: Combatant) => {
    const ch2 = c.side === 'ennemi' && player.attacks[atkIdx] ? ` · ${Math.round(hitChance(s, player, c, player.attacks[atkIdx]) * 100)} % de toucher avec ${player.attacks[atkIdx].name}` : ''
    return `${c.name} — PV ${c.hp}/${c.maxHp}, CA ${c.ac}${c.conditions.length ? `, ${c.conditions.join(', ')}` : ''}${c.attacks.length ? ` · ${c.attacks.map((a) => `${a.name} +${a.bonus} (${a.damage})`).join(', ')}` : ''}${ch2}`
  }

  /** Texte libre : l'IA propose une action légale (compétence + difficulté), l'app tire et applique. */
  const freeAction = async () => {
    if (!free.trim() || !myTurn) return
    if (!s.budget.action) return notify('Action déjà utilisée')
    setRunning(true)
    try {
      const { data } = await callJSON(deps().cfg, FreeActionSchema, {
        model: deps().cfg.cheapModel,
        system: [{ type: 'text', text: `Tu convertis une action libre de combat en action légale. Compétences : ${SKILL_NAMES.join(', ')}. Effets possibles : couvert (crée un couvert sur une case adjacente), a_terre (renverser une cible adjacente), aveugler (sable, cape…), intimider (faire fuir), soigner_allie (soins de fortune à un allié adjacent), autre (effet narratif sans mécanique). Refuse (legal=false) si l'action est impossible avec l'inventaire ou la position.` }],
        messages: [{ role: 'user', content: `Plateau : ${JSON.stringify(s.combatants.filter(alive).map((c) => ({ id: c.id, nom: c.name, camp: c.side, pos: [c.x, c.y] })))}\nJoueur en ${player.x},${player.y}. Inventaire : ${ch.inventory.map((i) => i.name).join(', ')}\nAction : ${free}` }],
        maxTokens: 800,
      })
      if (!data.legal) {
        notify(data.refus ?? 'Action impossible')
        return
      }
      const target = data.cible_id ? get(s, data.cible_id) : undefined
      const r = skillCheck(ch, data.competence, data.difficulte, null)
      s.budget.action = false
      log(s, `${player.name} : ${data.description} — ${r.skill ?? data.competence} ${r.total} contre ${DC_TABLE[data.difficulte]}, ${r.success ? 'réussi' : 'raté'}`, 'info', r.critical !== null)
      if (r.success) {
        if (data.effet === 'couvert') {
          const cell = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([dx, dy]) => ({ x: player.x + dx, y: player.y + dy })).find((p) => tileAt(s, p.x, p.y) === '.' && !s.combatants.some((c) => alive(c) && c.x === p.x && c.y === p.y))
          if (cell) setTile(s, cell.x, cell.y, 'c')
        } else if (target && dist(target, player) <= 1 && data.effet === 'a_terre') target.conditions.push('à terre')
        else if (target && data.effet === 'aveugler') target.conditions.push('aveuglé')
        else if (target && data.effet === 'intimider' && target.personality !== 'fanatique') target.conditions.push('en fuite')
        else if (target && data.effet === 'soigner_allie' && target.side !== 'ennemi' && dist(target, player) <= 1) {
          target.hp = Math.min(target.maxHp, Math.max(1, target.hp + 1 + Math.floor(Math.random() * 4)))
          target.unconscious = false
          target.conditions = target.conditions.filter((x) => x !== 'inconscient')
        }
      }
      setFree('')
      rerender()
      await save()
    } catch (e) {
      notify(e instanceof Error ? e.message : String(e))
    } finally {
      setRunning(false)
    }
  }

  const backToStory = async () => {
    setEnding(true)
    try {
      await endCombatFlow(deps())
      await persist()
      if (settings.musicAuto) void playMood('recit')
    } catch (e) {
      notify(e instanceof Error ? e.message : String(e))
      setEnding(false)
    }
  }

  // --- Zoom / déplacement du plateau (pincement, molette, glisser)
  const [view, setView] = useState({ k: 1, x: 0, y: 0 })
  const pointers = useRef(new Map<number, { x: number; y: number }>())
  const gesture = useRef<{ moved: boolean; dist0?: number; k0?: number } | null>(null)
  const W = s.width * CELL
  const H = s.height * CELL
  const skin = BOARD_SKINS[settings.boardSkin] ?? BOARD_SKINS.taverne

  const stealth = skillModifier(ch, 'Discrétion').mod
  const consumables = ch.inventory.filter((i) => i.category === 'consommable')
  const budget = s.budget
  const ally = s.combatants.find((c) => c.side === 'allie' && alive(c))

  // --- Table claire : qui joue, ce qu'il reste, la cible, ce que veulent les ennemis
  const upcoming = useMemo(() => {
    const out: Combatant[] = []
    for (let i = 1; i <= s.order.length && out.length < 2; i++) {
      const c = get(s, s.order[(s.active + i) % s.order.length])
      if (c && alive(c) && c.id !== active.id) out.push(c)
    }
    return out
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s, s.active, s.round, s.log.length])

  const enemies = s.combatants.filter((c) => c.side === 'ennemi' && alive(c))
  const myOptions = useMemo(() => (myTurn && !player.unconscious ? npcOptions(s, player).filter((o) => o.kind === 'attaque') : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [myTurn, s, s.log.length, player.x, player.y, s.budget.movement, s.budget.action])
  const target = (targetId && enemies.find((c) => c.id === targetId)) || [...enemies].sort((a, b) => dist(player, a) - dist(player, b))[0]
  const threatened = s.combatants.filter((e) => e.side === 'ennemi' && standing(e) && dist(e, player) <= 1)
  /** Quitter le contact sans s'être désengagé provoque une attaque d'opportunité : on l'évite. */
  const provokes = (dest?: { x: number; y: number } | null) => !!dest && !s.budget.disengaged && threatened.some((e) => dist(e, dest) > 1)
  const score = (o: NpcOption) => (o.chance ?? 0) - (provokes(o.dest) ? 0.5 : 0) - (o.dest ? 0.02 : 0)
  const bestOn = (t?: Combatant) => (t ? myOptions.filter((o) => o.targetId === t.id && (player.attacks.length < 2 || o.attackIndex === atkIdx)).sort((a, b) => score(b) - score(a))[0] : undefined)
  const plan = bestOn(target)
  const planAtk = plan ? player.attacks[plan.attackIndex ?? 0] : player.attacks[atkIdx]
  const intentOf = useCallback(
    (e: Combatant) => intention(s, e),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [s, s.log.length, s.round],
  )

  const strike = async () => {
    if (!myTurn || !target || !plan) return
    if (plan.dest) {
      const r = moveTo(s, player, plan.dest)
      if (!r.ok) return notify(r.error ?? 'Déplacement impossible')
    }
    if (s.status === 'en_cours' && standing(player)) await act(actAttack(s, player, target.id, plan.attackIndex ?? 0, ch))
    else {
      rerender()
      await save()
    }
  }

  const lastHit = [...s.log].reverse().find((l) => l.kind === 'attaque' || l.kind === 'degats' || l.kind === 'mort' || l.kind === 'moral')
  const recap = myTurn && waitFrom.current ? s.log.slice(waitFrom.current.log).filter((l) => l.kind !== 'info' || l.notable) : []
  const hpLost = waitFrom.current ? waitFrom.current.hp - player.hp : 0
  const canStillAct = budget.action || budget.movement > 0
  const spare = !budget.action && budget.movement <= 0

  return (
    <div className="combat">
      <div className="cbt-head">
        <div className="cbt-title">COMBAT · ROUND {s.round}</div>
        <button className="cbt-place" onClick={() => setLogOpen(!logOpen)} aria-label="Journal du combat">
          {logOpen ? 'Fermer le journal' : 'Journal ▾'}
        </button>
      </div>

      <div className="turn-strip" aria-label="Ordre du tour">
        <div className="turn-now">
          <div className="turn-tag">{s.status !== 'en_cours' ? 'FIN' : active.isPlayer ? 'TON TOUR' : 'JOUE'}</div>
          <div className={`turn-tok big ${active.side === 'ennemi' ? 'enemy' : ''}`} title={active.name}>
            {active.initials}
          </div>
        </div>
        {upcoming.map((c, i) => (
          <div key={c.id} className="turn-next" style={{ opacity: i ? 0.7 : 0.85 }}>
            <div className="turn-lbl">{i ? 'puis' : 'ensuite'}</div>
            <div className={`turn-tok ${c.side === 'ennemi' ? 'enemy' : ''}`} title={c.name}>
              {c.initials}
            </div>
          </div>
        ))}
        <div className="turn-last">
          {!myTurn && s.status === 'en_cours' ? (
            <span className="thinking">
              Tour de {active.name}
              <span className="dots" />
            </span>
          ) : (
            lastHit && <span>{lastHit.text}</span>
          )}
        </div>
      </div>

      <div
        className="board-wrap"
        onWheel={(e) => setView((v) => ({ ...v, k: Math.max(0.5, Math.min(3, v.k * (e.deltaY < 0 ? 1.1 : 0.9))) }))}
        onPointerDown={(e) => {
          pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
          gesture.current = { moved: false }
          if (pointers.current.size === 2) {
            const [a, b] = [...pointers.current.values()]
            gesture.current = { moved: true, dist0: Math.hypot(a.x - b.x, a.y - b.y), k0: view.k }
          }
        }}
        onPointerMove={(e) => {
          const prev = pointers.current.get(e.pointerId)
          if (!prev) return
          pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
          if (pointers.current.size === 2 && gesture.current?.dist0) {
            const [a, b] = [...pointers.current.values()]
            const d = Math.hypot(a.x - b.x, a.y - b.y)
            setView((v) => ({ ...v, k: Math.max(0.5, Math.min(3, (gesture.current!.k0 ?? 1) * (d / gesture.current!.dist0!))) }))
          } else if (pointers.current.size === 1) {
            const dx = e.clientX - prev.x
            const dy = e.clientY - prev.y
            if (Math.abs(dx) + Math.abs(dy) > 2 && gesture.current) gesture.current.moved = true
            if (gesture.current?.moved) setView((v) => ({ ...v, x: v.x + dx, y: v.y + dy }))
          }
        }}
        onPointerUp={(e) => {
          pointers.current.delete(e.pointerId)
        }}
        onPointerCancel={(e) => pointers.current.delete(e.pointerId)}
      >
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid meet" style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.k})`, transformOrigin: 'center' }} role="img" aria-label="Plateau de combat">
          <rect width={W} height={H} fill={skin.floor} />
          {Array.from({ length: s.height }, (_, y) =>
            Array.from({ length: s.width }, (_, x) => {
              const t = tileAt(s, x, y)
              const fill = t === '#' ? skin.wall : TILE_FILL[t]
              const reachable = reach.has(`${x},${y}`)
              const inAoe = aoe.some((p) => p.x === x && p.y === y)
              const planned = !mode && myTurn && plan?.dest && plan.dest.x === x && plan.dest.y === y
              return (
                <g
                  key={`${x},${y}`}
                  onClick={() => {
                    if (!gesture.current?.moved) void onCell(x, y)
                  }}
                  onPointerEnter={() => setHover({ x, y })}
                >
                  <rect x={x * CELL} y={y * CELL} width={CELL} height={CELL} fill={fill ?? 'transparent'} stroke={skin.grid} strokeWidth={1} />
                  {t === 'o' && <rect x={x * CELL + 8} y={y * CELL + 8} width={CELL - 16} height={CELL - 16} fill="#8a6a40" rx={3} />}
                  {(t === 'o' || t === 'c') && (
                    <text x={x * CELL + CELL - 8} y={y * CELL + 12} fontSize={10} fill="#e2c48a">
                      ◗
                    </text>
                  )}
                  {t === 'h' && (
                    <text x={x * CELL + 4} y={y * CELL + 12} fontSize={10} fill="#c9d49a">
                      ▲
                    </text>
                  )}
                  {t === '=' && <path d={`M${x * CELL + 8} ${y * CELL + 30} h8 v-8 h8 v-8 h8`} stroke="#bbb" fill="none" />}
                  {reachable && <rect x={x * CELL + 2} y={y * CELL + 2} width={CELL - 4} height={CELL - 4} fill="rgba(134,182,111,0.28)" rx={4} pointerEvents="none" />}
                  {planned && <rect x={x * CELL + 2} y={y * CELL + 2} width={CELL - 4} height={CELL - 4} fill="rgba(134,182,111,0.45)" stroke="#86b66f" strokeDasharray="4 3" rx={4} pointerEvents="none" />}
                  {inAoe && <rect x={x * CELL} y={y * CELL} width={CELL} height={CELL} fill="rgba(212,98,79,0.35)" pointerEvents="none" />}
                </g>
              )
            }),
          )}
          {s.combatants.map((c) => (
            <Token
              key={c.id}
              c={c}
              active={c.id === active.id}
              selected={!!(myTurn && target && c.id === target.id)}
              attackable={!!(myTurn && mode === 'attack' && c.side === 'ennemi' && alive(c))}
              chance={myTurn && c.side === 'ennemi' && alive(c) && (mode === 'attack' || c.id === target?.id) && player.attacks[atkIdx] ? (mode === 'attack' ? hitChance(s, player, c, player.attacks[atkIdx]) : (bestOn(c)?.chance ?? null)) : null}
              onClick={() => void onCell(c.x, c.y)}
            />
          ))}
        </svg>
        {recap.length > 0 && (
          <div className="cbt-recap" onClick={() => {
              waitFrom.current = null
              rerender()
            }}>
            <b>Pendant ton attente{hpLost > 0 ? ` : −${hpLost} PV` : ''}</b>
            {recap.slice(-4).map((l, i) => (
              <div key={i} className={l.kind === 'narration' ? 'narr' : ''}>
                {l.text}
              </div>
            ))}
            <span className="muted">Toucher pour fermer</span>
          </div>
        )}
        {info && (
          <div className="card small" style={{ position: 'absolute', left: 8, right: 8, bottom: 8, padding: 8 }} onClick={() => setInfo(null)}>
            {info}
          </div>
        )}
        {logOpen && (
          <div ref={logRef} className="combat-log open" onClick={() => setLogOpen(false)} aria-label="Journal de combat (toucher pour fermer)">
            {s.log.map((l, i) => (
              <div key={i} className={l.kind === 'narration' ? 'narr' : l.notable ? 'notable' : ''}>
                {l.kind !== 'narration' && <span className="muted">R{l.round} · </span>}
                {l.text}
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="action-panel">
        {s.status !== 'en_cours' ? (
          <div className="col center" style={{ alignItems: 'center' }}>
            <h2>{statusLabel(s.status).toUpperCase()}</h2>
            <button className="btn primary" disabled={ending} onClick={() => void backToStory()}>
              {ending ? 'Le narrateur raconte…' : 'Retour au récit'}
            </button>
          </div>
        ) : (
          <>
            <div className="chips" aria-label="Ce qu'il te reste ce tour-ci">
              <div className={`chip ${budget.movement > 0 ? 'go' : ''}`}>
                <span>Déplacement</span>
                <b>
                  {budget.movement} / {player.speed} cases
                </b>
              </div>
              <div className={`chip ${budget.action ? 'ready' : ''}`}>
                <span>Action</span>
                <b>{budget.action ? 'disponible' : 'utilisée'}</b>
              </div>
              <div className={`chip ${budget.bonus ? 'ready' : ''}`}>
                <span>Bonus</span>
                <b>{budget.bonus ? 'disponible' : 'utilisée'}</b>
              </div>
              <div className="chip">
                <span>Réaction</span>
                <b>{s.reactionsUsed.includes('pj') ? 'utilisée' : 'prête'}</b>
              </div>
            </div>

            {player.unconscious ? (
              <div className="target-card">
                <b>Tu es inconscient.</b>
                <div>
                  Un jet contre la mort à chaque tour : 3 réussites et tu es stabilisé, 3 échecs et c'est la fin. ({player.deathSaves?.success ?? 0} réussite(s), {player.deathSaves?.failure ?? 0} échec(s))
                </div>
              </div>
            ) : sheet === 'items' ? (
              <div className="target-card">
                <div className="tc-head">
                  <b>Objets</b>
                  <button className="btn small" onClick={() => setSheet(null)}>
                    Fermer
                  </button>
                </div>
                {consumables.length === 0 && <div className="muted">Aucun objet utilisable en combat.</div>}
                <div className="sheet-grid">
                  {consumables.map((i) => (
                    <button key={i.id} className="btn" disabled={!myTurn} onClick={() => void act(actItem(s, player, ch, i.id)).then(() => setSheet(null))}>
                      {i.name} ×{i.quantity}
                    </button>
                  ))}
                </div>
              </div>
            ) : sheet === 'more' ? (
              <div className="target-card">
                <div className="tc-head">
                  <b>Autres actions</b>
                  <button className="btn small" onClick={() => setSheet(null)}>
                    Fermer
                  </button>
                </div>
                <div className="sheet-grid">
                  <button className="btn" disabled={!myTurn || !budget.action} onClick={() => void act(actDisengage(s, player)).then(() => setSheet(null))}>
                    Se désengager<small>quitter le contact sans être frappé</small>
                  </button>
                  <button className="btn" disabled={!myTurn || !budget.action} onClick={() => void act(actDash(s, player)).then(() => setSheet(null))}>
                    Foncer<small>déplacement doublé</small>
                  </button>
                  <button className="btn" disabled={!myTurn || !budget.action} onClick={() => void act(actDodge(s, player)).then(() => setSheet(null))}>
                    Esquiver<small>on te touche plus difficilement</small>
                  </button>
                  <button className="btn" disabled={!myTurn || !budget.action} onClick={() => void act(actHide(s, player, stealth)).then(() => setSheet(null))}>
                    Se cacher<small>Discrétion {stealth >= 0 ? '+' : ''}{stealth}</small>
                  </button>
                  {ally && (
                    <button className="btn" disabled={!myTurn || !budget.action} onClick={() => (setMode('help'), setSheet(null))}>
                      Aider {ally.name}<small>avantage à sa prochaine attaque</small>
                    </button>
                  )}
                  {player.conditions.includes('à terre') && (
                    <button className="btn" disabled={!myTurn} onClick={() => void act(actStand(s, player)).then(() => setSheet(null))}>
                      Se relever<small>coûte la moitié du déplacement</small>
                    </button>
                  )}
                  {budget.bonus && /épé|rôd|guerr/i.test(ch.className) && !player.usedSecondWind && (
                    <button className="btn" disabled={!myTurn} onClick={() => void act(actSecondWind(s, player, ch)).then(() => setSheet(null))}>
                      Second souffle<small>action bonus : récupère des PV</small>
                    </button>
                  )}
                  {onEdge(s, player) && (
                    <button className="btn danger" disabled={!myTurn} onClick={() => void act(actFlee(s, player))}>
                      Fuir<small>quitter le combat</small>
                    </button>
                  )}
                </div>
                {!budget.action && budget.bonus && player.attacks.filter((a) => a.range <= 1).length > 1 && threatened.length > 0 && (
                  <select className="btn small" value="" onChange={(e) => e.target.value && void act(actOffhand(s, player, e.target.value))} aria-label="Attaque de la main secondaire">
                    <option value="">Main secondaire (action bonus)…</option>
                    {threatened.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                )}
                {ally && (
                  <select
                    className="btn small"
                    value=""
                    aria-label="Ordre au compagnon"
                    onChange={(e) => {
                      const v = e.target.value as 'defendre' | 'reculer' | 'attaquer'
                      if (v === 'attaquer') {
                        setMode('order')
                        setSheet(null)
                      } else if (v) void act(giveOrder(s, ally.id, v))
                    }}
                  >
                    <option value="">Ordre à {ally.name}…</option>
                    <option value="attaquer">Attaquer une cible</option>
                    <option value="defendre">Me protéger</option>
                    <option value="reculer">Reculer</option>
                  </select>
                )}
                <form
                  className="row"
                  onSubmit={(e) => {
                    e.preventDefault()
                    void freeAction()
                  }}
                >
                  <input type="text" value={free} onChange={(e) => setFree(e.target.value)} placeholder="Action libre (ex. je renverse la table)" disabled={!myTurn || !budget.action} style={{ flex: 1 }} />
                  <button className="btn" disabled={!myTurn || !free.trim() || !budget.action}>
                    ➤
                  </button>
                </form>
              </div>
            ) : mode ? (
              <div className="target-card">
                <div className="tc-head">
                  <b>{mode === 'move' ? 'Déplacement' : mode === 'attack' ? 'Attaque' : mode === 'spell' ? 'Sort' : mode === 'help' ? 'Aider' : 'Ordre'}</b>
                  <button className="btn small" onClick={() => setMode(null)}>
                    Annuler
                  </button>
                </div>
                {mode === 'move' && (
                  <div>
                    Touche une case verte ({budget.movement} case{budget.movement > 1 ? 's' : ''} possible{budget.movement > 1 ? 's' : ''}).
                    {threatened.length > 0 && !budget.disengaged && (
                      <span className="warn-txt"> Quitter le contact de {threatened.map((e) => e.name).join(' et ')} provoque une attaque d'opportunité (sauf avec « Se désengager »).</span>
                    )}
                  </div>
                )}
                {mode === 'attack' && (
                  <>
                    <div>Touche un ennemi : tes chances de toucher sont affichées au-dessus de chacun.</div>
                    {player.attacks.length > 1 && weaponPick()}
                  </>
                )}
                {mode === 'spell' && (
                  <>
                    <select value={spellId ?? ''} onChange={(e) => setSpellId(e.target.value || null)} aria-label="Sort">
                      <option value="">Choisir un sort…</option>
                      {ch.spells.map((sp) => (
                        <option key={sp.id} value={sp.id} disabled={ch.mp < sp.cost}>
                          {sp.name} ({sp.cost} PM{sp.area ? `, ${sp.area.shape}` : ''})
                        </option>
                      ))}
                    </select>
                    <div className="muted">{spell ? (hover ? `Touche la case visée · ${spellTargets(s, player, spell, hover).length} cible(s) dans la zone` : 'Touche la case visée.') : 'Choisis un sort, puis touche la case visée.'}</div>
                  </>
                )}
                {mode === 'help' && <div>Touche l'allié à aider.</div>}
                {mode === 'order' && <div>Touche l'ennemi que ton compagnon doit attaquer.</div>}
              </div>
            ) : !myTurn ? (
              <div className="target-card">
                <b>Tour de {active.name}</b>
                <div className="muted">{active.side === 'ennemi' ? intentOf(active) : 'Ton compagnon agit.'}</div>
              </div>
            ) : target ? (
              <div className="target-card">
                <div className="tc-head">
                  <b className="tc-name">{target.name}</b>
                  <span className="muted">
                    CA {target.ac} · {dist(player, target) <= 1 ? 'au contact' : `à ${dist(player, target)} cases`}
                    {enemies.length > 1 && (
                      <button className="link-btn" onClick={() => setTargetId(enemies[(enemies.indexOf(target) + 1) % enemies.length].id)} aria-label="Cible suivante">
                        {' '}
                        · suivant ›
                      </button>
                    )}
                  </span>
                </div>
                <div className="hpbar" aria-label={`PV ${target.hp} sur ${target.maxHp}`}>
                  <div style={{ width: `${Math.max(0, (100 * target.hp) / target.maxHp)}%` }} />
                </div>
                <div className="tc-text">
                  {plan && planAtk ? (
                    <>
                      {plan.dest ? `Tu te déplaces de ${dist(player, plan.dest)} case${dist(player, plan.dest) > 1 ? 's' : ''} puis tu ${planAtk.range > 1 ? 'tires' : 'frappes'} : ` : `Tu ${planAtk.range > 1 ? 'tires' : 'frappes'} : `}
                      <b className="acc">{Math.round((plan.chance ?? 0) * 100)} % de toucher</b>, {dmgRange(planAtk.damage).join(' à ')} dégâts. {killHint(target, planAtk.damage)}
                      {provokes(plan.dest) && <span className="warn-txt"> Quitter le contact provoque une attaque d'opportunité.</span>}
                    </>
                  ) : !budget.action ? (
                    'Ton action est utilisée pour ce tour.'
                  ) : (
                    `Hors de portée ce tour-ci : rapproche-toi (Bouger) ou utilise « Foncer ».`
                  )}
                </div>
                <div className="tc-intent">Son intention : {intentOf(target)}</div>
                {player.attacks.length > 1 && weaponPick()}
                {plan && planAtk && (
                  <button className="btn primary big-cta" onClick={() => void strike()}>
                    {plan.dest ? `Se placer et ${planAtk.range > 1 ? 'tirer' : 'frapper'} (${planAtk.name})` : `${planAtk.range > 1 ? 'Tirer' : 'Frapper'} avec ${planAtk.name}`}
                  </button>
                )}
              </div>
            ) : null}

            {!player.unconscious && (
              <div className={`big-actions ${ch.spells.length ? 'five' : ''}`}>
                <button className={`btn ${mode === 'move' ? 'on' : ''}`} disabled={!myTurn || budget.movement <= 0} onClick={() => (setSheet(null), setMode(mode === 'move' ? null : 'move'))} title="M">
                  <Icon d="M5 12h14M13 6l6 6-6 6" />
                  Bouger
                </button>
                <button className={`btn ${mode === 'attack' ? 'on' : ''}`} disabled={!myTurn || !budget.action} onClick={() => (setSheet(null), setMode(mode === 'attack' ? null : 'attack'))} title="A">
                  <Icon d="M14.5 17.5L3 6V3h3l11.5 11.5M13 19l6-6M16 16l4 4M19 21l2-2" />
                  Attaquer
                </button>
                {ch.spells.length > 0 && (
                  <button className={`btn ${mode === 'spell' ? 'on' : ''}`} disabled={!myTurn || !budget.action} onClick={() => (setSheet(null), setMode(mode === 'spell' ? null : 'spell'))} title="S">
                    <Icon d="M12 3l2.5 5.5L20 11l-5.5 2.5L12 19l-2.5-5.5L4 11l5.5-2.5z" />
                    Sort
                  </button>
                )}
                <button className={`btn ${sheet === 'items' ? 'on' : ''}`} disabled={!myTurn} onClick={() => (setMode(null), setSheet(sheet === 'items' ? null : 'items'))}>
                  <Icon d="M9 3h6M10 3v5l-5 9a2 2 0 0 0 2 3h10a2 2 0 0 0 2-3l-5-9V3" />
                  Objet
                </button>
                <button className={`btn ${sheet === 'more' ? 'on' : ''}`} disabled={!myTurn} onClick={() => (setMode(null), setSheet(sheet === 'more' ? null : 'more'))}>
                  <Icon d="M5 12h.01M12 12h.01M19 12h.01" />
                  Autre
                </button>
              </div>
            )}

            <div className="cbt-foot">
              <div className="cbt-me">
                {player.name.split(' ')[0]} · <span style={{ color: player.hp <= player.maxHp / 3 ? 'var(--bad)' : 'var(--ok)' }}>PV {player.hp}/{player.maxHp}</span>
                {ch.maxMp > 0 ? ` · PM ${ch.mp}/${ch.maxMp}` : ''}
                {myTurn && canStillAct && !spare && <span className="muted"> · il te reste {[budget.movement > 0 && `${budget.movement} case${budget.movement > 1 ? 's' : ''}`, budget.action && 'ton action'].filter(Boolean).join(' et ')}</span>}
              </div>
              <button className={`btn ${spare ? 'primary' : 'outline'}`} disabled={!myTurn} onClick={() => void finishTurn()} title="Espace">
                Fin du tour
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  )

  function weaponPick() {
    return (
      <select value={atkIdx} onChange={(e) => setAtkIdx(Number(e.target.value))} aria-label="Arme">
        {player.attacks.map((a, i) => (
          <option key={i} value={i}>
            {a.name} (+{a.bonus}, {a.damage}
            {a.range > 1 ? `, portée ${a.range}` : ''})
          </option>
        ))}
      </select>
    )
  }
}

function Icon({ d }: { d: string }) {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  )
}

/** Dégâts minimum et maximum d'une expression (« 1d8+3 » → 4 à 11). */
export function dmgRange(expr: string): [number, number] {
  let lo = 0
  let hi = 0
  for (const raw of expr.replace(/\s+/g, '').replace(/-/g, '+-').split('+').filter(Boolean)) {
    const neg = raw.startsWith('-')
    const p = neg ? raw.slice(1) : raw
    const m = /^(\d*)d(\d+)$/i.exec(p)
    const k = neg ? -1 : 1
    if (m) {
      const n = m[1] ? parseInt(m[1], 10) : 1
      lo += k * n
      hi += k * n * parseInt(m[2], 10)
    } else if (/^\d+$/.test(p)) {
      lo += k * parseInt(p, 10)
      hi += k * parseInt(p, 10)
    }
  }
  return [Math.max(1, lo), Math.max(1, hi)]
}

function killHint(t: Combatant, dmg: string): string {
  const [lo, hi] = dmgRange(dmg)
  if (lo >= t.hp) return `Il lui reste ${t.hp} PV : s'il est touché, il tombe.`
  if (hi >= t.hp) return `Il lui reste ${t.hp} PV : un bon coup peut l'abattre.`
  return `Il lui reste ${t.hp} PV.`
}

/** Ce qu'un ennemi s'apprête à faire à son prochain tour (même script que son vrai tour). */
export function intention(s: CombatState, e: Combatant): string {
  if (e.unconscious || !alive(e)) return 'hors de combat'
  if (e.conditions.includes('en fuite')) return 'cherche à fuir'
  const c2 = structuredClone(s)
  const me = c2.combatants.find((c) => c.id === e.id)!
  c2.budget = { movement: me.conditions.includes('à terre') ? Math.floor(me.speed / 2) : me.speed, action: true, bonus: true, disengaged: false }
  const opts = npcOptions(c2, me)
  const o = opts[scriptedChoice(c2, me, opts)]
  if (!o) return 'attend'
  const who = (id?: string) => (id === 'pj' ? 'toi' : (get(s, id ?? '')?.name ?? 'quelqu’un'))
  switch (o.kind) {
    case 'attaque':
      return `${o.dest ? 'avancer puis ' : ''}${o.targetId === 'pj' ? 'te frapper' : `frapper ${who(o.targetId)}`} (${e.attacks[o.attackIndex ?? 0]?.name ?? 'attaque'}, ${dmgRange(e.attacks[o.attackIndex ?? 0]?.damage ?? '1').join(' à ')} dégâts)`
    case 'approcher':
    case 'foncer':
      return o.targetId === 'pj' ? 'se rapprocher de toi' : `se rapprocher de ${who(o.targetId)}`
    case 'fuir':
      return 'cherche à fuir'
    case 'esquiver':
      return 'se mettre en garde'
    default:
      return 'attend'
  }
}

function Token({ c, active, selected, attackable, chance, onClick }: { c: Combatant; active: boolean; selected: boolean; attackable: boolean; chance: number | null; onClick: () => void }) {
  if (c.fled) return null
  const cx = c.x * CELL + CELL / 2
  const cy = c.y * CELL + CELL / 2
  const ring = c.side === 'ennemi' ? '#d4624f' : '#86b66f'
  const icons = [c.conditions.includes('à terre') && '⤓', c.conditions.includes('empoisonné') && '☠', c.conditions.includes('enflammé') && '🔥', c.conditions.includes('caché') && '◌', c.conditions.includes('esquive') && '⛨', c.conditions.includes('en fuite') && '↯', c.surrendered && '🏳'].filter(Boolean)
  return (
    <g onClick={onClick} style={{ cursor: 'pointer' }} opacity={c.dead ? 0.5 : 1}>
      {active && <circle cx={cx} cy={cy} r={CELL / 2 - 1} fill="none" stroke="#e2a54a" strokeWidth={3} />}
      {selected && !active && <circle cx={cx} cy={cy} r={CELL / 2 + 1} fill="none" stroke="#e2a54a" strokeWidth={2} strokeDasharray="5 4" />}
      <circle cx={cx} cy={cy} r={CELL / 2 - 5} fill={c.isPlayer ? '#3d2f1e' : '#221b14'} stroke={ring} strokeWidth={c.isPlayer ? 3.5 : 2.5} />
      <text x={cx} y={cy + 4} textAnchor="middle" fontSize={12} fill="#f3e6cc" fontFamily="Cinzel, serif">
        {c.initials}
      </text>
      {!c.dead && (
        <>
          <rect x={c.x * CELL + 5} y={c.y * CELL + CELL - 6} width={CELL - 10} height={4} fill="#000" rx={2} />
          <rect x={c.x * CELL + 5} y={c.y * CELL + CELL - 6} width={((CELL - 10) * Math.max(0, c.hp)) / c.maxHp} height={4} fill={c.side === 'ennemi' ? '#d4624f' : '#86b66f'} rx={2} />
        </>
      )}
      {c.dead && (
        <path d={`M${cx - 10} ${cy - 10} L${cx + 10} ${cy + 10} M${cx + 10} ${cy - 10} L${cx - 10} ${cy + 10}`} stroke="#d4624f" strokeWidth={3} />
      )}
      {icons.length > 0 && (
        <text x={c.x * CELL + CELL - 4} y={c.y * CELL + 10} textAnchor="end" fontSize={10}>
          {icons.join('')}
        </text>
      )}
      {(attackable || selected) && chance !== null && (
        <g pointerEvents="none">
          <rect x={cx - 17} y={c.y === 0 ? c.y * CELL + CELL : c.y * CELL - 15} width={34} height={14} rx={4} fill="#e2a54a" />
          <text x={cx} y={c.y === 0 ? c.y * CELL + CELL + 11 : c.y * CELL - 4} textAnchor="middle" fontSize={11} fill="#120e0a" fontWeight="bold">
            {Math.round(chance * 100)} %
          </text>
        </g>
      )}
    </g>
  )
}

