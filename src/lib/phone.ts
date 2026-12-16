export const formatPhoneInput = (value: string) => {
  const digits = value.replace(/\D/g, '')
  if (!digits.startsWith('375')) return value

  const rest = digits.slice(3, 12)
  const groups = [rest.slice(0, 2), rest.slice(2, 5), rest.slice(5, 7), rest.slice(7, 9)]
    .filter(Boolean)
  return `+375${groups.length ? groups[0] : ''}${groups.slice(1).map((group) => `-${group}`).join('')}`
}

export const formatPhoneDisplay = (value: string) => {
  const digits = value.replace(/\D/g, '')
  if (!digits.startsWith('375') || digits.length !== 12) return value
  return `+375 ${digits.slice(3, 5)}-${digits.slice(5, 8)}-${digits.slice(8, 10)}-${digits.slice(10, 12)}`
}

export const phoneHref = (phone: string) => {
  const digits = phone.replace(/\D/g, '')
  return `${phone.trim().startsWith('+') ? '+' : ''}${digits}`
}

export const normalizePhone = (phone: string) => phone.replace(/\D/g, '')
