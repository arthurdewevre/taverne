/**
 * Sons synthétisés (Web Audio, aucun fichier requis), vibrations et musique
 * d'ambiance optionnelle (fichiers libres de droits dans /public/audio).
 */
import { useStore } from '../store'

let ctx: AudioContext | null = null
function audio(): AudioContext | null {
  try {
    ctx = ctx ?? new AudioContext()
    if (ctx.state === 'suspended') void ctx.resume()
    return ctx
  } catch {
    return null
  }
}

function enabled(): boolean {
  return useStore.getState().settings.sounds
}

function noiseBurst(at: number, dur: number, freq: number, gain: number) {
  const a = audio()
  if (!a) return
  const len = Math.floor(a.sampleRate * dur)
  const buf = a.createBuffer(1, len, a.sampleRate)
  const d = buf.getChannelData(0)
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3)
  const src = a.createBufferSource()
  src.buffer = buf
  const f = a.createBiquadFilter()
  f.type = 'bandpass'
  f.frequency.value = freq
  f.Q.value = 2
  const g = a.createGain()
  g.gain.value = gain
  src.connect(f).connect(g).connect(a.destination)
  src.start(a.currentTime + at)
}

/** Bruit de dé qui roule et s'arrête sur la table. */
export function sfxDice(): void {
  if (!enabled()) return
  for (let i = 0; i < 7; i++) noiseBurst(i * 0.09 + Math.random() * 0.03, 0.05, 1800 + Math.random() * 1500, 0.35 - i * 0.03)
}

/** Choc du dé contre le tapis ou le bord de la piste (force de 0 à 1). */
export function sfxClack(strength: number): void {
  if (!enabled()) return
  noiseBurst(0, 0.025 + strength * 0.03, 1400 + Math.random() * 1600, 0.06 + strength * 0.3)
}

export function sfxClick(): void {
  if (!enabled()) return
  noiseBurst(0, 0.03, 3000, 0.15)
}

/** Petit carillon (réussite) ou note grave (échec). */
export function sfxResult(success: boolean): void {
  if (!enabled()) return
  const a = audio()
  if (!a) return
  const notes = success ? [523, 659, 784] : [220, 185]
  notes.forEach((hz, i) => {
    const o = a.createOscillator()
    const g = a.createGain()
    o.type = success ? 'triangle' : 'sawtooth'
    o.frequency.value = hz
    g.gain.setValueAtTime(0.0001, a.currentTime + i * 0.12)
    g.gain.exponentialRampToValueAtTime(0.12, a.currentTime + i * 0.12 + 0.02)
    g.gain.exponentialRampToValueAtTime(0.0001, a.currentTime + i * 0.12 + 0.5)
    o.connect(g).connect(a.destination)
    o.start(a.currentTime + i * 0.12)
    o.stop(a.currentTime + i * 0.12 + 0.6)
  })
}

export function vibrate(pattern: number | number[]): void {
  if (!useStore.getState().settings.vibration) return
  try {
    navigator.vibrate?.(pattern)
  } catch {
    /* non supporté */
  }
}

// --- Musique d'ambiance : /public/audio/playlist.json = [{ "titre": "...", "fichier": "taverne.mp3", "ambiance": "recit" | "combat" }]
export interface Track {
  titre: string
  fichier: string
  ambiance?: 'recit' | 'combat'
}

let player: HTMLAudioElement | null = null
let playlist: Track[] | null = null

export async function loadPlaylist(): Promise<Track[]> {
  if (playlist) return playlist
  try {
    const r = await fetch(`${import.meta.env.BASE_URL}audio/playlist.json`)
    playlist = r.ok ? ((await r.json()) as Track[]) : []
  } catch {
    playlist = []
  }
  return playlist
}

export async function playMood(mood: 'recit' | 'combat'): Promise<void> {
  const list = (await loadPlaylist()).filter((t) => (t.ambiance ?? 'recit') === mood)
  if (!list.length) return
  const t = list[Math.floor(Math.random() * list.length)]
  playTrack(t)
}

export function playTrack(t: Track): void {
  const vol = useStore.getState().settings.musicVolume / 100
  if (!player) {
    player = new Audio()
    player.loop = true
  }
  player.src = `${import.meta.env.BASE_URL}audio/${t.fichier}`
  player.volume = vol
  void player.play().catch(() => undefined)
}

export function stopMusic(): void {
  player?.pause()
}

export function setMusicVolume(v: number): void {
  if (player) player.volume = v / 100
}
