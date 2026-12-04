/** Écran de partie : fil du récit, saisie, suggestions, jets, outils de tour. */
import { useEffect, useRef, useState } from 'react'
import { useStore } from '../store'
import type { PickedSuggestion, Prepared, PendingRoll } from '../game/turn'
import { maybeSummarize, openingScene, prepareDirector, prepareTurn, previously, renarrateLast, resolveTurn, rollFor } from '../game/turn'
import { restoreSnapshot, snapshot, undoLastTurn } from '../engine/campaign'
import type { Difficulty, RollResult, Suggestion, Turn } from '../engine/types'
import { chance, DC_TABLE, skillModifier } from '../engine/rules'
import { AiError } from '../ai/client'
import { Narration } from '../ui/Narration'
import { RollPanel } from '../ui/RollPanel'
import { CharacterPanel } from './CharacterPanel'
import { CampaignMenu } from './CampaignMenu'
import { CombatScreen } from './Combat'
import { sfxClick, vibrate, playMood } from '../ui/fx'
import { initials } from '../engine/content'

type Note = { kind: 'question' | 'refus' | 'info'; text: string; alternative?: string | null }
type Failure = { message: string; retry: (() => void) | null }

export function Game() {
  const { camp, world, settings, apiKey, deps, persist, touch, go, notify } = useStore()
  useStore((s) => s.rev)
  const [input, setInput] = useState('')
  const [phase, setPhase] = useState<string | null>(null)
  const [stream, setStream] = useState('')
  const [notes, setNotes] = useState<Note[]>([])
  const [failure, setFailure] = useState<Failure | null>(null)
  const [pending, setPending] = useState<{ prep: Extract<Prepared, { kind: 'pret' }>; before: string; roll: PendingRoll } | null>(null)
  const [panel, setPanel] = useState(false)
  const [menu, setMenu] = useState(false)
  const [prev, setPrev] = useState<string | null>(null)
  const logRef = useRef<HTMLDivElement>(null)
  const abortRef = useRef<AbortController | null>(null)
  const started = useRef(false)

  const scrollDown = () => {
    requestAnimationFrame(() => logRef.current?.scrollTo({ top: logRef.current.scrollHeight }))
  }
  useEffect(scrollDown, [camp?.turns.length, stream, notes.length])

  const busy = phase !== null

  const mkDeps = () => {
    abortRef.current = new AbortController()
    return deps({ onPhase: setPhase, onText: (t) => setStream(t), signal: abortRef.current.signal })
  }

  const fail = (e: unknown, retry: (() => void) | null) => {
    const msg = e instanceof AiError || e instanceof Error ? e.message : String(e)
    setFailure({ message: msg, retry: e instanceof AiError && !e.retryable ? null : retry })
    if (e instanceof AiError && e.kind === 'cle') notify('Vérifie ta clé API dans les Réglages.')
  }

  const done = async () => {
    setPhase(null)
    setStream('')
    await persist()
  }

  // Ouverture : directeur + scène d'ouverture ; retour après absence : « Précédemment… »
  useEffect(() => {
    if (!camp || started.current) return
    started.current = true
    if (settings.musicAuto) void playMood(camp.state.combat ? 'combat' : 'recit')
    if (camp.turns.length === 0) void startCampaign()
    else if (apiKey && Date.now() - camp.lastPlayedAt > 12 * 3600 * 1000 && camp.turns.length >= 2) {
      void (async () => {
        try {
          setPhase('Le narrateur rassemble ses souvenirs…')
          const t = await previously(mkDeps())
          setPrev(t)
        } catch {
          /* facultatif */
        } finally {
          await done()
        }
      })()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [camp?.id])

  if (!camp || !world) return null
  if (camp.state.combat) return <CombatScreen />

  async function startCampaign() {
    if (!apiKey) {
      setFailure({ message: 'Aucune clé API : saisis-la dans les Réglages pour commencer.', retry: null })
      return
    }
    setFailure(null)
    const c = useStore.getState().camp!
    const before = snapshot(c)
    try {
      if (!c.director) await prepareDirector(mkDeps(), !!c.quick)
      await persist()
      await openingScene(mkDeps())
      await done()
    } catch (e) {
      restoreSnapshot(c, before)
      setPhase(null)
      setStream('')
      fail(e, () => void startCampaign())
    }
  }

  async function send(action: string, kind: Turn['actionKind'], sug?: PickedSuggestion) {
    if (!action.trim() || busy) return
    if (!apiKey) {
      notify('Saisis ta clé API dans les Réglages.')
      go('reglages')
      return
    }
    sfxClick()
    setFailure(null)
    setNotes([])
    setInput('')
    const c = useStore.getState().camp!
    const before = snapshot(c)
    try {
      const prep = await prepareTurn(mkDeps(), action, kind, sug)
      if (prep.kind === 'clarifier') {
        setNotes([{ kind: 'question', text: prep.question }])
        setInput(action)
        await done()
        return
      }
      if (prep.kind === 'refuser') {
        setNotes([{ kind: 'refus', text: prep.refus, alternative: prep.alternative }])
        await done()
        return
      }
      setPhase(null)
      if (prep.roll) {
        setPending({ prep, before, roll: prep.roll })
        return
      }
      await finish(prep, undefined, before)
    } catch (e) {
      restoreSnapshot(c, before)
      setPhase(null)
      setInput(action)
      fail(e, () => void send(action, kind, sug))
    }
  }

  async function finish(prep: Extract<Prepared, { kind: 'pret' }>, roll: RollResult | undefined, before: string) {
    const c = useStore.getState().camp!
    let recorded = false
    try {
      setPhase('Le narrateur réfléchit…')
      await resolveTurn(mkDeps(), prep, roll, before)
      recorded = true
      await done()
      if (c.state.combat) {
        vibrate([80, 60, 160])
        if (settings.musicAuto) void playMood('combat')
      }
      // Tous les ~10 tours : résumé et fiches PNJ (modèle économique), en arrière-plan.
      void maybeSummarize(deps())
        .then((did) => (did ? persist() : undefined))
        .catch(() => undefined)
    } catch (e) {
      if (recorded) {
        // Le tour est joué et enregistré en mémoire : seul l'enregistrement a échoué. On ne le rejoue pas.
        setPhase(null)
        setStream('')
        fail(e, () => void persist())
        return
      }
      // Rien n'est à moitié appliqué : on revient à l'état d'avant le tour, le jet est conservé.
      restoreSnapshot(c, before)
      setPhase(null)
      setStream('')
      fail(e, () => void finish(prep, roll, before))
    }
  }

  async function regenerate(correction?: string) {
    setFailure(null)
    try {
      await renarrateLast(mkDeps(), correction)
      await done()
    } catch (e) {
      setPhase(null)
      setStream('')
      fail(e, () => void regenerate(correction))
    }
  }

  function undo(edit: boolean) {
    const action = undoLastTurn(camp!)
    if (action === null) return
    if (edit) setInput(action)
    setNotes([])
    void persist()
  }

  const npcNames = Object.values(camp.state.npcs).map((n) => n.name)
  const last = camp.turns[camp.turns.length - 1]
  const ch = camp.state.character

  return (
    <div className="game">
      <header className="topbar no-print">
        <button className="brand" onClick={() => useStore.getState().closeCampaign()} aria-label="Retour à la taverne">
          ← Taverne
        </button>
        <div className="spacer" />
        <span className="small muted" title="Coût estimé de la campagne">
          Tour {camp.turnCount} · {camp.cost.usd.toFixed(3)} $
        </span>
        <button className="avatar" onClick={() => setPanel(true)} aria-label="Fiche du personnage">
          {ch.portrait || initials(ch.name)}
        </button>
        <button className="btn icon ghost" onClick={() => setMenu(true)} aria-label="Menu">
          ☰
        </button>
      </header>

      <div className="log" ref={logRef}>
        <div className="log-inner">
          <div className="print-only">
            <h1>{camp.title}</h1>
          </div>
          {camp.turns.map((t, i) => (
            <TurnView key={t.n} t={t} playerName={ch.name} npcNames={npcNames} isLast={i === camp.turns.length - 1} />
          ))}

          {phase && (
            <div className="turn">
              {stream ? <Narration text={stream} playerName={ch.name} npcNames={npcNames} /> : null}
              <div className="thinking">
                <span className="candle" /> {phase}
                <span className="dots" />
                <button className="btn ghost small" onClick={() => abortRef.current?.abort()}>
                  Interrompre
                </button>
              </div>
            </div>
          )}

          {notes.map((n, i) => (
            <div key={i} className="gm-note">
              <div className="caps muted small">{n.kind === 'question' ? 'Le narrateur demande' : n.kind === 'refus' ? 'Impossible' : 'Note'}</div>
              <div>{n.text}</div>
              {n.alternative && (
                <button className="btn small" style={{ marginTop: 8 }} onClick={() => void send(n.alternative!, 'libre')}>
                  {n.alternative}
                </button>
              )}
            </div>
          ))}

          {failure && (
            <div className="gm-note" style={{ borderColor: 'var(--bad)' }}>
              <div className="error">{failure.message}</div>
              <div className="row" style={{ marginTop: 8 }}>
                {failure.retry && (
                  <button className="btn small" onClick={failure.retry}>
                    Réessayer
                  </button>
                )}
                <button className="btn small ghost" onClick={() => setFailure(null)}>
                  Fermer
                </button>
                {!apiKey && (
                  <button className="btn small" onClick={() => go('reglages')}>
                    Réglages
                  </button>
                )}
              </div>
            </div>
          )}

          {ch.conditions.includes('mort') && (
            <div className="gm-note" style={{ borderColor: 'var(--bad)' }}>
              <b>{ch.name} est mort.</b> Tu peux annuler le dernier tour, corriger l'histoire avec le Maître du jeu, ou réinitialiser la campagne depuis le menu.
            </div>
          )}

          {!busy && last && !failure && (
            <div className="no-print">
              <div className="turn-tools">
                <button className="btn ghost small" onClick={() => undo(false)} disabled={!last.before}>
                  ↶ Annuler le tour
                </button>
                <button className="btn ghost small" onClick={() => undo(true)} disabled={!last.before || last.actionKind === 'debut'}>
                  ✎ Éditer mon action
                </button>
                <button className="btn ghost small" onClick={() => void regenerate()} disabled={!last.resolution}>
                  ⟳ Régénérer
                </button>
                <button
                  className="btn ghost small"
                  onClick={() => {
                    const c = prompt('Qu’est-ce qui ne va pas dans ce tour ? (le tour sera réécrit sans changer le résultat)')
                    if (c) void regenerate(c)
                  }}
                  disabled={!last.resolution}
                >
                  ✓ Corriger
                </button>
                <button
                  className="btn ghost small"
                  onClick={() => {
                    const c = prompt('Décris l’incohérence repérée :')
                    if (c) {
                      camp.reports.push({ turn: last.n, text: c, context: (last.resolution ?? '') + '\n---\n' + last.narration, at: Date.now() })
                      last.reported = c
                      void persist()
                      notify('Incohérence enregistrée (menu › Alertes).')
                    }
                  }}
                >
                  ⚑ Signaler
                </button>
              </div>
              {settings.suggestions && last.suggestions.length > 0 && !ch.conditions.includes('mort') && (
                <div className="suggestions">
                  {last.suggestions.map((s, i) => (
                    <SuggestionButton key={i} s={s} mod={s.skill ? skillModifier(ch, s.skill).mod : 0} onPick={() => void send(s.text, 'suggestion', { skill: s.skill, difficulty: s.difficulty })} />
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      <div className="composer no-print">
        <form
          className="composer-inner"
          onSubmit={(e) => {
            e.preventDefault()
            void send(input, 'libre')
          }}
        >
          <textarea
            rows={1}
            value={input}
            placeholder={busy ? 'Le narrateur réfléchit…' : 'Que faites-vous…'}
            disabled={busy}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                void send(input, 'libre')
              }
            }}
            aria-label="Votre action"
          />
          <button className="btn primary" type="submit" disabled={busy || !input.trim()} aria-label="Envoyer">
            ➤
          </button>
        </form>
        <div className="footnote">Les personnages sont des IA, les réponses sont de la fiction.</div>
      </div>

      {pending && (
        <RollPanel
          pending={pending.roll}
          action={pending.prep.action}
          roll={() => rollFor(deps(), pending.roll)}
          onCancel={() => {
            restoreSnapshot(camp, pending.before)
            setPending(null)
            touch()
          }}
          onResolved={(r) => {
            const p = pending
            setPending(null)
            void finish(p.prep, r, p.before)
          }}
        />
      )}
      {panel && <CharacterPanel onClose={() => setPanel(false)} />}
      {menu && <CampaignMenu onClose={() => setMenu(false)} onShowPreviously={(t) => setPrev(t)} />}
      {prev && (
        <div className="modal-wrap" onClick={() => setPrev(null)}>
          <div className="modal card parchment" onClick={(e) => e.stopPropagation()}>
            <h2>Précédemment…</h2>
            {prev.split('\n').map((l, i) => (
              <p key={i} style={{ margin: '0 0 6px' }}>
                {l}
              </p>
            ))}
            <button className="btn" onClick={() => setPrev(null)}>
              Reprendre
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

const KIND_LABEL: Record<Suggestion['kind'], string> = { prudente: 'prudent', audacieuse: 'audacieux', inattendue: 'inattendu' }

const DIFF_LABEL: Record<Difficulty, string> = { trivial: 'trivial', facile: 'facile', moyen: 'moyen', difficile: 'difficile', tres_difficile: 'très difficile', quasi_impossible: 'quasi impossible' }

/** Difficulté annoncée = difficulté du jet : DD et chance affichés sont ceux que l'app appliquera. */
function SuggestionButton({ s, mod, onPick }: { s: Suggestion; mod: number; onPick: () => void }) {
  const risk = s.skill && s.difficulty ? `${DIFF_LABEL[s.difficulty]} · DD ${DC_TABLE[s.difficulty]} · ${Math.round(chance(mod, DC_TABLE[s.difficulty]) * 100)} %` : s.skill ? (s.risk ?? '') : 'sans jet'
  return (
    <button className="suggestion" onClick={onPick}>
      <span className={`skill-tag ${s.skill ? '' : 'none'}`}>{s.skill ?? 'Pas de lancer'}</span>
      <span className="col" style={{ gap: 0 }}>
        <span>{s.text}</span>
        <span className="risk">
          {KIND_LABEL[s.kind]}
          {risk ? ` · ${risk}` : ''}
        </span>
      </span>
    </button>
  )
}

function TurnView({ t, playerName, npcNames, isLast }: { t: Turn; playerName: string; npcNames: string[]; isLast: boolean }) {
  const cls = t.roll ? (t.roll.success ? 'ok' : 'ko') : 'neutral'
  const [showSugg, setShowSugg] = useState(false)
  return (
    <article className="turn">
      {t.actionKind !== 'debut' && (
        <div className="action-block">
          <div>
            <span className="who">{playerName}</span>
            <span className={`result ${cls}`}>{t.resultLabel}</span>
            {t.roll && (
              <span className="small muted" style={{ marginLeft: 8 }}>
                {t.roll.skill} {t.roll.total} / {t.roll.dc}
              </span>
            )}
          </div>
          <div>{t.action}</div>
        </div>
      )}
      <div className="zone">{t.zone}</div>
      <h2 className="place">{t.place}</h2>
      {t.events.length > 0 && (
        <div className="events">
          {t.events.map((e, i) => (
            <div key={i} className={`event ${e.kind}`}>
              {e.text}
            </div>
          ))}
        </div>
      )}
      <Narration text={t.narration} playerName={playerName} npcNames={npcNames} />
      {!isLast && t.suggestions.length > 0 && (
        <div className="no-print">
          <button className="btn ghost small" onClick={() => setShowSugg(!showSugg)}>
            {showSugg ? 'Masquer' : 'Revoir'} les suggestions de ce tour
          </button>
          {showSugg && (
            <ul className="small muted">
              {t.suggestions.map((s, i) => (
                <li key={i}>
                  [{s.skill ?? 'sans jet'}] {s.text} ({s.kind})
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {t.checkAlerts && t.checkAlerts.length > 0 && <div className="small muted no-print">⚠ Continuité corrigée : {t.checkAlerts.join(' ; ')}</div>}
      {t.reported && <div className="small muted no-print">⚑ Signalé : {t.reported}</div>}
    </article>
  )
}
