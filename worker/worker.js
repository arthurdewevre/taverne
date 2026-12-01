/**
 * Synchro facultative de La Taverne : un Cloudflare Worker + KV qui garde UNE
 * sauvegarde JSON (la même que le bouton « Sauvegarder »). Protégé par un jeton.
 * La clé API Anthropic n'est jamais envoyée ici (elle n'est pas dans la sauvegarde).
 *
 * Déploiement : voir README.md, section « Synchro entre appareils ».
 */
const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, PUT, OPTIONS',
  'access-control-allow-headers': 'authorization, content-type',
}

export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS })
    const url = new URL(request.url)
    if (url.pathname !== '/backup') return new Response('Introuvable', { status: 404, headers: CORS })
    const auth = request.headers.get('authorization') ?? ''
    if (!env.SYNC_TOKEN || auth !== `Bearer ${env.SYNC_TOKEN}`) return new Response('Jeton invalide', { status: 401, headers: CORS })
    if (request.method === 'GET') {
      const data = await env.TAVERNE.get('backup')
      return new Response(data ?? '{"app":"taverne","version":1,"campaigns":[],"worlds":[],"characters":[]}', { headers: { ...CORS, 'content-type': 'application/json', 'cache-control': 'no-store' } })
    }
    if (request.method === 'PUT') {
      const body = await request.text()
      if (body.length > 24 * 1024 * 1024) return new Response('Sauvegarde trop grosse (25 Mo max par valeur KV)', { status: 413, headers: CORS })
      await env.TAVERNE.put('backup', body)
      return new Response('OK', { headers: CORS })
    }
    return new Response('Méthode non autorisée', { status: 405, headers: CORS })
  },
}
