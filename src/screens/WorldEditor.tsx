/** Éditeur de monde : onglets par catégorie, édition libre, complétion IA à valider, contrôle de cohérence, versions. */
import { useEffect, useMemo, useState } from 'react'
import { useStore } from '../store'
import type { WorldBible, WorldEntry } from '../engine/types'
import { getWorld, listCampaigns, saveCampaign, saveWorld, worldVersions } from '../db'
import { clone, coherenceCheck, TYPE_LABEL } from '../engine/world'
import type { ImportIssue } from '../engine/world'
import { completeWorld, TEMPLATE_FIELDS } from '../game/assist'
import { aiConfig } from '../game/settings'
import { normalize } from '../engine/rules'

const TABS: [string, string[]][] = [
  ['Lieux', ['pays', 'ville', 'lieu']],
  ['Factions', ['faction']],
  ['PNJ', ['pnj']],
  ['Bestiaire', ['monstre']],
  ['Objets', ['objet']],
  ['Règles', []],
  ['Secrets', ['secret']],
  ['Quêtes', ['quete', 'menace']],
  ['Mythes', ['plan', 'dieu', 'culte', 'legende']],
  ['Peuples', ['peuple', 'langue']],
  ['Histoire', ['age', 'evenement']],
]

export function WorldEditor() {
  const { go, editorWorldId, settings, apiKey, notify } = useStore()
  const [w, setW] = useState<WorldBible | null>(null)
  const [tab, setTab] = useState(0)
  const [q, setQ] = useState('')
  const [dirty, setDirty] = useState(false)
  const [issues, setIssues] = useState<ImportIssue[] | null>(null)
  const [proposals, setProposals] = useState<WorldEntry[]>([])
  const [busy, setBusy] = useState(false)
  const [additions, setAdditions] = useState<{ campId: string; campTitle: string; entry: WorldEntry }[]>([])
  const [, force] = useState(0)

  useEffect(() => {
    void (async () => {
      if (!editorWorldId) return
      const world = await getWorld(editorWorldId)
      setW(world ? clone(world) : null)
      const camps = (await listCampaigns()).filter((c) => c.worldId === editorWorldId)
      setAdditions(camps.flatMap((c) => c.state.additions.filter((a) => a.pending).map((entry) => ({ campId: c.id, campTitle: c.title, entry }))))
    })()
  }, [editorWorldId])

  const [label, types] = TABS[tab]
  const list = useMemo(() => (w ? Object.values(w.entries).filter((e) => types.includes(e.type) && (!q || normalize(`${e.name} ${e.id}`).includes(normalize(q)))) : []), [w, types, q, dirty])
  if (!w) return <div className="page">Chargement…</div>
  const mark = () => {
    setDirty(true)
    force((x) => x + 1)
  }

  const save = async () => {
    const versions = await worldVersions(w.id)
    const next: WorldBible = { ...w, version: Math.max(0, ...versions) + 1, builtin: false, updatedAt: Date.now() }
    await saveWorld(next)
    setW(clone(next))
    setDirty(false)
    notify(`Version ${next.version} enregistrée. Les campagnes en cours gardent leur version.`)
  }

  const addEntry = (type: string) => {
    const name = prompt(`Nom du nouvel élément (${TYPE_LABEL[type] ?? type}) :`)
    if (!name) return
    const id = `${type}:${normalize(name).replace(/\s+/g, '-')}`
    if (w.entries[id]) return notify('Cet identifiant existe déjà.')
    w.entries[id] = { id, type, name, fields: Object.fromEntries((TEMPLATE_FIELDS[type] ?? []).map((f) => [f, 'à définir'])) }
    mark()
  }

  return (
    <div className="page">
      <div className="row">
        <button className="btn ghost small" onClick={() => (dirty && !confirm('Quitter sans enregistrer ?') ? null : go('mondes'))}>
          ← Mondes
        </button>
        <h1 style={{ flex: 1, margin: 0 }}>{w.name}</h1>
        <button className="btn primary" disabled={!dirty} onClick={() => void save()}>
          Enregistrer (v{w.version + (dirty ? 1 : 0)})
        </button>
      </div>
      <div className="row" style={{ margin: '10px 0' }}>
        <button className="btn small" onClick={() => setIssues(coherenceCheck(w))}>
          Contrôle de cohérence
        </button>
        {additions.length > 0 && <span className="badge">{additions.length} ajout(s) de campagne à valider</span>}
      </div>
      {issues && (
        <div className="card small" style={{ marginBottom: 12 }}>
          <div className="row">
            <b style={{ flex: 1 }}>{issues.length ? `${issues.length} point(s) à vérifier` : 'Aucune contradiction détectée.'}</b>
            <button className="btn small ghost" onClick={() => setIssues(null)}>
              ✕
            </button>
          </div>
          {issues.slice(0, 80).map((i, k) => (
            <div key={k} style={{ color: i.level === 'erreur' ? 'var(--bad)' : 'var(--warn)' }}>
              {i.id ? `[${i.id}] ` : ''}
              {i.text}
            </div>
          ))}
        </div>
      )}
      {additions.length > 0 && (
        <div className="card small" style={{ marginBottom: 12 }}>
          <b>Ajouts de campagne (mode Souple)</b>
          {additions.map((a) => (
            <div key={a.campId + a.entry.id} className="list-item">
              <div style={{ flex: 1 }}>
                {a.entry.name} <span className="muted">({a.entry.type}, {a.campTitle})</span>
                <div className="muted">{a.entry.fields.description}</div>
              </div>
              <button
                className="btn small"
                onClick={async () => {
                  w.entries[a.entry.id] = { ...a.entry, pending: false }
                  const camp = (await listCampaigns()).find((c) => c.id === a.campId)
                  if (camp) {
                    camp.state.additions = camp.state.additions.filter((x) => x.id !== a.entry.id)
                    await saveCampaign(camp)
                  }
                  setAdditions(additions.filter((x) => x !== a))
                  mark()
                }}
              >
                Ajouter à la bible
              </button>
            </div>
          ))}
        </div>
      )}
      <div className="tabs">
        {TABS.map(([l], i) => (
          <button key={l} className={i === tab ? 'on' : ''} onClick={() => setTab(i)}>
            {l}
          </button>
        ))}
      </div>

      {label === 'Règles' ? (
        <GeneralEditor w={w} onChange={mark} />
      ) : (
        <>
          <div className="row" style={{ marginBottom: 10 }}>
            <input type="search" placeholder="Rechercher…" value={q} onChange={(e) => setQ(e.target.value)} style={{ flex: 1, minWidth: 140 }} />
            {types.map((t) => (
              <button key={t} className="btn small" onClick={() => addEntry(t)}>
                + {TYPE_LABEL[t] ?? t}
              </button>
            ))}
            <button
              className="btn small"
              disabled={busy || !apiKey}
              title={apiKey ? '' : 'Nécessite une clé API'}
              onClick={async () => {
                const type = types.length > 1 ? (prompt(`Catégorie à compléter (${types.join(', ')}) :`, types[0]) ?? '') : types[0]
                if (!types.includes(type)) return
                const n = Number(prompt('Combien d’éléments proposer ?', '3') ?? '0')
                if (!n) return
                const wish = prompt('Une consigne particulière ? (facultatif)') ?? ''
                setBusy(true)
                try {
                  const r = await completeWorld(aiConfig(settings, apiKey), w, type, Math.min(8, n), wish)
                  setProposals(r.entries)
                  if (!r.entries.length) notify('Aucune proposition valide.')
                } catch (e) {
                  notify(e instanceof Error ? e.message : String(e))
                } finally {
                  setBusy(false)
                }
              }}
            >
              {busy ? 'L’IA travaille…' : '✨ Compléter avec l’IA'}
            </button>
          </div>
          {proposals.length > 0 && (
            <div className="card" style={{ marginBottom: 12, borderColor: 'var(--accent)' }}>
              <b>Propositions à valider</b>
              {proposals.map((p) => (
                <details key={p.id} className="list-item">
                  <summary style={{ flex: 1 }}>
                    {p.name} <span className="small muted">[{p.id}]</span>
                  </summary>
                  {Object.entries(p.fields).map(([k, v]) => (
                    <div key={k} className="small">
                      <b>{k}</b> : {v}
                    </div>
                  ))}
                  <div className="row" style={{ marginTop: 6 }}>
                    <button
                      className="btn small primary"
                      onClick={() => {
                        w.entries[p.id] = p
                        setProposals(proposals.filter((x) => x !== p))
                        mark()
                      }}
                    >
                      Valider
                    </button>
                    <button className="btn small ghost" onClick={() => setProposals(proposals.filter((x) => x !== p))}>
                      Refuser
                    </button>
                  </div>
                </details>
              ))}
            </div>
          )}
          <div className="small muted">{list.length} élément(s)</div>
          {list.map((e) => (
            <EntryEditor
              key={e.id}
              e={e}
              onChange={mark}
              onDelete={() => {
                if (confirm(`Supprimer ${e.name} ?`)) {
                  delete w.entries[e.id]
                  mark()
                }
              }}
            />
          ))}
        </>
      )}
    </div>
  )
}

