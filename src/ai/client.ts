/**
 * Accès à l'API Claude depuis le navigateur (ou Node pour le joueur de test).
 *
 * - SDK officiel `@anthropic-ai/sdk` avec `dangerouslyAllowBrowser` : le SDK ajoute
 *   lui-même l'en-tête `anthropic-dangerous-direct-browser-access: true`.
 * - La clé ne quitte l'appareil que vers api.anthropic.com.
 * - Sorties structurées (JSON validé par schéma) pour l'arbitre et les appels annexes.
 * - Repli serveur (`fallbacks: "default"`) sur Sonnet / Opus en cas de refus.
 */
import Anthropic from '@anthropic-ai/sdk'
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod'
import { z } from 'zod'

export type BetaMessageParam = Anthropic.Beta.BetaMessageParam
export type BetaTextBlockParam = Anthropic.Beta.BetaTextBlockParam
export type BetaMessage = Anthropic.Beta.BetaMessage

export type Effort = 'low' | 'medium' | 'high'

export interface AiConfig {
  apiKey: string
  narratorModel: string
  arbiterModel: string // arbitre des actions simples
  cheapModel: string // résumés, contrôle, tours ennemis
  strongArbiter: boolean // arbitre sur le modèle du narrateur pour les décisions complexes
  effort: Effort
  /** Réflexion étendue du narrateur. Coupée par défaut sur Sonnet 5.5 : le récit n'en a pas besoin et elle se paie en jetons de sortie. */
  narratorThinking: boolean
  fallbacks: boolean
  cacheTtl: '5m' | '1h'
}

export const DEFAULT_MODELS = {
  narrator: 'claude-sonnet-5-5',
  arbiter: 'claude-haiku-5-5',
  cheap: 'claude-haiku-5-5',
}

/** Tarifs en $ par million de tokens (entrée, sortie, lecture de cache). Écriture de cache = 1,25 × entrée (5 min) ou 2 × (1 h). */
export const PRICING: Record<string, { input: number; output: number; cacheRead: number }> = {
  'claude-fable-5-2': { input: 8, output: 40, cacheRead: 0.2 },
  'claude-opus-5-5': { input: 4, output: 20, cacheRead: 0.2 },
  'claude-sonnet-5-5': { input: 2, output: 10, cacheRead: 0.1 },
  'claude-sonnet-5': { input: 2, output: 10, cacheRead: 0.2 },
  'claude-haiku-5-5': { input: 0.1, output: 0.5, cacheRead: 0.01 },
  'claude-haiku-4-5': { input: 1, output: 5, cacheRead: 0.1 },
}

export const KNOWN_MODELS = Object.keys(PRICING)

/** Modèles qui acceptent le repli serveur en cas de refus. */
function supportsFallback(model: string): boolean {
  return /^claude-(fable-5|opus-5|sonnet-5-5)/.test(model)
}

export interface Usage {
  input: number
  output: number
  cacheRead: number
  cacheWrite: number
  usd: number
}

/** Observateur facultatif de chaque appel (mesure des coûts dans les scripts et le mode développeur). */
export const usageProbe: { on?: (model: string, u: Usage, raw: Anthropic.Beta.BetaUsage | undefined) => void } = {}

export function usageCost(model: string, u: Anthropic.Beta.BetaUsage | undefined, ttl: '5m' | '1h' = '5m'): Usage {
  const p = PRICING[model] ?? PRICING['claude-sonnet-5-5']
  const input = u?.input_tokens ?? 0
  const output = u?.output_tokens ?? 0
  const cacheRead = u?.cache_read_input_tokens ?? 0
  const cacheWrite = u?.cache_creation_input_tokens ?? 0
  const writeMult = ttl === '1h' ? 2 : 1.25
  const usd = (input * p.input + output * p.output + cacheRead * p.cacheRead + cacheWrite * p.input * writeMult) / 1e6
  const res = { input, output, cacheRead, cacheWrite, usd }
  usageProbe.on?.(model, res, u)
  return res
}

export function addUsage(a: Usage, b: Usage): Usage {
  return { input: a.input + b.input, output: a.output + b.output, cacheRead: a.cacheRead + b.cacheRead, cacheWrite: a.cacheWrite + b.cacheWrite, usd: a.usd + b.usd }
}

