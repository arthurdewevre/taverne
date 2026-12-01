/** Mondes : liste, lore, import (Markdown du modèle ou monde.json) avec rapport de contrôle, export. */
import { useEffect, useRef, useState } from 'react'
import { useStore } from '../store'
import type { WorldBible } from '../engine/types'
import { deleteWorld, downloadJson, listWorlds, saveWorld, worldVersions } from '../db'
import type { ImportReport } from '../engine/world'
import { countByType, DEFAULT_THRESHOLDS, isSecretField, parseWorldJson, parseWorldMarkdown, TYPE_LABEL, validateWorld, worldToMarkdown } from '../engine/world'
import { pendingWorld } from './NewAdventure'

export function Worlds() {
  const { go, openEditor, settings, notify } = useStore()
  const [worlds, setWorlds] = useState<WorldBible[]>([])
  const [lore, setLore] = useState<WorldBible | null>(null)
  const [report, setReport] = useState<{ world: WorldBible; report: ImportReport } | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const dirRef = useRef<HTMLInputElement>(null)
  const refresh = async () => setWorlds(await listWorlds())
  useEffect(() => {
    void refresh()
  }, [])

  const onFiles = async (files: FileList | null) => {
    if (!files?.length) return
    try {
      const list = [...files]
      const json = list.find((f) => f.name.endsWith('.json'))
      let world: WorldBible
      if (json) world = parseWorldJson(JSON.parse(await json.text()))
      else {
        const mds = list.filter((f) => f.name.endsWith('.md') && !/^(MODELE_MONDE|PROMPT_CREATION_MONDE)\.md$/i.test(f.name)).sort((a, b) => a.name.localeCompare(b.name))
        if (!mds.length) throw new Error('Aucun fichier .md ou .json trouvé')
        world = parseWorldMarkdown(await Promise.all(mds.map((f) => f.text())))
      }
      setReport({ world, report: validateWorld(world, DEFAULT_THRESHOLDS, settings.thresholdsBlocking) })
    } catch (e) {
      notify(`Import impossible : ${e instanceof Error ? e.message : String(e)}`)
    }
  }

  const download = (text: string, name: string) => {
    const url = URL.createObjectURL(new Blob([text], { type: 'text/markdown' }))
    const a = document.createElement('a')
    a.href = url
    a.download = name
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 2000)
  }

  return (
    <div className="page">
      <button className="btn ghost small" onClick={() => go('taverne')}>
        ← Taverne
      </button>
      <h1>Mondes</h1>
      <p className="small muted">
        Le monde se crée à part (voir <code>MONDE/PROMPT_CREATION_MONDE.md</code>), puis s’importe ici. Pendant la partie, il est verrouillé : le narrateur le fait vivre sans l’inventer. Chaque modification dans l’éditeur crée une nouvelle version.
      </p>
      <div className="row" style={{ marginBottom: 16 }}>
        <button className="btn primary" onClick={() => dirRef.current?.click()}>
          Importer un dossier de monde
        </button>
        <button className="btn" onClick={() => fileRef.current?.click()}>
          Importer des fichiers (.md ou monde.json)
        </button>
        <input ref={fileRef} type="file" accept=".md,.json,text/markdown,application/json" multiple hidden onChange={(e) => void onFiles(e.target.files)} />
        <input ref={dirRef} type="file" multiple hidden onChange={(e) => void onFiles(e.target.files)} {...({ webkitdirectory: '', directory: '' } as Record<string, string>)} />
      </div>

      <div className="col" style={{ gap: 14 }}>
        {worlds.map((w) => {
          const counts = countByType(w)
          return (
            <div key={w.id} className="card">
              <div className="row">
                <h2 style={{ margin: 0, flex: 1 }}>{w.name}</h2>
                <span className="badge">{w.builtin ? 'FOURNI' : `v${w.version}`}</span>
              </div>
              <div className="small muted">{w.theme}</div>
              <p>{w.hook}</p>
              <div className="small muted">
                {Object.entries(counts)
                  .map(([t, n]) => `${n} ${(TYPE_LABEL[t] ?? t).toLowerCase()}`)
                  .join(' · ')}
              </div>
              <div className="row" style={{ marginTop: 8 }}>
                <button
                  className="btn primary"
                  onClick={() => {
                    pendingWorld.id = w.id
                    go('nouvelle')
                  }}
                >
                  Commencer votre histoire
                </button>
                <button className="btn" onClick={() => setLore(w)}>
                  À propos de ce monde
                </button>
                <button className="btn" onClick={() => openEditor(w.id)}>
                  Éditer
                </button>
                <button className="btn small" onClick={() => downloadJson(w, `${w.name.replace(/\W+/g, '_')}_v${w.version}.json`)}>
                  JSON
                </button>
                <button className="btn small" onClick={() => download(worldToMarkdown(w), `${w.name.replace(/\W+/g, '_')}_v${w.version}.md`)}>
                  Markdown
                </button>
                {!w.builtin && (
                  <button
                    className="btn small danger"
                    onClick={async () => {
                      if (confirm(`Supprimer ${w.name} et toutes ses versions ? Les campagnes qui l’utilisent ne pourront plus être ouvertes.`)) {
                        await deleteWorld(w.id)
                        void refresh()
                      }
                    }}
                  >
                    Supprimer
                  </button>
                )}
              </div>
            </div>
          )
        })}
      </div>

      {lore && (
        <div className="modal-wrap" onClick={() => setLore(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h2>{lore.name}</h2>
            <p>{lore.hook}</p>
            {Object.entries(lore.general).map(([t, fields]) => (
              <div key={t} style={{ marginBottom: 10 }}>
                <h3>{t}</h3>
                {Object.entries(fields)
                  .filter(([k, v]) => !isSecretField(k, v))
                  .map(([k, v]) => (
                    <div key={k} className="small">
                      <b>{k}</b> : {v}
                    </div>
                  ))}
              </div>
            ))}
            <button className="btn" onClick={() => setLore(null)}>
              Fermer
            </button>
          </div>
        </div>
      )}

      {report && (
        <div className="modal-wrap">
          <div className="modal">
            <h2>Rapport d’import : {report.world.name}</h2>
            <div className="small muted">
              {Object.entries(report.report.counts)
                .map(([t, n]) => `${n} ${(TYPE_LABEL[t] ?? t).toLowerCase()}`)
                .join(' · ') || 'aucun élément reconnu'}
            </div>
            <div className="col" style={{ margin: '10px 0', maxHeight: '45dvh', overflowY: 'auto' }}>
              {report.report.issues.length === 0 && <div className="small" style={{ color: 'var(--ok)' }}>Aucun problème détecté.</div>}
              {report.report.issues.map((i, k) => (
                <div key={k} className="small" style={{ color: i.level === 'erreur' ? 'var(--bad)' : 'var(--warn)' }}>
                  {i.level === 'erreur' ? '✗' : '!'} {i.id ? `[${i.id}] ` : ''}
                  {i.text}
                </div>
              ))}
            </div>
            {!report.report.ok && <p className="error small">Import refusé tant que les erreurs bloquantes (✗) ne sont pas corrigées dans les fichiers.</p>}
            <div className="row">
              <button className="btn ghost" onClick={() => setReport(null)}>
                Annuler
              </button>
              <button
                className="btn primary"
                disabled={!report.report.ok}
                onClick={async () => {
                  const w = report.world
                  // Même nom qu'un monde existant : nouvelle version de ce monde
                  const same = worlds.find((x) => x.name === w.name && !x.builtin)
                  if (same) {
                    w.id = same.id
                    w.version = Math.max(...(await worldVersions(same.id))) + 1
                  }
                  await saveWorld(w)
                  setReport(null)
                  notify(`${w.name} importé (version ${w.version}).`)
                  void refresh()
                }}
              >
                Importer
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