function EntryEditor({ e, onChange, onDelete }: { e: WorldEntry; onChange: () => void; onDelete: () => void }) {
  return (
    <details className="card" style={{ padding: 10, marginBottom: 8 }}>
      <summary>
        <b>{e.name}</b> <span className="small muted">[{e.id}]</span>
      </summary>
      <div className="col" style={{ marginTop: 8 }}>
        <label className="field">
          Nom
          <input
            type="text"
            defaultValue={e.name}
            onBlur={(ev) => {
              e.name = ev.target.value
              onChange()
            }}
          />
        </label>
        {Object.entries(e.fields).map(([k, v]) => (
          <label key={k} className="field">
            <span className="row">
              <span style={{ flex: 1 }}>{k}</span>
              <button
                className="btn small ghost"
                type="button"
                onClick={() => {
                  delete e.fields[k]
                  onChange()
                }}
                aria-label={`Supprimer le champ ${k}`}
              >
                ✕
              </button>
            </span>
            <textarea
              rows={Math.min(6, Math.ceil(v.length / 70) || 1)}
              defaultValue={v}
              onBlur={(ev) => {
                e.fields[k] = ev.target.value
                onChange()
              }}
            />
          </label>
        ))}
        <div className="row">
          <button
            className="btn small"
            onClick={() => {
              const k = prompt('Nom du champ (préfixer par « SECRET » pour un champ secret) :')
              if (k) {
                e.fields[k] = ''
                onChange()
              }
            }}
          >
            + Champ
          </button>
          <button className="btn small danger" onClick={onDelete}>
            Supprimer l’élément
          </button>
        </div>
      </div>
    </details>
  )
}