export const ZERO_USAGE: Usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, usd: 0 }

/** Message d'erreur clair pour l'interface (clé invalide, quota, réseau…). */
export class AiError extends Error {
  kind: 'cle' | 'quota' | 'credit' | 'reseau' | 'surcharge' | 'refus' | 'format' | 'autre'
  retryable: boolean
  constructor(kind: AiError['kind'], message: string, retryable: boolean) {
    super(message)
    this.kind = kind
    this.retryable = retryable
  }
}

export function toAiError(e: unknown): AiError {
  if (e instanceof AiError) return e
  if (e instanceof Anthropic.AuthenticationError) return new AiError('cle', 'Clé API invalide ou révoquée. Vérifie-la dans les Réglages.', false)
  if (e instanceof Anthropic.PermissionDeniedError) return new AiError('cle', "Cette clé n'a pas accès à ce modèle. Change de modèle dans les Réglages.", false)
  if (e instanceof Anthropic.RateLimitError) return new AiError('quota', 'Limite de débit atteinte. Patiente quelques secondes puis réessaie.', true)
  if (e instanceof Anthropic.NotFoundError) return new AiError('autre', 'Modèle introuvable. Vérifie le nom du modèle dans les Réglages.', false)
  if (e instanceof Anthropic.BadRequestError) {
    if (/credit|balance|billing/i.test(e.message)) return new AiError('credit', 'Crédit API épuisé. Recharge ton compte sur console.anthropic.com.', false)
    return new AiError('autre', `Requête refusée par l'API : ${e.message}`, false)
  }
  if (e instanceof Anthropic.APIConnectionError) return new AiError('reseau', 'Pas de connexion au serveur. Vérifie ta connexion Internet.', true)
  if (e instanceof Anthropic.InternalServerError) return new AiError('surcharge', 'Les serveurs sont surchargés. Réessaie dans un instant.', true)
  if (e instanceof Anthropic.APIUserAbortError) return new AiError('autre', 'Génération interrompue.', true)
  if (e instanceof Anthropic.APIError) return new AiError('autre', `Erreur API ${e.status ?? ''} : ${e.message}`, true)
  return new AiError('autre', e instanceof Error ? e.message : String(e), true)
}

let cached: { key: string; client: Anthropic } | null = null

export function getClient(apiKey: string): Anthropic {
  if (!apiKey) throw new AiError('cle', 'Aucune clé API. Saisis-la dans les Réglages.', false)
  if (cached?.key !== apiKey) cached = { key: apiKey, client: new Anthropic({ apiKey, dangerouslyAllowBrowser: true, maxRetries: 2 }) }
  return cached.client
}

/** Bloc de texte mis en cache (prompt système, contexte fixe). */
export function cachedText(text: string, ttl: '5m' | '1h'): BetaTextBlockParam {
  return { type: 'text', text, cache_control: ttl === '1h' ? { type: 'ephemeral', ttl: '1h' } : { type: 'ephemeral' } }
}

export interface CallBase {
  model: string
  system: BetaTextBlockParam[]
  messages: BetaMessageParam[]
  maxTokens?: number
  effort?: Effort
  /** Demande un appel sans réflexion étendue (pris en compte sur Sonnet 5.5 seulement). */
  noThinking?: boolean
  signal?: AbortSignal
}

/** Modèles qui ont refusé `between_tools` pendant cette session : on n'insiste pas. */
const noBetweenTools = new Set<string>()

/** Sonnet 5.5 : `between_tools` est le seul moyen de couper la réflexion (`disabled` renvoie une 400). */
function thinkingOff(p: CallBase): boolean {
  return !!p.noThinking && /^claude-sonnet-5-5/.test(p.model) && !noBetweenTools.has(p.model) && (p.effort ?? 'low') !== ('xhigh' as Effort)
}

