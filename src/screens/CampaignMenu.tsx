/** Menu de campagne : outils, mémoire, PNJ, bestiaire, journal, carte, alertes, debug. */
import { useMemo, useState } from 'react'
import { useStore } from '../store'
import { resetCampaign, undoLastTurn } from '../engine/campaign'
import type { JournalNote, Memory } from '../engine/types'
import { ATTITUDES } from '../engine/types'
import { maybeSummarize, previously } from '../game/turn'
import { uid } from '../engine/dice'
import { keywords } from '../engine/context'
import { normalize } from '../engine/rules'
import { field } from '../engine/world'

type View = 'menu' | 'groupe' | 'souvenirs' | 'pnj' | 'bestiaire' | 'journal' | 'carte' | 'alertes' | 'debug'

export function CampaignMenu({ onClose, onShowPreviously }: { onClose: () => void; onShowPreviously: (t: string) => void }) {
  const [view, setView] = useState<View>('menu')
  const { camp, persist, go, deps, settings, notify } = useStore()
  useStore((s) => s.rev)
  const [busy, setBusy] = useState(false)
  if (!camp) return null
  const back = (
    <button className="btn ghost small" onClick={() => setView('menu')}>
      ← Menu
    </button>
  )
  const items: [View, string][] = [
    ['groupe', 'Groupe'],
    ['souvenirs', 'Souvenirs'],
    ['pnj', 'PNJ'],
    ['bestiaire', 'Bestiaire'],
    ['journal', 'Journal'],
    ['carte', 'Carte et chronologie'],
    ['alertes', 'Alertes et signalements'],
  ]
  if (settings.developer) items.push(['debug', 'Debug'])

  return (
    <div className="overlay" onClick={onClose}>
      <aside className="drawer" onClick={(e) => e.stopPropagation()}>
        <div className="row">
          <h2 style={{ flex: 1, margin: 0 }}>{view === 'menu' ? 'Menu' : items.find((i) => i[0] === view)?.[1]}</h2>
          <button className="btn icon ghost" onClick={onClose} aria-label="Fermer">
            ✕
          </button>
        </div>
        {view === 'menu' && (
          <div className="col" style={{ marginTop: 12 }}>
            <div className="card small">
              <div>
                <b>Tour {camp.turnCount}</b> · coût estimé {camp.cost.usd.toFixed(3)} $
              </div>
              <div className="muted">
                Jetons : {camp.cost.input.toLocaleString('fr')} en entrée, {camp.cost.output.toLocaleString('fr')} en sortie, {camp.cost.cacheRead.toLocaleString('fr')} lus en cache
              </div>
            </div>
            <input
              type="text"
              defaultValue={camp.title}
              aria-label="Nom de la campagne"
              onBlur={(e) => {
                camp.title = e.target.value.trim() || camp.title
                void persist()
              }}
            />
            {items.map(([v, l]) => (
              <button key={v} className="btn" onClick={() => setView(v)}>
                {l}
              </button>
            ))}
            <button
              className="btn"
              disabled={busy}
              onClick={async () => {
                if (camp.previously) {
                  onShowPreviously(camp.previously.text)
                  onClose()
                  return
                }
                setBusy(true)
                try {
                  onShowPreviously(await previously(deps()))
                  await persist()
                  onClose()
                } catch (e) {
                  notify(e instanceof Error ? e.message : String(e))
                } finally {
                  setBusy(false)
                }
              }}
            >
              Revoir le résumé
            </button>
            <button
              className="btn"
              disabled={busy}
              onClick={async () => {
                setBusy(true)
                try {
                  await maybeSummarize(deps(), true)
                  await persist()
                  notify('Résumé de campagne et fiches PNJ mis à jour.')
                } catch (e) {
                  notify(e instanceof Error ? e.message : String(e))
                } finally {
                  setBusy(false)
                }
              }}
            >
              Mettre à jour la mémoire maintenant
            </button>
            <button
              className="btn"
              onClick={() => {
                if (undoLastTurn(camp) !== null) void persist()
                onClose()
              }}
            >
              Supprimer le dernier tour
            </button>
            <button
              className="btn"
              onClick={() => {
                onClose()
                setTimeout(() => window.print(), 300)
              }}
            >
              Exporter en PDF (impression)
            </button>
            <button className="btn" onClick={() => go('reglages')}>
              Réglages
            </button>
          </div>
        )}
        {view !== 'menu' && <div style={{ marginTop: 8 }}>{back}</div>}
        {view === 'groupe' && <Party />}
        {view === 'souvenirs' && <Memories />}
        {view === 'pnj' && <Npcs kind="pnj" />}
        {view === 'bestiaire' && <Npcs kind="monstre" />}
        {view === 'journal' && <Journal />}
        {view === 'carte' && <MapView />}
        {view === 'alertes' && <Alerts />}
        {view === 'debug' && <Debug />}
      </aside>
    </div>
  )
}