function GeneralEditor({ w, onChange }: { w: WorldBible; onChange: () => void }) {
  return (
    <div className="col">
      <label className="field">
        Nom du monde
        <input
          type="text"
          defaultValue={w.name}
          onBlur={(e) => {
            w.name = e.target.value
            onChange()
          }}
        />
      </label>
      <label className="field">
        Accroche
        <textarea
          defaultValue={w.hook}
          onBlur={(e) => {
            w.hook = e.target.value
            onChange()
          }}
        />
      </label>
      {Object.entries(w.general).map(([title, fields]) => (
        <details key={title} className="card" style={{ padding: 10 }}>
          <summary>
            <b>{title}</b>
          </summary>
          {Object.entries(fields).map(([k, v]) => (
            <label key={k} className="field">
              {k}
              <textarea
                rows={Math.min(6, Math.ceil(v.length / 70) || 1)}
                defaultValue={v}
                onBlur={(e) => {
                  fields[k] = e.target.value
                  onChange()
                }}
              />
            </label>
          ))}
          <button
            className="btn small"
            onClick={() => {
              const k = prompt('Nom du champ :')
              if (k) {
                fields[k] = ''
                onChange()
              }
            }}
          >
            + Champ
          </button>
        </details>
      ))}
      <button
        className="btn small"
        onClick={() => {
          const t = prompt('Titre de la nouvelle section :')
          if (t) {
            w.general[t] = {}
            onChange()
          }
        }}
      >
        + Section
      </button>
    </div>
  )
}
