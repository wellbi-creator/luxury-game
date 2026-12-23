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

  let action: unknown
  try {
    action = (await req.json())?.action
  } catch {
    return json({ error: 'bad_request' }, 400)
  }
  if (action !== 'state' && action !== 'claim_daily') return json({ error: 'unknown_action' }, 400)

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

    return json(await rpc(action === 'state' ? 'get_state' : 'claim_daily', { p_player: playerId }))
  } catch (e) {
    console.error(e)
    return json({ error: 'server_error' }, 500)
  }
})
