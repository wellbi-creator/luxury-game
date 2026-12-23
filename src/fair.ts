// Повторяет расчёт сервера, чтобы игрок мог сам проверить результат кейса.
const enc = new TextEncoder()
const hex = (b: Uint8Array) => [...b].map((x) => x.toString(16).padStart(2, '0')).join('')

export async function sha256Hex(text: string) {
  return hex(new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(text))))
}

export async function hmacSha256(key: string, message: string) {
  const k = await crypto.subtle.importKey('raw', enc.encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return new Uint8Array(await crypto.subtle.sign('HMAC', k, enc.encode(message)))
}

export function fairPick(hash: Uint8Array, offset: number, n: number) {
  const view = new DataView(hash.buffer, hash.byteOffset)
  const limit = Math.floor(2 ** 32 / n) * n
  let v = 0
  for (let i = 0; i < 4; i++) {
    v = view.getUint32(offset + i * 4)
    if (v < limit) break
  }
  return v % n
}

export const RARITIES = ['common', 'uncommon', 'rare', 'epic', 'legendary'] as const
export type Rarity = (typeof RARITIES)[number]

export async function computeOpening(
  serverSeed: string, clientSeed: string, nonce: number,
  odds: Partial<Record<Rarity, number>>, pool: string[],
) {
  const hash = await hmacSha256(serverSeed, `${clientSeed}:${nonce}`)
  const roll = fairPick(hash, 0, 10000)
  let acc = 0
  const rarity = RARITIES.find((r) => roll < (acc += odds[r] ?? 0))
  return { roll, rarity, itemId: pool[fairPick(hash, 16, pool.length)] }
}
