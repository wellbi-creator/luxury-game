// Проверка подписи Telegram Mini App (initData).
// https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app
export type TelegramUser = {
  id: number
  first_name: string
  last_name?: string
  username?: string
  photo_url?: string
  language_code?: string
}

const encoder = new TextEncoder()

async function hmac(key: Uint8Array, data: string): Promise<Uint8Array> {
  const cryptoKey = await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return new Uint8Array(await crypto.subtle.sign('HMAC', cryptoKey, encoder.encode(data)))
}

function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

export async function verifyInitData(
  initData: string,
  botToken: string,
  maxAgeSeconds = 86400,
  now = Math.floor(Date.now() / 1000),
): Promise<TelegramUser | null> {
  const params = new URLSearchParams(initData)
  const hash = params.get('hash')
  if (!hash) return null
  params.delete('hash')
  const dataCheckString = [...params.entries()]
    .map(([k, v]) => `${k}=${v}`)
    .sort()
    .join('\n')
  const secret = await hmac(encoder.encode('WebAppData'), botToken)
  const expected = [...(await hmac(secret, dataCheckString))].map((b) => b.toString(16).padStart(2, '0')).join('')
  if (!safeEqual(expected, hash)) return null

  const authDate = Number(params.get('auth_date'))
  if (!Number.isFinite(authDate) || now - authDate > maxAgeSeconds) return null

  try {
    const user = JSON.parse(params.get('user') ?? '') as TelegramUser
    return Number.isSafeInteger(user.id) && typeof user.first_name === 'string' ? user : null
  } catch {
    return null
  }
}
