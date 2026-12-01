/** Écran de combat tactique : plateau en cases, initiative, actions, journal. */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { z } from 'zod'
import { useStore } from '../store'
import type { CombatState, Combatant, Tile } from '../engine/combat/types'
import { actAttack, actDash, actDisengage, actDodge, actFlee, actHelp, actHide, actItem, actOffhand, actSecondWind, actStand, activeCombatant, castSpell, endTurn, get, giveOrder, hitChance, log, moveTo, spellTargets, statusLabel } from '../engine/combat/engine'
import type { ActionResult } from '../engine/combat/engine'
import { alive, areaCells, dist, onEdge, reachable, setTile, standing, tileAt } from '../engine/combat/grid'
import { endCombatFlow, narrateMoments, runNpcTurn } from '../game/combatFlow'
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
  const runOthers = useCallback(async () => {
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
      setInfo(describe(occ))
      if (occ.side === 'ennemi' && s.budget.action) setMode('attack')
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

  return (
    <div className="combat">
      <div className="combat-banner">COMBAT · ROUND {s.round}</div>
      <div className="initiative" aria-label="Ordre d'initiative">
        {s.order.map((id, i) => {
          const c = get(s, id)!
          return (
            <div key={id} className={`init-chip ${c.side === 'ennemi' ? 'enemy' : ''} ${i === s.active ? 'on' : ''} ${!alive(c) ? 'dead' : ''}`} title={`${c.name} (initiative ${c.initiative})`}>
              <div className="tok">{c.initials}</div>
              <div>{c.name.split(' ')[0]}</div>
            </div>
          )
        })}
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
                  {t === '=' && (
                    <path d={`M${x * CELL + 8} ${y * CELL + 30} h8 v-8 h8 v-8 h8`} stroke="#bbb" fill="none" />
                  )}
                  {reachable && <rect x={x * CELL + 2} y={y * CELL + 2} width={CELL - 4} height={CELL - 4} fill="rgba(134,182,111,0.28)" rx={4} pointerEvents="none" />}
                  {inAoe && <rect x={x * CELL} y={y * CELL} width={CELL} height={CELL} fill="rgba(212,98,79,0.35)" pointerEvents="none" />}
                </g>
              )
            }),
          )}
          {s.combatants.map((c) => (
            <Token key={c.id} c={c} active={c.id === active.id} attackable={!!(myTurn && mode === 'attack' && c.side === 'ennemi' && alive(c))} chance={mode === 'attack' && c.side === 'ennemi' && player.attacks[atkIdx] ? hitChance(s, player, c, player.attacks[atkIdx]) : null} onClick={() => void onCell(c.x, c.y)} />
          ))}
        </svg>
        {info && (
          <div className="card small" style={{ position: 'absolute', left: 8, right: 8, bottom: 8, padding: 8 }} onClick={() => setInfo(null)}>
            {info}
          </div>
        )}
      </div>

      <div ref={logRef} className={`combat-log ${logOpen ? 'open' : ''}`} onClick={() => setLogOpen(!logOpen)} aria-label="Journal de combat (toucher pour agrandir)">
        {s.log.map((l, i) => (
          <div key={i} className={l.kind === 'narration' ? 'narr' : l.notable ? 'notable' : ''}>
            {l.kind !== 'narration' && <span className="muted">R{l.round} · </span>}
            {l.text}
          </div>
        ))}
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
            <div className="budget">
              <span>
                {player.name} : PV {player.hp}/{player.maxHp}
                {ch.maxMp > 0 ? ` · PM ${ch.mp}/${ch.maxMp}` : ''}
              </span>
              <span className={budget.action ? '' : 'used'}>Action</span>
              <span className={budget.bonus ? '' : 'used'}>Action bonus</span>
              <span className={s.reactionsUsed.includes('pj') ? 'used' : ''}>Réaction</span>
              <span>Déplacement {budget.movement}</span>
              {!myTurn && <span className="thinking">Tour de {active.name}<span className="dots" /></span>}
            </div>
            {player.unconscious ? (
              <div className="muted small">Inconscient : jets contre la mort à chaque tour.</div>
            ) : (
              <>
                <div className="action-grid">
                  <button className={`btn ${mode === 'move' ? 'on' : ''}`} disabled={!myTurn || budget.movement <= 0} onClick={() => setMode(mode === 'move' ? null : 'move')} title="M">
                    Se déplacer
                  </button>
                  <button className={`btn ${mode === 'attack' ? 'on' : ''}`} disabled={!myTurn || !budget.action} onClick={() => setMode(mode === 'attack' ? null : 'attack')} title="A">
                    Attaquer
                  </button>
                  <button className={`btn ${mode === 'spell' ? 'on' : ''}`} disabled={!myTurn || !budget.action || ch.spells.length === 0} onClick={() => setMode(mode === 'spell' ? null : 'spell')} title="S">
                    Sort
                  </button>
                  <select className="btn" disabled={!myTurn || consumables.length === 0} value="" onChange={(e) => e.target.value && void act(actItem(s, player, ch, e.target.value))} aria-label="Utiliser un objet">
                    <option value="">Objet</option>
                    {consumables.map((i) => (
                      <option key={i.id} value={i.id}>
                        {i.name} ×{i.quantity}
                      </option>
                    ))}
                  </select>
                  <button className="btn" disabled={!myTurn || !budget.action} onClick={() => void act(actDisengage(s, player))}>
                    Se désengager
                  </button>
                  <button className="btn" disabled={!myTurn || !budget.action} onClick={() => void act(actDash(s, player))}>
                    Foncer
                  </button>
                  <button className="btn" disabled={!myTurn || !budget.action} onClick={() => void act(actDodge(s, player))}>
                    Esquiver
                  </button>
                  <button className="btn" disabled={!myTurn || !budget.action} onClick={() => void act(actHide(s, player, stealth))}>
                    Se cacher
                  </button>
                  <button className={`btn ${mode === 'help' ? 'on' : ''}`} disabled={!myTurn || !budget.action || !ally} onClick={() => setMode(mode === 'help' ? null : 'help')}>
                    Aider
                  </button>
                  <button className="btn primary" disabled={!myTurn} onClick={() => void finishTurn()} title="Espace">
                    Fin du tour
                  </button>
                </div>
                {myTurn && (
                  <div className="row small" style={{ marginTop: 6 }}>
                    {mode === 'attack' && player.attacks.length > 1 && (
                      <select value={atkIdx} onChange={(e) => setAtkIdx(Number(e.target.value))} style={{ width: 'auto' }} aria-label="Arme">
                        {player.attacks.map((a, i) => (
                          <option key={i} value={i}>
                            {a.name} (+{a.bonus}, {a.damage}
                            {a.range > 1 ? `, portée ${a.range}` : ''})
                          </option>
                        ))}
                      </select>
                    )}
                    {mode === 'spell' && (
                      <select value={spellId ?? ''} onChange={(e) => setSpellId(e.target.value || null)} style={{ width: 'auto' }} aria-label="Sort">
                        <option value="">Choisir un sort…</option>
                        {ch.spells.map((sp) => (
                          <option key={sp.id} value={sp.id} disabled={ch.mp < sp.cost}>
                            {sp.name} ({sp.cost} PM{sp.area ? `, ${sp.area.shape}` : ''})
                          </option>
                        ))}
                      </select>
                    )}
                    {mode === 'spell' && spell && hover && <span className="muted">{spellTargets(s, player, spell, hover).length} cible(s) dans la zone</span>}
                    {mode === 'move' && <span className="muted">Touchez une case verte.</span>}
                    {mode === 'attack' && <span className="muted">Touchez un ennemi (chances affichées).</span>}
                    {player.conditions.includes('à terre') && (
                      <button className="btn small" onClick={() => void act(actStand(s, player))}>
                        Se relever
                      </button>
                    )}
                    {budget.bonus && player.attacks.filter((a) => a.range <= 1).length > 1 && mode === 'attack' && (
                      <span className="muted">Action bonus : main secondaire (touchez la cible après votre attaque).</span>
                    )}
                    {budget.bonus && /épé|rôd|guerr/i.test(ch.className) && !player.usedSecondWind && (
                      <button className="btn small" onClick={() => void act(actSecondWind(s, player, ch))}>
                        Second souffle
                      </button>
                    )}
                    {!budget.action && budget.bonus && player.attacks.filter((a) => a.range <= 1).length > 1 && (
                      <select className="btn small" value="" onChange={(e) => e.target.value && void act(actOffhand(s, player, e.target.value))} aria-label="Attaque de la main secondaire" style={{ width: 'auto' }}>
                        <option value="">Main secondaire…</option>
                        {s.combatants
                          .filter((c) => c.side === 'ennemi' && standing(c) && dist(c, player) <= 1)
                          .map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name}
                            </option>
                          ))}
                      </select>
                    )}
                    {onEdge(s, player) && (
                      <button className="btn small danger" onClick={() => void act(actFlee(s, player))}>
                        Fuir
                      </button>
                    )}
                    {ally && (
                      <select
                        className="btn small"
                        value=""
                        aria-label="Ordre au compagnon"
                        style={{ width: 'auto' }}
                        onChange={(e) => {
                          const v = e.target.value as 'defendre' | 'reculer' | 'attaquer'
                          if (v === 'attaquer') setMode('order')
                          else if (v) void act(giveOrder(s, ally.id, v))
                        }}
                      >
                        <option value="">Ordre à {ally.name}…</option>
                        <option value="attaquer">Attaquer une cible</option>
                        <option value="defendre">Me protéger</option>
                        <option value="reculer">Reculer</option>
                      </select>
                    )}
                  </div>
                )}
                <form
                  className="row"
                  style={{ marginTop: 6 }}
                  onSubmit={(e) => {
                    e.preventDefault()
                    void freeAction()
                  }}
                >
                  <input type="text" value={free} onChange={(e) => setFree(e.target.value)} placeholder="Action libre (ex. je renverse la table pour me couvrir)" disabled={!myTurn || !budget.action} style={{ flex: 1 }} />
                  <button className="btn" disabled={!myTurn || !free.trim() || !budget.action}>
                    ➤
                  </button>
                </form>
              </>
            )}
          </>
        )}
      </div>
    </div>
  )
}

