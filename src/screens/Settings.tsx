/** Réglages : clé API (stockée sur l'appareil), modèles, style, jeu, dés, son, affichage, sauvegarde. */
import { useRef, useState } from 'react'
import { useStore } from '../store'
import { maskKey, aiConfig } from '../game/settings'
import type { Settings as S } from '../game/settings'
import { callText, KNOWN_MODELS, PRICING } from '../ai/client'
import { MATURITY_LABELS } from '../ai/prompts'
import { DICE_SKINS, D20 } from '../ui/Dice'
import { BOARD_CHOICES } from '../ui/scenery'
import { downloadJson, exportAll, importAll } from '../db'
import { parseSyncConfig, syncConfigString, syncNow } from '../sync'
import type { Backup } from '../db'
import { loadPlaylist, playTrack, setMusicVolume, stopMusic } from '../ui/fx'
import type { Track } from '../ui/fx'
import { d20 } from '../engine/dice'

export function Settings() {
  const { settings: s, setSettings, apiKey, setApiKey, go, camp, notify, sync } = useStore()
  const [keyInput, setKeyInput] = useState('')
  const [test, setTest] = useState<string | null>(null)
  const [tracks, setTracks] = useState<Track[] | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const set = <K extends keyof S>(k: K, v: S[K]) => setSettings({ [k]: v } as Partial<S>)

  const toggle = (k: keyof S, label: string, hint?: string) => (
    <label key={k} className="row" style={{ justifyContent: 'space-between', padding: '6px 0' }}>
      <span>
        {label}
        {hint && <div className="small muted">{hint}</div>}
      </span>
      <input type="checkbox" checked={s[k] as boolean} onChange={(e) => set(k, e.target.checked as S[typeof k])} style={{ width: 22, height: 22 }} />
    </label>
  )

  const modelSelect = (k: 'narratorModel' | 'arbiterModel' | 'cheapModel', label: string) => (
    <label key={k} className="field">
      {label}
      <input type="text" list="models" value={s[k]} onChange={(e) => set(k, e.target.value.trim())} />
      <span className="small">{PRICING[s[k]] ? `${PRICING[s[k]].input} $ / ${PRICING[s[k]].output} $ par million de jetons (entrée / sortie)` : 'Tarif inconnu : coût estimé au prix de Sonnet'}</span>
    </label>
  )

  return (
    <div className="page">
      <button className="btn ghost small" onClick={() => go(camp ? 'partie' : 'taverne')}>
        ← Retour
      </button>
      <h1>Réglages</h1>
      <datalist id="models">
        {KNOWN_MODELS.map((m) => (
          <option key={m} value={m} />
        ))}
      </datalist>

      <section className="card col" style={{ marginBottom: 14 }}>
        <h2>Clé API Anthropic</h2>
        <p className="small muted">Stockée uniquement sur cet appareil (localStorage). Elle n’est envoyée qu’à api.anthropic.com, jamais affichée en clair, jamais incluse dans les sauvegardes. Crée-la sur console.anthropic.com.</p>
        {apiKey ? <div>Clé enregistrée : {maskKey(apiKey)}</div> : <div className="error">Aucune clé enregistrée.</div>}
        <div className="row">
          <input type="password" autoComplete="off" placeholder="sk-ant-…" value={keyInput} onChange={(e) => setKeyInput(e.target.value)} style={{ flex: 1, minWidth: 200 }} />
          <button
            className="btn primary"
            disabled={!keyInput.trim()}
            onClick={() => {
              setApiKey(keyInput)
              setKeyInput('')
              notify('Clé enregistrée sur cet appareil.')
            }}
          >
            Enregistrer
          </button>
        </div>
        <div className="row">
          <button
            className="btn small"
            disabled={!apiKey}
            onClick={async () => {
              setTest('Test en cours…')
              try {
                const r = await callText(aiConfig(s, apiKey), { model: s.cheapModel, system: [{ type: 'text', text: 'Réponds uniquement « OK ».' }], messages: [{ role: 'user', content: 'Test' }], maxTokens: 50 })
                setTest(`La clé fonctionne (réponse : ${r.text.trim() || '…'}).`)
              } catch (e) {
                setTest(e instanceof Error ? e.message : String(e))
              }
            }}
          >
            Tester la clé
          </button>
          {apiKey && (
            <button
              className="btn small danger"
              onClick={() => {
                if (confirm('Supprimer la clé de cet appareil ?')) setApiKey('')
              }}
            >
              Supprimer la clé
            </button>
          )}
        </div>
        {test && <div className="small">{test}</div>}
      </section>

      <section className="card col" style={{ marginBottom: 14 }}>
        <h2>Modèles et coût</h2>
        <div className="row" style={{ flexWrap: 'wrap' }}>
          <button className={`btn small ${/sonnet/.test(s.narratorModel) ? 'on' : ''}`} onClick={() => setSettings({ narratorModel: 'claude-sonnet-5-5', arbiterModel: 'claude-haiku-5-5', cheapModel: 'claude-haiku-5-5', strongArbiter: false })}>
            Qualité · ≈ 0,025 $ / tour
          </button>
          <button className={`btn small ${/haiku/.test(s.narratorModel) ? 'on' : ''}`} onClick={() => setSettings({ narratorModel: 'claude-haiku-5-5', arbiterModel: 'claude-haiku-5-5', cheapModel: 'claude-haiku-5-5', strongArbiter: false })}>
            Économique · ≈ 0,004 $ / tour
          </button>
        </div>
        <p className="small muted" style={{ margin: 0 }}>
          Mesuré sur des tours réels. « Économique » confie aussi le récit à Haiku : six fois moins cher, style un peu plus simple.
        </p>
        {modelSelect('narratorModel', 'Narrateur (récit, moments forts du combat)')}
        {modelSelect('arbiterModel', 'Arbitre (actions simples)')}
        {modelSelect('cheapModel', 'Modèle économique (résumés, contrôle, tours ennemis)')}
        {toggle('strongArbiter', 'Arbitre renforcé', 'Les actions longues en pleine tension sont arbitrées par le modèle du narrateur (plus cher).')}
        <label className="field">
          Effort de réflexion du narrateur
          <select value={s.effort} onChange={(e) => set('effort', e.target.value as S['effort'])}>
            <option value="low">Faible (rapide, économique)</option>
            <option value="medium">Moyen</option>
            <option value="high">Élevé (plus lent, plus cher)</option>
          </select>
        </label>
        {toggle('narratorThinking', 'Réflexion étendue du narrateur', 'Coupée par défaut : le récit n’en a pas besoin et elle se facture en jetons de sortie (Sonnet 5.5).')}
        <label className="field">
          Durée du cache de prompt
          <select value={s.cacheTtl} onChange={(e) => set('cacheTtl', e.target.value as S['cacheTtl'])}>
            <option value="1h">1 heure (recommandé : le contexte reste en cache entre deux tours)</option>
            <option value="5m">5 minutes (seulement pour des tours enchaînés très vite)</option>
          </select>
        </label>
        {toggle('fallbacks', 'Repli automatique en cas de refus', 'Si le modèle refuse une scène, l’API la relance sur un modèle de repli (Sonnet et Opus).')}
        {toggle('continuityCheck', 'Passe de contrôle de continuité', 'Un appel économique vérifie chaque tour et corrige seulement la phrase fautive (pas de réécriture complète).')}
      </section>

      <section className="card col" style={{ marginBottom: 14 }}>
        <h2>Récit</h2>
        <label className="field">
          Langue
          <input type="text" value={s.language} onChange={(e) => set('language', e.target.value)} />
        </label>
        <label className="field">
          Longueur des réponses
          <select value={s.length} onChange={(e) => set('length', e.target.value as S['length'])}>
            <option value="courte">Courte</option>
            <option value="moyenne">Variable (recommandé)</option>
            <option value="longue">Longue</option>
          </select>
        </label>
        <label className="field">
          Narration
          <select value={s.person} onChange={(e) => set('person', e.target.value as S['person'])}>
            <option value="troisieme">À la 3e personne</option>
            <option value="deuxieme">À la 2e personne (« tu »)</option>
          </select>
        </label>
        <label className="field">
          Ton et contenu : {MATURITY_LABELS[s.maturity]}
          <input type="range" min={0} max={4} value={s.maturity} onChange={(e) => set('maturity', Number(e.target.value))} />
        </label>
        {toggle('suggestions', 'Réponses suggérées', 'Désactive pour jouer uniquement au texte libre.')}
        <label className="field">
          Ajouts au monde pendant la partie
          <select value={s.additionMode} onChange={(e) => set('additionMode', e.target.value as S['additionMode'])}>
            <option value="strict">Strict : aucun élément nommé hors de la bible</option>
            <option value="souple">Souple : accepté après contrôle, à valider dans l’éditeur</option>
          </select>
        </label>
        {toggle('quickCombatAuto', 'Combat rapide pour les escarmouches mineures', 'Résolues automatiquement, sans plateau.')}
        <label className="field">
          Tactique des ennemis
          <select value={s.enemyAI} onChange={(e) => set('enemyAI', e.target.value as S['enemyAI'])}>
            <option value="ia">IA (modèle économique, parmi les options légales)</option>
            <option value="script">Script local (gratuit, hors ligne)</option>
          </select>
        </label>
        {toggle('thresholdsBlocking', 'Seuils de complétude bloquants à l’import')}
      </section>

      <section className="card col" style={{ marginBottom: 14 }}>
        <h2>Dés et plateau</h2>
        {toggle('dice3d', 'Dés 3D')}
        {toggle('autoRoll', 'Dés lancés automatiquement', 'Sinon, glisse le dé pour le lancer.')}
        <div className="row" style={{ alignItems: 'center' }}>
          <div style={{ width: 160, height: 160 }}>
            <D20 key={s.diceSkin} skin={s.diceSkin} onThrow={() => d20()} onDone={() => undefined} />
          </div>
          <div className="row" style={{ flex: 1 }}>
            {Object.entries(DICE_SKINS).map(([k, v]) => (
              <button key={k} className={`btn small ${s.diceSkin === k ? 'primary' : ''}`} onClick={() => set('diceSkin', k)}>
                {v.label}
              </button>
            ))}
          </div>
        </div>
        <div className="row">
          {BOARD_CHOICES.map((v) => (
            <button key={v.id} className={`btn small ${(s.boardSkin === v.id || (s.boardSkin === 'pierre' && v.id === 'crypte')) ? 'primary' : ''}`} onClick={() => set('boardSkin', v.id)}>
              <span style={{ width: 14, height: 14, background: v.swatch, border: '1px solid rgba(255,255,255,.2)', display: 'inline-block' }} /> {v.label}
            </button>
          ))}
        </div>
      </section>

      <section className="card col" style={{ marginBottom: 14 }}>
        <h2>Son</h2>
        {toggle('sounds', 'Sons des dés et des boutons')}
        {toggle('vibration', 'Vibrations')}
        {toggle('musicAuto', 'Musique d’ambiance automatique', 'Pistes libres de droits à placer dans public/audio (voir README).')}
        <label className="field">
          Volume de la musique : {s.musicVolume} %
          <input
            type="range"
            min={0}
            max={100}
            value={s.musicVolume}
            onChange={(e) => {
              set('musicVolume', Number(e.target.value))
              setMusicVolume(Number(e.target.value))
            }}
          />
        </label>
        <div className="row">
          <button className="btn small" onClick={async () => setTracks(await loadPlaylist())}>
            Lecteur de musique
          </button>
          <button className="btn small" onClick={stopMusic}>
            Arrêter
          </button>
        </div>
        {tracks && tracks.length === 0 && <div className="small muted">Aucune piste : ajoute des fichiers et un playlist.json dans public/audio.</div>}
        {tracks?.map((t) => (
          <button key={t.fichier} className="btn small ghost" onClick={() => playTrack(t)}>
            ▶ {t.titre}
          </button>
        ))}
      </section>

      <section className="card col" style={{ marginBottom: 14 }}>
        <h2>Affichage</h2>
        <label className="field">
          Thème
          <select value={s.theme} onChange={(e) => set('theme', e.target.value as S['theme'])}>
            <option value="sombre">Sombre (taverne)</option>
            <option value="clair">Clair (parchemin)</option>
          </select>
        </label>
        <label className="field">
          Taille du texte : {s.fontScale} %
          <input type="range" min={80} max={140} step={5} value={s.fontScale} onChange={(e) => set('fontScale', Number(e.target.value))} />
        </label>
        {toggle('developer', 'Mode développeur', 'Affiche le panneau de debug dans le menu de campagne.')}
        <label className="row" style={{ justifyContent: 'space-between', padding: '6px 0' }}>
          <span>
            Rappels (notifications)
            <div className="small muted">Quand l’app est installée : une phrase d’accroche douce, jamais la nuit.</div>
          </span>
          <input
            type="checkbox"
            checked={s.notifications}
            style={{ width: 22, height: 22 }}
            onChange={async (e) => {
              if (e.target.checked) {
                const ok = 'Notification' in window && (await Notification.requestPermission()) === 'granted'
                if (!ok) return notify('Notifications refusées par le navigateur.')
                const reg = await navigator.serviceWorker?.ready
                const ps = (reg as ServiceWorkerRegistration & { periodicSync?: { register: (t: string, o: { minInterval: number }) => Promise<void> } })?.periodicSync
                try {
                  await ps?.register('taverne-rappel', { minInterval: 24 * 3600 * 1000 })
                } catch {
                  notify('Rappels périodiques non pris en charge par ce navigateur.')
                }
              }
              else {
                const reg = await navigator.serviceWorker?.getRegistration()
                const ps = (reg as (ServiceWorkerRegistration & { periodicSync?: { unregister: (t: string) => Promise<void> } }) | undefined)?.periodicSync
                await ps?.unregister('taverne-rappel').catch(() => undefined)
              }
              set('notifications', e.target.checked)
            }}
          />
        </label>
      </section>

      <section className="card col" style={{ marginBottom: 14 }}>
        <h2>Sauvegarder / Restaurer</h2>
        <p className="small muted">Exporte campagnes, personnages et mondes importés dans un fichier JSON, puis restaure-le sur un autre appareil. La clé API n’est jamais incluse.</p>
        <div className="row">
          <button className="btn" onClick={async () => downloadJson(await exportAll(), `taverne-sauvegarde-${new Date().toISOString().slice(0, 10)}.json`)}>
            Sauvegarder
          </button>
          <button className="btn" onClick={() => fileRef.current?.click()}>
            Restaurer
          </button>
          <input
            ref={fileRef}
            type="file"
            accept=".json,application/json"
            hidden
            onChange={async (e) => {
              const f = e.target.files?.[0]
              if (!f) return
              try {
                const r = await importAll(JSON.parse(await f.text()) as Backup)
                notify(`Restauré : ${r.campaigns} campagne(s), ${r.worlds} version(s) de monde, ${r.characters} personnage(s).`)
                useStore.getState().touch()
              } catch (err) {
                notify(err instanceof Error ? err.message : String(err))
              }
            }}
          />
        </div>
        <h3 style={{ marginTop: 10 }}>Synchro entre appareils</h3>
        <p className="small muted">
          Avec un petit serveur Cloudflare (voir README), tes parties se synchronisent toutes seules : à l’ouverture, au retour sur l’app et quelques secondes après chaque tour. Rien n’est écrasé : les deux copies sont fusionnées. Sur un nouvel appareil, colle la configuration copiée depuis un appareil déjà réglé.
        </p>
        <input
          type="text"
          placeholder="Adresse du serveur, ou configuration collée (taverne-sync:…)"
          value={s.syncUrl}
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          onChange={(e) => {
            const cfg = parseSyncConfig(e.target.value)
            if (cfg) {
              setSettings({ syncUrl: cfg.url, syncToken: cfg.token })
              notify('Synchro configurée.')
            } else set('syncUrl', e.target.value.trim())
          }}
        />
        <input type="password" placeholder="Jeton secret" value={s.syncToken} autoComplete="off" onChange={(e) => set('syncToken', e.target.value.trim())} />
        <p className="small" style={{ margin: '4px 0' }}>
          {!s.syncUrl || !s.syncToken
            ? 'Synchro désactivée.'
            : sync.running
              ? 'Synchronisation…'
              : sync.error
                ? `⚠ Synchro impossible : ${sync.error}.`
                : sync.at
                  ? `✓ Synchronisé à ${new Date(sync.at).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}.`
                  : 'En attente de la première synchro.'}
        </p>
        <div className="row">
          <button className="btn small" disabled={!s.syncUrl || !s.syncToken || sync.running} onClick={() => void syncNow()}>
            Synchroniser maintenant
          </button>
          <button
            className="btn small"
            disabled={!s.syncUrl || !s.syncToken}
            onClick={async () => {
              const text = syncConfigString(s.syncUrl, s.syncToken)
              try {
                await navigator.clipboard.writeText(text)
                notify('Configuration copiée. Colle-la dans le champ d’adresse sur ton autre appareil.')
              } catch {
                window.prompt('Copie cette configuration :', text)
              }
            }}
          >
            Copier pour un autre appareil
          </button>
        </div>
      </section>
    </div>
  )
}