function commonParams(cfg: AiConfig, p: CallBase) {
  const fb = cfg.fallbacks && supportsFallback(p.model)
  return {
    model: p.model,
    max_tokens: p.maxTokens ?? 16000,
    system: p.system,
    messages: p.messages,
    output_config: { effort: p.effort ?? 'low' },
    ...(thinkingOff(p) ? { thinking: { type: 'between_tools' as const } } : {}),
    ...(fb ? { betas: ['server-side-fallback-2026-07-01'] as Anthropic.Beta.AnthropicBeta[], fallbacks: 'default' as const } : {}),
  }
}

/** Une 400 due au réglage de réflexion : on le retire et on relance une fois. */
function thinkingRejected(e: unknown, p: CallBase): boolean {
  if (!thinkingOff(p) || !(e instanceof Anthropic.BadRequestError) || !/thinking|between_tools/i.test(e.message)) return false
  noBetweenTools.add(p.model)
  return true
}

function checkStop(msg: BetaMessage): void {
  if (msg.stop_reason === 'refusal') throw new AiError('refus', "Le modèle a refusé de poursuivre cette scène. Reformule l'action ou baisse le curseur de maturité.", false)
}

/**
 * Appel à sortie JSON stricte (sorties structurées), validée par le schéma Zod.
 * Si la sortie est invalide, on redemande une fois avec le message d'erreur.
 */
export async function callJSON<S extends z.ZodType>(cfg: AiConfig, schema: S, p: CallBase): Promise<{ data: z.infer<S>; usage: Usage; raw: string }> {
  if (noFormat.has(schema)) return callJSONByPrompt(cfg, schema, p)
  const client = getClient(cfg.apiKey)
  let messages = p.messages
  let total = ZERO_USAGE
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const msg = await client.beta.messages.parse(
        { ...commonParams(cfg, { ...p, messages }), output_config: { effort: p.effort ?? 'low', format: betaZodOutputFormat(schema) } },
        { signal: p.signal },
      )
      total = addUsage(total, usageCost(msg.model || p.model, msg.usage, cfg.cacheTtl))
      checkStop(msg)
      const raw = msg.content.map((b) => (b.type === 'text' ? b.text : '')).join('')
      if (msg.parsed_output != null) return { data: msg.parsed_output as z.infer<S>, usage: total, raw }
      const check = schema.safeParse(JSON.parse(raw))
      if (check.success) return { data: check.data, usage: total, raw }
      messages = [...p.messages, { role: 'assistant', content: raw || '{}' }, { role: 'user', content: `Ta sortie ne respecte pas le schéma : ${check.error.message.slice(0, 600)}. Recommence en respectant strictement le schéma.` }]
    } catch (e) {
      if (e instanceof SyntaxError || (e instanceof Error && /parse|schema|zod/i.test(e.message) && !(e instanceof Anthropic.APIError))) {
        if (attempt === 0) {
          messages = [...p.messages, { role: 'user', content: `Ta sortie précédente était invalide (${e.message.slice(0, 300)}). Recommence en respectant strictement le schéma.` }]
          continue
        }
        throw new AiError('format', 'Réponse de l’IA invalide après deux essais.', true)
      }
      // Schéma refusé par l'API (trop complexe) : repli sur un JSON demandé par le prompt.
      if (e instanceof Anthropic.BadRequestError && /schema|grammar|output_config|format/i.test(e.message)) {
        noFormat.add(schema)
        return callJSONByPrompt(cfg, schema, p)
      }
      throw toAiError(e)
    }
  }
  throw new AiError('format', 'Réponse de l’IA invalide après deux essais.', true)
}

/** Schémas que l'API a refusés en sortie structurée pendant cette session. */
const noFormat = new WeakSet<z.ZodType>()