function Party() {
  const { camp, persist, notify } = useStore()
  const party = Object.values(camp!.state.npcs).filter((n) => n.inParty)
  return (
    <div className="col" style={{ marginTop: 10 }}>
      <div className="list-item">
        <b>{camp!.state.character.name}</b>
        <span className="badge">CHEF</span>
      </div>
      {party.map((n) => (
        <div key={n.id} className="list-item">
          <span style={{ flex: 1 }}>{n.name}</span>
          <span className="small muted">
            {n.hp !== undefined ? `PV ${n.hp}/${n.maxHp}` : ''} {n.status}
          </span>
        </div>
      ))}
      {party.length === 0 && <p className="muted small">Aucun compagnon. Les PNJ rejoignent le groupe au fil de l’histoire, ou via l’onglet PNJ.</p>}
      <div className="card" style={{ borderColor: 'var(--bad)', marginTop: 20 }}>
        <h3 className="error">Zone dangereuse</h3>
        <p className="small muted">Réinitialiser la campagne remet l’état initial (personnage, lieu de départ) et efface l’historique.</p>
        <button
          className="btn danger"
          onClick={() => {
            if (confirm('Réinitialiser la campagne ? L’historique sera effacé.')) {
              resetCampaign(camp!)
              void persist()
              notify('Campagne réinitialisée.')
            }
          }}
        >
          Réinitialiser la campagne
        </button>
      </div>
    </div>
  )
}

function Memories() {
  const { camp, persist } = useStore()
  const [q, setQ] = useState('')
  const [editing, setEditing] = useState<string | null>(null)
  const [draft, setDraft] = useState('')
  const mems = camp!.state.memories
  const shown = useMemo(() => {
    const k = keywords(q)
    if (!k.length) return [...mems].reverse()
    return mems.filter((m) => k.some((w) => normalize(m.text).includes(w) || m.keywords.some((x) => normalize(x).includes(w)))).reverse()
  }, [q, mems, mems.length])
  const save = (m: Memory | null) => {
    if (m) {
      m.text = draft
      m.conflict = undefined
    } else camp!.state.memories.push({ id: uid('mem-'), turn: camp!.turnCount, text: draft, keywords: keywords(draft).slice(0, 6), entities: [], manual: true, scope: 'campagne' })
    setEditing(null)
    setDraft('')
    void persist()
  }
  return (
    <div className="col" style={{ marginTop: 10 }}>
      <p className="small muted">La mémoire longue du narrateur : un fait par souvenir. Les souvenirs pertinents sont retrouvés par mots-clés et par personnage à chaque tour.</p>
      <div className="row">
        <input type="search" placeholder="Rechercher…" value={q} onChange={(e) => setQ(e.target.value)} style={{ flex: 1 }} />
        <button
          className="btn"
          onClick={() => {
            setEditing('new')
            setDraft('')
          }}
        >
          + Ajouter
        </button>
      </div>
      {editing === 'new' && (
        <div className="col">
          <textarea value={draft} onChange={(e) => setDraft(e.target.value)} rows={3} />
          <button className="btn primary" onClick={() => save(null)} disabled={!draft.trim()}>
            Enregistrer
          </button>
        </div>
      )}
      {shown.map((m) => (
        <div key={m.id} className="list-item">
          <div style={{ flex: 1 }}>
            <div className="small muted">
              Tour {m.turn}
              {m.manual ? ' · ajouté à la main' : ''}
            </div>
            {editing === m.id ? (
              <div className="col">
                <textarea value={draft} onChange={(e) => setDraft(e.target.value)} rows={3} />
                <button className="btn primary small" onClick={() => save(m)}>
                  Enregistrer
                </button>
              </div>
            ) : (
              <div>{m.text}</div>
            )}
            {m.conflict && <div className="small" style={{ color: 'var(--warn)' }}>⚠ {m.conflict}</div>}
            <details className="small muted">
              <summary>{m.keywords.length} mots-clés</summary>
              {m.keywords.join(', ')} {m.entities.length > 0 && `· liés : ${m.entities.join(', ')}`}
            </details>
          </div>
          <div className="col">
            <button
              className="btn small"
              onClick={() => {
                setEditing(m.id)
                setDraft(m.text)
              }}
            >
              Modifier
            </button>
            <button
              className="btn small danger"
              onClick={() => {
                camp!.state.memories = camp!.state.memories.filter((x) => x !== m)
                void persist()
              }}
            >
              Supprimer
            </button>
          </div>
        </div>
      ))}
      {shown.length === 0 && <p className="muted">Aucun souvenir.</p>}
    </div>
  )
}

