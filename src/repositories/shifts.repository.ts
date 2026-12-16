import { supabase } from '../lib/supabase'
import { getNetWeight, roundMoney, roundWeight } from '../lib/operation-display'
import type { Tables } from '../lib/database.types'

export type Shift = Tables<'shifts'>

export type ShiftProductTotal = {
  productId: string
  name: string
  weight: number
}

export type ShiftOperationProduct = ShiftProductTotal & {
  price: number
}

export type ShiftDirectionSummary = {
  products: ShiftProductTotal[]
  amount: number
}

export type ShiftOperationSummary = {
  id: string
  type: 'Purchase' | 'Sale'
  createdAt: string
  clientId: string | null
  clientName: string
  amount: number
  products: ShiftOperationProduct[]
}

export type ShiftDashboard = {
  purchase: ShiftDirectionSummary
  sale: ShiftDirectionSummary
  operationCount: number
  recentOperations: ShiftOperationSummary[]
}

export type ShiftReminder = {
  shiftId: string
  note: string
}

export type HistoryShift = Pick<Shift, 'id' | 'opened_at' | 'closed_at' | 'is_edited'>

type ShiftOperationRow = {
  id: string
  type: 'Purchase' | 'Sale'
  created_at: string
  client_id: string | null
  client_name: string | null
  total_amount: number
  client: { name: string } | null
  operation_items: Array<{
    product_id: string
    price: number
    product: { name: string } | null
    measurements: Array<{
      gross_weight: number
      container_count: number
      custom_container_weight: number | null
      container_type: { weight: number } | null
      additional_tares: Array<{
        container_count: number
        custom_container_weight: number | null
        container_type: { weight: number } | null
      }>
    }>
  }>
}

const emptyDirection = (): ShiftDirectionSummary => ({ products: [], amount: 0 })

const summarizeOperationProducts = (operation: ShiftOperationRow) => {
  const products = new Map<string, ShiftProductTotal>()

  for (const item of operation.operation_items) {
    const current = products.get(item.product_id)
    const weight = item.measurements.reduce(
      (total, measurement) => roundWeight(total + getNetWeight(measurement)),
      0,
    )
    products.set(item.product_id, {
      productId: item.product_id,
      name: item.product?.name ?? 'Товар',
      weight: roundWeight((current?.weight ?? 0) + weight),
    })
  }

  return [...products.values()]
}

const summarizeRecentOperationProducts = (operation: ShiftOperationRow): ShiftOperationProduct[] =>
  operation.operation_items.map((item) => ({
    productId: item.product_id,
    name: item.product?.name ?? 'Товар',
    price: item.price,
    weight: item.measurements.reduce(
      (total, measurement) => roundWeight(total + getNetWeight(measurement)),
      0,
    ),
  }))

export class ShiftsRepository {
  private dashboardCache = new Map<string, { version: number; generation: number; dashboard: ShiftDashboard }>()
  private dashboardRequests = new Map<string, Promise<ShiftDashboard>>()
  private dashboardGenerations = new Map<string, number>()
  private reminderCache = new Map<string, ShiftReminder | null>()
  private historyCache = new Map<string, HistoryShift[]>()
  private historyRequests = new Map<string, Promise<HistoryShift[]>>()
  private historyGeneration = 0

  private historyKey(from: Date, toExclusive: Date) {
    return `${from.toISOString()}:${toExclusive.toISOString()}`
  }

  getCachedHistory(from: Date, toExclusive: Date): HistoryShift[] | null {
    return this.historyCache.get(this.historyKey(from, toExclusive)) ?? null
  }

  private invalidateHistory() {
    this.historyGeneration += 1
    this.historyCache.clear()
    this.historyRequests.clear()
  }

  getCachedDashboard(shiftId: string): ShiftDashboard | null {
    const cached = this.dashboardCache.get(shiftId)
    return cached?.generation === (this.dashboardGenerations.get(shiftId) ?? 0)
      ? cached.dashboard
      : null
  }

  getCachedReminder(shiftId: string): ShiftReminder | null {
    return this.reminderCache.get(shiftId) ?? null
  }

  invalidateDashboard(shiftId: string | null | undefined) {
    if (!shiftId) return
    this.dashboardGenerations.set(shiftId, (this.dashboardGenerations.get(shiftId) ?? 0) + 1)
    this.dashboardCache.delete(shiftId)
    this.invalidateHistory()
  }

  async getHistory(from: Date, toExclusive: Date): Promise<HistoryShift[]> {
    const key = this.historyKey(from, toExclusive)
    const cached = this.historyCache.get(key)
    if (cached) return cached
    const pending = this.historyRequests.get(key)
    if (pending) return pending

    const generation = this.historyGeneration
    const request = Promise.resolve(supabase
      .from('shifts')
      .select('id,opened_at,closed_at,is_edited')
      .lt('opened_at', toExclusive.toISOString())
      .or(`closed_at.is.null,closed_at.gte.${from.toISOString()}`)
      .order('opened_at', { ascending: false }))
      .then(({ data, error }) => {
        if (error) throw error
        const shifts = data as HistoryShift[]
        if (this.historyGeneration === generation) this.historyCache.set(key, shifts)
        return shifts
      })
      .finally(() => {
        if (this.historyRequests.get(key) === request) this.historyRequests.delete(key)
      })
    this.historyRequests.set(key, request)
    return request
  }

