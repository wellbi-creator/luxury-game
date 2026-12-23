// Единая серверная функция игры. Клиент присылает только действие —
// все начисления и проверки выполняет база данных.
import { createClient } from 'jsr:@supabase/supabase-js@2'
import { verifyInitData } from './auth.ts'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false },
})

const RPC: Record<string, string> = {
  state: 'get_state', claim_daily: 'claim_daily', cases: 'get_cases', open_case: 'open_case', rotate_seed: 'rotate_seed',
}
const ACTIONS = Object.keys(RPC)
const KNOWN_ERRORS = ['insufficient_lux', 'daily_used', 'case_not_found']
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

async function rpc<T>(name: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await db.rpc(name, args)
  if (error) throw new Error(`${name}: ${error.message}`)
  return data as T
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: cors })
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405)

  const botToken = Deno.env.get('TELEGRAM_BOT_TOKEN')
  if (!botToken) return json({ error: 'bot_token_missing' }, 503)

  const header = req.headers.get('authorization') ?? ''
  const user = header.startsWith('tma ') ? await verifyInitData(header.slice(4), botToken) : null
  if (!user) return json({ error: 'unauthorized' }, 401)

  let body: { action?: unknown; caseId?: unknown; requestId?: unknown; clientSeed?: unknown }
  try {
    body = (await req.json()) ?? {}
  } catch {
    return json({ error: 'bad_request' }, 400)
  }
  const { action, caseId, requestId, clientSeed } = body
  if (typeof action !== 'string' || !ACTIONS.includes(action)) return json({ error: 'unknown_action' }, 400)
  if (action === 'open_case' && (typeof caseId !== 'string' || typeof requestId !== 'string' || !UUID.test(requestId))) {
    return json({ error: 'bad_request' }, 400)
  }
  if (action === 'rotate_seed' && (typeof clientSeed !== 'string' || clientSeed.length < 1 || clientSeed.length > 64)) {
    return json({ error: 'bad_client_seed' }, 400)
  }

  try {
    const playerId = await rpc<string>('upsert_player', {
      p_telegram_id: user.id,
      p_first_name: user.first_name,
      p_last_name: user.last_name ?? null,
      p_username: user.username ?? null,
      p_photo_url: user.photo_url ?? null,
      p_language_code: user.language_code ?? null,
    })
    const { data: player, error } = await db.from('players').select('is_banned').eq('id', playerId).single()
    if (error) throw new Error(error.message)
    if (player.is_banned) return json({ error: 'banned' }, 403)

    const args: Record<string, unknown> = { p_player: playerId }
    if (action === 'open_case') Object.assign(args, { p_case: caseId, p_request: requestId })
    if (action === 'rotate_seed') args.p_client_seed = clientSeed
    return json(await rpc(RPC[action], args))
  } catch (e) {
    const known = KNOWN_ERRORS.find((code) => e instanceof Error && e.message.includes(code))
    if (known) return json({ error: known }, 409)
    console.error(e)
    return json({ error: 'server_error' }, 500)
  }
})