function Npcs({ kind }: { kind: 'pnj' | 'monstre' }) {
  const { camp, world, persist, notify } = useStore()
  const [name, setName] = useState('')
  const st = camp!.state
  const list = Object.values(st.npcs).filter((n) => (kind === 'monstre' ? n.kind === 'monstre' : n.kind !== 'monstre'))
  const partyCount = Object.values(st.npcs).filter((n) => n.inParty).length
  return (
    <div className="col" style={{ marginTop: 10 }}>
      <form
        className="row"
        onSubmit={(e) => {
          e.preventDefault()
          if (!name.trim()) return
          const id = `figurant:${normalize(name).replace(/\s+/g, '-')}`
          if (st.npcs[id]) return notify('Ce nom existe déjà.')
          st.npcs[id] = { id, name: name.trim(), kind: kind === 'monstre' ? 'monstre' : 'figurant', attitude: kind === 'monstre' ? 'HOSTILE' : 'NEUTRE', status: 'vivant', knows: [], metAtTurn: camp!.turnCount, location: st.location }
          setName('')
          void persist()
        }}
      >
        <input type="text" placeholder={kind === 'monstre' ? 'Nom de la créature…' : 'Nom du PNJ…'} value={name} onChange={(e) => setName(e.target.value)} style={{ flex: 1 }} />
        <button className="btn">Créer</button>
      </form>
      {kind === 'pnj' && <div className="small muted">Membres du groupe : {partyCount + 1}/6</div>}
      {list.map((n) => {
        const e = world!.entries[n.id]
        return (
          <details key={n.id} className="card" style={{ padding: 10 }}>
            <summary>
              <b>{n.name}</b> {n.inParty && <span className="badge">GROUPE</span>} {n.status === 'mort' && <span className="badge error">MORT</span>} {n.level && <span className="small muted">N{n.level}</span>}{' '}
              <span className="small muted">{kind === 'monstre' && (n.baseMonster || e) ? `(${e?.name ?? n.baseMonster})` : n.attitude}</span>
            </summary>
            <div className="small col" style={{ marginTop: 8 }}>
              {e && <div className="muted">{field(e, 'rôle et titre') ?? field(e, 'apparence et comportement') ?? ''}</div>}
              {n.hp !== undefined && (
                <div>
                  PV {n.hp}/{n.maxHp} · CA {n.ac ?? '?'} {n.attacks?.length ? `· ${n.attacks.map((a) => `${a.name} +${a.bonus} (${a.damage})`).join(', ')}` : ''}
                </div>
              )}
              {n.knows.length > 0 && <div>Sait : {n.knows.join(' ; ')}</div>}
              {n.mood && <div>Humeur : {n.mood}</div>}
              {n.opinion && <div>Pense de toi : {n.opinion}</div>}
              <textarea
                rows={2}
                defaultValue={n.notes ?? ''}
                placeholder="Notes"
                onBlur={(ev) => {
                  n.notes = ev.target.value
                  void persist()
                }}
              />
              {kind === 'pnj' && (
                <div className="row">
                  <button
                    className="btn small"
                    disabled={n.status === 'mort' || (!n.inParty && partyCount >= 5)}
                    onClick={() => {
                      n.inParty = !n.inParty
                      void persist()
                    }}
                  >
                    {n.inParty ? 'Retirer du groupe' : 'Ajouter au groupe'}
                  </button>
                  <select
                    value={n.attitude}
                    aria-label="Relation"
                    onChange={(ev) => {
                      n.attitude = ev.target.value as typeof n.attitude
                      void persist()
                    }}
                    style={{ width: 'auto' }}
                  >
                    {ATTITUDES.map((a) => (
                      <option key={a}>{a}</option>
                    ))}
                  </select>
                </div>
              )}
              <button
                className="btn small danger"
                onClick={() => {
                  if (confirm(`Supprimer la fiche de ${n.name} ?`)) {
                    delete st.npcs[n.id]
                    void persist()
                  }
                }}
              >
                Supprimer
              </button>
            </div>
          </details>
        )
      })}
      {list.length === 0 && <p className="muted">Rien pour l’instant.</p>}
    </div>
  )
}