  async getActiveShift(): Promise<Shift | null> {
    const { data, error } = await supabase
      .from('shifts')
      .select('*')
      .is('closed_at', null)
      .maybeSingle()

    if (error) throw error
    return data
  }

  async openShift(): Promise<Shift> {
    const { data, error } = await supabase.rpc('open_shift')
    if (error) throw error
    this.reminderCache.clear()
    this.invalidateHistory()
    return data
  }

  async getDashboard(shiftId: string, version = 0): Promise<ShiftDashboard> {
    const generation = this.dashboardGenerations.get(shiftId) ?? 0
    const cached = this.dashboardCache.get(shiftId)
    if (cached?.version === version && cached.generation === generation) return cached.dashboard
    const requestKey = `${shiftId}:${version}:${generation}`
    const pending = this.dashboardRequests.get(requestKey)
    if (pending) return pending

    const request = this.loadDashboard(shiftId).then((dashboard) => {
      if ((this.dashboardGenerations.get(shiftId) ?? 0) === generation) {
        this.dashboardCache.set(shiftId, { version, generation, dashboard })
      }
      return dashboard
    }).finally(() => {
      if (this.dashboardRequests.get(requestKey) === request) this.dashboardRequests.delete(requestKey)
    })
    this.dashboardRequests.set(requestKey, request)
    return request
  }

  private async loadDashboard(shiftId: string): Promise<ShiftDashboard> {
    const { data, error } = await supabase
      .from('operations')
      .select(
        'id,type,created_at,client_id,client_name,total_amount,client:clients(name),operation_items(product_id,price,product:products(name),measurements(gross_weight,container_count,custom_container_weight,container_type:container_types(weight),additional_tares:measurement_tares(container_count,custom_container_weight,container_type:container_types(weight))))',
      )
      .eq('shift_id', shiftId)
      .order('created_at', { ascending: false })

    if (error) throw error

    const operations = data as unknown as ShiftOperationRow[]
    const dashboard: ShiftDashboard = {
      purchase: emptyDirection(),
      sale: emptyDirection(),
      operationCount: operations.length,
      recentOperations: [],
    }
    const directionProducts = {
      Purchase: new Map<string, ShiftProductTotal>(),
      Sale: new Map<string, ShiftProductTotal>(),
    }
    for (const operation of operations) {
      const direction = operation.type === 'Purchase' ? dashboard.purchase : dashboard.sale
      const productTotals = directionProducts[operation.type]
      const operationProducts = summarizeOperationProducts(operation)

      direction.amount = roundMoney(direction.amount + operation.total_amount)
      for (const product of operationProducts) {
        const current = productTotals.get(product.productId)
        productTotals.set(product.productId, {
          ...product,
          weight: roundWeight((current?.weight ?? 0) + product.weight),
        })
      }

      if (dashboard.recentOperations.length < 5) {
        dashboard.recentOperations.push({
          id: operation.id,
          type: operation.type,
          createdAt: operation.created_at,
          clientId: operation.client_id,
          clientName: operation.client_name ?? operation.client?.name ?? 'Без клиента',
          amount: operation.total_amount,
          products: summarizeRecentOperationProducts(operation),
        })
      }
    }

    dashboard.purchase.products = [...directionProducts.Purchase.values()]
    dashboard.sale.products = [...directionProducts.Sale.values()]
    return dashboard
  }

  async getPendingReminder(activeShift: Shift): Promise<ShiftReminder | null> {
    if (this.reminderCache.has(activeShift.id)) return this.reminderCache.get(activeShift.id) ?? null
    const { data, error } = await supabase
      .from('shifts')
      .select('id,closing_note,closing_note_seen_at')
      .not('closed_at', 'is', null)
      .lt('closed_at', activeShift.opened_at)
      .order('closed_at', { ascending: false })
      .limit(1)
      .maybeSingle()

    if (error) throw error
    const reminder = data?.closing_note && !data.closing_note_seen_at
      ? { shiftId: data.id, note: data.closing_note }
      : null
    this.reminderCache.set(activeShift.id, reminder)
    return reminder
  }

  async acknowledgeReminder(shiftId: string): Promise<void> {
    const { data, error } = await supabase.rpc('acknowledge_shift_reminder', {
      p_shift_id: shiftId,
    })
    if (error) throw error
    if (!data) throw new Error('Напоминание уже закрыто')
    this.reminderCache.clear()
  }

  async closeShift(closingNote: string): Promise<Shift> {
    const { data, error } = await supabase.rpc('close_shift', {
      p_closing_note: closingNote.trim(),
    })
    if (error) throw error
    this.invalidateDashboard(data.id)
    this.reminderCache.clear()
    return data
  }
}

export const shiftsRepository = new ShiftsRepository()
