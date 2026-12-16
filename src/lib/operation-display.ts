import type { Currency } from '../types/currency'

export type DisplayMeasurement = {
  gross_weight: number
  container_count: number
  custom_container_weight: number | null
  container_type: { weight: number } | null
  additional_tares?: Array<{
    container_count: number
    custom_container_weight: number | null
    container_type: { weight: number } | null
  }>
}

export const formatNumber = (value: number, maximumFractionDigits: number) =>
  value.toLocaleString('ru-RU', { maximumFractionDigits })

export const formatWeight = (value: number) => `${formatNumber(value, 3)} кг`
export const formatMoney = (value: number, currency: Currency) => `${formatNumber(value, 2)} ${currency}`
export const roundWeight = (value: number) => Math.round((value + Number.EPSILON) * 1000) / 1000
export const roundMoney = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100
export const formatDecimalInput = (value: number, digits: number) => String(Number(value.toFixed(digits)))

export const formatOperationDate = (date: Date) => {
  const today = new Date()
  const yesterday = new Date(today)
  yesterday.setDate(today.getDate() - 1)
  const time = date.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })
  const dateKey = date.toLocaleDateString('ru-RU')

  if (dateKey === today.toLocaleDateString('ru-RU')) {
    return `Сегодня ${time}`
  }
  if (dateKey === yesterday.toLocaleDateString('ru-RU')) {
    return `Вчера ${time}`
  }
  return `${dateKey} ${time}`
}

export const getNetWeight = (measurement: DisplayMeasurement) => {
  const primaryTareWeight =
    (measurement.custom_container_weight ?? measurement.container_type?.weight ?? 0) *
    measurement.container_count
  const additionalTareWeight = (measurement.additional_tares ?? []).reduce(
    (total, tare) => total +
      (tare.custom_container_weight ?? tare.container_type?.weight ?? 0) * tare.container_count,
    0,
  )

  return roundWeight(measurement.gross_weight - primaryTareWeight - additionalTareWeight)
}
