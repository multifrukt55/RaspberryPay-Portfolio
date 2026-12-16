import { supabase } from '../lib/supabase'
import type { Json } from '../lib/database.types'
import { shiftsRepository } from './shifts.repository'
import { activityRepository } from './activity.repository'
import type { Operation, OperationInsert, OperationType, OperationUpdate } from '../types/operation'

export type PurchaseItemInput = {
  product_id: string
  price: number
  measurements: Array<{
    container_type_id: string
    custom_container_weight: number | null
    custom_container_name: string | null
    container_count: number
    gross_weight: number
    additional_tares: Array<{
      container_type_id: string
      custom_container_weight: number | null
      custom_container_name: string | null
      container_count: number
    }>
  }>
}

export type CreatePurchaseInput = {
  type: OperationType
  client_id: string | null
  client_name: string | null
  comment: string | null
  items: PurchaseItemInput[]
}

type SaveOperationPayload = CreatePurchaseInput & {
  operation_id: string | null
}

export type PurchaseDetails = {
  id: string
  type: OperationType
  client_id: string | null
  client_name: string | null
  operation_items: Array<{
    product_id: string
    price: number
    position: number
    measurements: Array<{
      container_type_id: string | null
      custom_container_weight: number | null
      custom_container_name: string | null
      container_count: number
      gross_weight: number
      position: number
      additional_tares: Array<{
        container_type_id: string | null
        custom_container_weight: number | null
        custom_container_name: string | null
        container_count: number
        position: number
      }>
    }>
  }>
}

export type HistoryOperationRow = {
  id: string
  client_id: string | null
  shift_id: string | null
  type: OperationType
  created_at: string
  updated_at: string
  client_name: string | null
  client: { name: string; phone: string | null } | null
  shift: {
    id: string
    opened_at: string
    closed_at: string | null
    is_edited: boolean
  } | null
  operation_items: Array<{
    price: number
    product: { name: string } | null
    measurements: Array<{
      gross_weight: number
      container_count: number
      custom_container_weight: number | null
      custom_container_name: string | null
      container_type: { name: string; weight: number } | null
      additional_tares: Array<{
        container_count: number
        custom_container_weight: number | null
        custom_container_name: string | null
        container_type: { name: string; weight: number } | null
      }>
    }>
  }>
  is_edited: boolean
}

export class OperationsRepository {
  private historyCache = new Map<string, HistoryOperationRow[]>()
  private historyRequests = new Map<string, Promise<HistoryOperationRow[]>>()
  private historyGeneration = 0

  private historyKey(from: Date, toExclusive: Date) {
    return `${from.toISOString()}:${toExclusive.toISOString()}`
  }

  getCachedHistory(from: Date, toExclusive: Date): HistoryOperationRow[] | null {
    return this.historyCache.get(this.historyKey(from, toExclusive)) ?? null
  }

  private invalidateHistory() {
    this.historyGeneration += 1
    this.historyCache.clear()
    this.historyRequests.clear()
  }

  async getAll(): Promise<Operation[]> {
    const { data, error } = await supabase.from('operations').select('*')

    if (error) {
      throw error
    }

    return data
  }

  async getById(id: string): Promise<Operation | null> {
    const { data, error } = await supabase
      .from('operations')
      .select('*')
      .eq('id', id)
      .maybeSingle()

    if (error) {
      throw error
    }

    return data
  }

  async create(input: OperationInsert): Promise<Operation> {
    const { data, error } = await supabase
      .from('operations')
      .insert(input)
      .select()
      .single()

    if (error) {
      throw error
    }

    return data
  }

  async createPurchase(input: CreatePurchaseInput, outsideShift = false): Promise<Operation> {
    return this.saveOperation(null, input, outsideShift)
  }

  async getPurchaseDetails(id: string): Promise<PurchaseDetails> {
    const { data, error } = await supabase
      .from('operations')
      .select(
        'id,type,client_id,client_name,operation_items(product_id,price,position,measurements(container_type_id,custom_container_weight,custom_container_name,container_count,gross_weight,position,additional_tares:measurement_tares(container_type_id,custom_container_weight,custom_container_name,container_count,position)))',
      )
      .eq('id', id)
      .single()

    if (error) {
      throw error
    }

    return data as PurchaseDetails
  }

  async updatePurchase(id: string, input: CreatePurchaseInput): Promise<Operation> {
    return this.saveOperation(id, input, false)
  }

  async getHistory(from: Date, toExclusive: Date): Promise<HistoryOperationRow[]> {
    const key = this.historyKey(from, toExclusive)
    const cached = this.historyCache.get(key)
    if (cached) return cached
    const pending = this.historyRequests.get(key)
    if (pending) return pending
    const generation = this.historyGeneration
    const request = Promise.resolve(supabase
      .from('operations')
      .select(
        'id,client_id,shift_id,type,created_at,updated_at,client_name,is_edited,client:clients(name,phone),shift:shifts(id,opened_at,closed_at,is_edited),operation_items(price,product:products(name),measurements(gross_weight,container_count,custom_container_weight,custom_container_name,container_type:container_types(name,weight),additional_tares:measurement_tares(container_count,custom_container_weight,custom_container_name,container_type:container_types(name,weight))))',
      )
      .gte('created_at', from.toISOString())
      .lt('created_at', toExclusive.toISOString())
      .order('created_at', { ascending: false }))
      .then(({ data, error }) => {
        if (error) throw error
        const rows = data as unknown as HistoryOperationRow[]
        if (this.historyGeneration === generation) this.historyCache.set(key, rows)
        return rows
      })
      .finally(() => {
        if (this.historyRequests.get(key) === request) this.historyRequests.delete(key)
      })
    this.historyRequests.set(key, request)
    return request
  }

  async linkClient(operationId: string, clientId: string): Promise<Operation> {
    const { data, error } = await supabase.rpc('link_operation_client', {
      p_operation_id: operationId,
      p_client_id: clientId,
    })
    if (error) throw error
    this.invalidateHistory()
    shiftsRepository.invalidateDashboard(data.shift_id)
    return data as Operation
  }

  private async saveOperation(
    operationId: string | null,
    input: CreatePurchaseInput,
    outsideShift: boolean,
  ): Promise<Operation> {
    const payload: SaveOperationPayload = {
      operation_id: operationId,
      ...input,
    }
    const { data, error } = await supabase.rpc('save_operation', {
      p_payload: payload as unknown as Json,
      p_outside_shift: outsideShift,
    })

    if (error) {
      throw error
    }

    this.invalidateHistory()
    shiftsRepository.invalidateDashboard(data.shift_id)
    if (!operationId) {
      void activityRepository.track(input.type === 'Purchase' ? 'purchase_saved' : 'sale_saved')
    }
    return data as Operation
  }

  async update(id: string, input: OperationUpdate): Promise<Operation> {
    const { data, error } = await supabase
      .from('operations')
      .update(input)
      .eq('id', id)
      .select()
      .single()

    if (error) {
      throw error
    }

    return data
  }

  async delete(id: string): Promise<string | null> {
    const { data, error: operationError } = await supabase
      .from('operations')
      .delete()
      .eq('id', id)
      .select('shift_id')
      .maybeSingle()

    if (operationError) {
      throw operationError
    }
    this.invalidateHistory()
    shiftsRepository.invalidateDashboard(data?.shift_id)
    return data?.shift_id ?? null
  }
}

export const operationsRepository = new OperationsRepository()