function Token({ c, active, attackable, chance, onClick }: { c: Combatant; active: boolean; attackable: boolean; chance: number | null; onClick: () => void }) {
  if (c.fled) return null
  const cx = c.x * CELL + CELL / 2
  const cy = c.y * CELL + CELL / 2
  const ring = c.side === 'ennemi' ? '#d4624f' : '#86b66f'
  const icons = [c.conditions.includes('à terre') && '⤓', c.conditions.includes('empoisonné') && '☠', c.conditions.includes('enflammé') && '🔥', c.conditions.includes('caché') && '◌', c.conditions.includes('esquive') && '⛨', c.conditions.includes('en fuite') && '↯', c.surrendered && '🏳'].filter(Boolean)
  return (
    <g onClick={onClick} style={{ cursor: 'pointer' }} opacity={c.dead ? 0.5 : 1}>
      {active && <circle cx={cx} cy={cy} r={CELL / 2 - 1} fill="none" stroke="#e2a54a" strokeWidth={3} />}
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
      {attackable && chance !== null && (
        <text x={cx} y={c.y === 0 ? c.y * CELL + CELL + 10 : c.y * CELL - 2} textAnchor="middle" fontSize={11} fill="#e2a54a" fontWeight="bold">
          {Math.round(chance * 100)}%
        </text>
      )}
    </g>
  )
}