const TAGS: JournalNote['tag'][] = ['PNJ', 'Lieu', 'Quête', 'Perso', 'Autre']

function Journal() {
  const { camp, persist } = useStore()
  const [filter, setFilter] = useState<JournalNote['tag'] | 'Tous'>('Tous')
  const [q, setQ] = useState('')
  const [text, setText] = useState('')
  const [tag, setTag] = useState<JournalNote['tag']>('Perso')
  const notes = camp!.journal.filter((n) => (filter === 'Tous' || n.tag === filter) && (!q || normalize(n.text).includes(normalize(q))))
  return (
    <div className="col" style={{ marginTop: 10 }}>
      <input type="search" placeholder="Rechercher…" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="row">
        {(['Tous', ...TAGS] as const).map((t) => (
          <button key={t} className={`btn small ${filter === t ? 'primary' : ''}`} onClick={() => setFilter(t)}>
            {t}
          </button>
        ))}
      </div>
      <div className="col">
        <textarea rows={2} value={text} onChange={(e) => setText(e.target.value)} placeholder="Nouvelle note…" />
        <div className="row">
          <select value={tag} onChange={(e) => setTag(e.target.value as JournalNote['tag'])} style={{ width: 'auto' }}>
            {TAGS.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
          <button
            className="btn"
            disabled={!text.trim()}
            onClick={() => {
              camp!.journal.unshift({ id: uid('note-'), text, tag, createdAt: Date.now() })
              setText('')
              void persist()
            }}
          >
            +
          </button>
        </div>
      </div>
      {notes.map((n) => (
        <div key={n.id} className="list-item">
          <span className="badge">{n.tag}</span>
          <div style={{ flex: 1, whiteSpace: 'pre-wrap' }}>{n.text}</div>
          <button
            className="btn small ghost"
            aria-label="Supprimer la note"
            onClick={() => {
              camp!.journal = camp!.journal.filter((x) => x !== n)
              void persist()
            }}
          >
            ✕
          </button>
        </div>
      ))}
    </div>
  )
}

/** Carte textuelle : lieux découverts et liens, plus une petite vue en graphe. */
function MapView() {
  const { camp, world } = useStore()
  const st = camp!.state
  const nodes = st.discovered.map((id) => ({ id, name: world!.entries[id]?.name ?? st.additions.find((a) => a.id === id)?.name ?? id }))
  const edges = Array.from(new Set(st.links.map(([a, b]) => [a, b].sort().join('|')))).map((k) => k.split('|') as [string, string])
  const R = 120
  const pos = new Map(nodes.map((n, i) => [n.id, { x: 160 + R * Math.cos((2 * Math.PI * i) / Math.max(1, nodes.length)), y: 150 + R * Math.sin((2 * Math.PI * i) / Math.max(1, nodes.length)) }]))
  return (
    <div className="col" style={{ marginTop: 10 }}>
      {nodes.length > 1 && (
        <svg viewBox="0 0 320 300" style={{ width: '100%', maxWidth: 420, alignSelf: 'center' }} role="img" aria-label="Carte des lieux découverts">
          {edges.map(([a, b]) => {
            const p = pos.get(a)
            const q = pos.get(b)
            return p && q ? <line key={a + b} x1={p.x} y1={p.y} x2={q.x} y2={q.y} stroke="var(--line)" strokeWidth={2} /> : null
          })}
          {nodes.map((n) => {
            const p = pos.get(n.id)!
            const here = n.id === st.location
            return (
              <g key={n.id}>
                <circle cx={p.x} cy={p.y} r={here ? 9 : 6} fill={here ? 'var(--accent)' : 'var(--panel2)'} stroke="var(--accent)" />
                <text x={p.x} y={p.y - 12} textAnchor="middle" fontSize={10} fill="var(--text)">
                  {n.name.length > 22 ? n.name.slice(0, 21) + '…' : n.name}
                </text>
              </g>
            )
          })}
        </svg>
      )}
      <h3>Lieux découverts</h3>
      {nodes.map((n) => (
        <div key={n.id} className="small">
          {n.id === st.location ? '➤ ' : '· '}
          {n.name}
        </div>
      ))}
      <h3 style={{ marginTop: 12 }}>Chronologie</h3>
      {st.timeline.length === 0 && <p className="small muted">Elle se remplit à chaque mise à jour de la mémoire (tous les 10 tours).</p>}
      {st.timeline.map((t, i) => (
        <div key={i} className="small">
          Jour {t.day} · {t.text}
        </div>
      ))}
      {st.additions.length > 0 && (
        <>
          <h3 style={{ marginTop: 12 }}>Ajouts de campagne (à valider dans l’éditeur de monde)</h3>
          {st.additions.map((a) => (
            <div key={a.id} className="small">
              {a.name} <span className="muted">({a.type})</span>
            </div>
          ))}
        </>
      )}
    </div>
  )
}

function Alerts() {
  const camp = useStore((s) => s.camp)!
  const turnsWithCheck = camp.turns.filter((t) => t.debug?.check !== undefined).length
  const alertTurns = new Set(camp.alerts.map((a) => a.turn)).size
  return (
    <div className="col" style={{ marginTop: 10 }}>
      <div className="card small">
        Taux de contradictions détectées : {turnsWithCheck ? Math.round((100 * alertTurns) / turnsWithCheck) : 0} % des tours contrôlés ({alertTurns}/{turnsWithCheck})
      </div>
      <h3>Alertes de la passe de contrôle</h3>
      {camp.alerts.length === 0 && <p className="muted small">Aucune.</p>}
      {[...camp.alerts].reverse().map((a, i) => (
        <div key={i} className="small list-item">
          <span className="badge">T{a.turn}</span> {a.text}
        </div>
      ))}
      <h3>Incohérences signalées</h3>
      {camp.reports.length === 0 && <p className="muted small">Aucune. Utilise « ⚑ Signaler » sous un tour.</p>}
      {[...camp.reports].reverse().map((r, i) => (
        <details key={i} className="small list-item">
          <summary>
            <span className="badge">T{r.turn}</span> {r.text}
          </summary>
          <pre style={{ whiteSpace: 'pre-wrap', fontSize: '0.8em' }}>{r.context}</pre>
        </details>
      ))}
    </div>
  )
}

function Debug() {
  const camp = useStore((s) => s.camp)!
  return (
    <div className="col" style={{ marginTop: 10 }}>
      <p className="small muted">Pour chaque tour : taille du contexte, sortie de l’arbitre, changements appliqués ou refusés, passe de contrôle et coût.</p>
      {[...camp.turns].reverse().map((t) => (
        <details key={t.n} className="card" style={{ padding: 10 }}>
          <summary>
            Tour {t.n} · {t.resultLabel} · {t.debug?.cost !== undefined ? `${t.debug.cost.toFixed(4)} $` : '—'} · contexte {t.debug?.contextChars ? `~${Math.round(t.debug.contextChars / 3.5)} jetons` : '—'}
          </summary>
          {t.debug?.tokens && (
            <div className="small muted">
              entrée {t.debug.tokens.input}, sortie {t.debug.tokens.output}, cache lu {t.debug.tokens.cacheRead}, cache écrit {t.debug.tokens.cacheWrite}
            </div>
          )}
          {t.debug?.applied && <div className="small">Appliqué : {t.debug.applied.join(' ; ') || '—'}</div>}
          {t.debug?.rejected && t.debug.rejected.length > 0 && <div className="small error">Refusé : {t.debug.rejected.join(' ; ')}</div>}
          {t.debug?.arbiter !== undefined && (
            <details className="small">
              <summary>Sortie de l’arbitre</summary>
              <pre style={{ whiteSpace: 'pre-wrap', fontSize: '0.75em' }}>{JSON.stringify(t.debug.arbiter, null, 2)}</pre>
            </details>
          )}
          {t.debug?.check !== undefined && (
            <details className="small">
              <summary>Passe de contrôle</summary>
              <pre style={{ whiteSpace: 'pre-wrap', fontSize: '0.75em' }}>{JSON.stringify(t.debug.check, null, 2)}</pre>
            </details>
          )}
          {t.resolution && (
            <details className="small">
              <summary>Résultat figé envoyé au narrateur</summary>
              <pre style={{ whiteSpace: 'pre-wrap', fontSize: '0.75em' }}>{t.resolution}</pre>
            </details>
          )}
        </details>
      ))}
    </div>
  )
}
