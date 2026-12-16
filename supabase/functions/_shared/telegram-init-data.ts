export type VerifiedTelegramUser = {
  telegramUserId: number
  username?: string
  firstName?: string
  lastName?: string
}

export class TelegramInitDataError extends Error {}

const encoder = new TextEncoder()

const hmac = async (key: Uint8Array, value: string) => {
  const cryptoKey = await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return new Uint8Array(await crypto.subtle.sign('HMAC', cryptoKey, encoder.encode(value)))
}

const hexToBytes = (value: string) => {
  if (!/^[a-f\d]{64}$/i.test(value)) throw new TelegramInitDataError('INVALID_HASH')
  return Uint8Array.from(value.match(/.{2}/g) ?? [], (byte) => Number.parseInt(byte, 16))
}

const constantTimeEqual = (left: Uint8Array, right: Uint8Array) => {
  if (left.length !== right.length) return false
  let difference = 0
  for (let index = 0; index < left.length; index += 1) difference |= left[index] ^ right[index]
  return difference === 0
}

const optionalString = (value: unknown) => typeof value === 'string' && value ? value : undefined

export async function verifyTelegramInitData(
  initData: string,
  botToken: string,
  maxAgeSeconds = 86_400,
  nowSeconds = Math.floor(Date.now() / 1000),
): Promise<VerifiedTelegramUser> {
  if (!initData || initData.length > 16_384) throw new TelegramInitDataError('INVALID_INIT_DATA')

  const params = new URLSearchParams(initData)
  const hashes = params.getAll('hash')
  if (hashes.length !== 1) throw new TelegramInitDataError('MISSING_HASH')
  const receivedHash = hexToBytes(hashes[0])
  params.delete('hash')

  const authDate = Number(params.get('auth_date'))
  if (!Number.isSafeInteger(authDate)) throw new TelegramInitDataError('INVALID_AUTH_DATE')
  if (authDate > nowSeconds + 300 || nowSeconds - authDate > maxAgeSeconds) {
    throw new TelegramInitDataError('EXPIRED_INIT_DATA')
  }

  const dataCheckString = [...params.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([key, value]) => `${key}=${value}`)
    .join('\n')
  const secretKey = await hmac(encoder.encode('WebAppData'), botToken)
  const expectedHash = await hmac(secretKey, dataCheckString)
  if (!constantTimeEqual(receivedHash, expectedHash)) throw new TelegramInitDataError('INVALID_SIGNATURE')

  const rawUser = params.get('user')
  if (!rawUser) throw new TelegramInitDataError('MISSING_USER')
  let user: Record<string, unknown>
  try {
    user = JSON.parse(rawUser)
  } catch {
    throw new TelegramInitDataError('INVALID_USER')
  }
  if (typeof user.id !== 'number' || !Number.isSafeInteger(user.id) || user.id <= 0) {
    throw new TelegramInitDataError('INVALID_USER')
  }

  return {
    telegramUserId: Number(user.id),
    username: optionalString(user.username),
    firstName: optionalString(user.first_name),
    lastName: optionalString(user.last_name),
  }
}