/** Repli : le schéma est donné dans le prompt, la réponse est validée par Zod (une relance si invalide). */
async function callJSONByPrompt<S extends z.ZodType>(cfg: AiConfig, schema: S, p: CallBase): Promise<{ data: z.infer<S>; usage: Usage; raw: string }> {
  const instruction = `Réponds UNIQUEMENT par un objet JSON valide (sans texte autour, sans bloc de code) conforme à ce schéma JSON :\n${JSON.stringify(toolSchema(schema))}`
  let messages: BetaMessageParam[] = [...p.messages, { role: 'user', content: instruction }]
  let total = ZERO_USAGE
  for (let attempt = 0; attempt < 2; attempt++) {
    const { text, usage } = await callText(cfg, { ...p, messages })
    total = addUsage(total, usage)
    const raw = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '')
    const start = raw.indexOf('{')
    const end = raw.lastIndexOf('}')
    try {
      const check = schema.safeParse(JSON.parse(raw.slice(start, end + 1)))
      if (check.success) return { data: check.data, usage: total, raw }
      messages = [...messages, { role: 'assistant', content: raw || '{}' }, { role: 'user', content: `Invalide : ${check.error.message.slice(0, 600)}. Recommence.` }]
    } catch {
      messages = [...messages, { role: 'assistant', content: raw || '{}' }, { role: 'user', content: 'JSON illisible. Recommence avec un objet JSON valide uniquement.' }]
    }
  }
  throw new AiError('format', 'Réponse de l’IA invalide après deux essais.', true)
}

/** Convertit un schéma Zod en JSON Schema strict pour un outil (objets fermés). */
export function toolSchema(schema: z.ZodType): Anthropic.Beta.BetaTool['input_schema'] {
  const js = z.toJSONSchema(schema) as Record<string, unknown>
  delete js.$schema
  const close = (n: unknown) => {
    if (!n || typeof n !== 'object') return
    const o = n as Record<string, unknown>
    if (o.type === 'object') o.additionalProperties = false
    for (const v of Object.values(o)) {
      if (Array.isArray(v)) v.forEach(close)
      else if (typeof v === 'object') close(v)
    }
  }
  close(js)
  return js as Anthropic.Beta.BetaTool['input_schema']
}

export interface StreamResult {
  text: string
  toolInputs: { name: string; input: unknown }[]
  usage: Usage
  message: BetaMessage
}

/**
 * Appel en streaming (SSE) : le texte s'affiche au fil de l'eau via `onText`,
 * puis on récupère les appels d'outils éventuels du message final.
 */
export async function callStream(cfg: AiConfig, p: CallBase & { tools?: Anthropic.Beta.BetaToolUnion[]; onText?: (delta: string, full: string) => void }): Promise<StreamResult> {
  const client = getClient(cfg.apiKey)
  try {
    const stream = client.beta.messages.stream({ ...commonParams(cfg, p), ...(p.tools ? { tools: p.tools } : {}) }, { signal: p.signal })
    let full = ''
    stream.on('text', (delta) => {
      full += delta
      p.onText?.(delta, full)
    })
    const msg = await stream.finalMessage()
    checkStop(msg)
    const toolInputs = msg.content.filter((b): b is Anthropic.Beta.BetaToolUseBlock => b.type === 'tool_use').map((b) => ({ name: b.name, input: b.input }))
    let text = msg.content.map((b) => (b.type === 'text' ? b.text : '')).join('')
    // Sans réflexion (between_tools), Sonnet 5.5 peut rendre un long texte écrit avant l'appel
    // d'outil sous forme de bloc « thinking » : on le récupère plutôt que de perdre la narration.
    if (!text.trim() && thinkingOff(p)) {
      text = msg.content.map((b) => (b.type === 'thinking' ? b.thinking : '')).filter(Boolean).join('\n\n')
      if (text) p.onText?.(text, text)
    }
    return { text, toolInputs, usage: usageCost(msg.model || p.model, msg.usage, cfg.cacheTtl), message: msg }
  } catch (e) {
    if (thinkingRejected(e, p)) return callStream(cfg, p)
    throw toAiError(e)
  }
}

/** Appel simple (texte), non streamé. */
export async function callText(cfg: AiConfig, p: CallBase & { tools?: Anthropic.Beta.BetaToolUnion[] }): Promise<{ message: BetaMessage; text: string; usage: Usage }> {
  const client = getClient(cfg.apiKey)
  try {
    const msg = await client.beta.messages.create({ ...commonParams(cfg, p), ...(p.tools ? { tools: p.tools } : {}), stream: false }, { signal: p.signal })
    checkStop(msg)
    const text = msg.content.map((b) => (b.type === 'text' ? b.text : '')).join('')
    return { message: msg, text, usage: usageCost(msg.model || p.model, msg.usage, cfg.cacheTtl) }
  } catch (e) {
    throw toAiError(e)
  }
}
