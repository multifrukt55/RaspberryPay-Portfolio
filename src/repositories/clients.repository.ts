import { supabase } from '../lib/supabase'
import type { Client, ClientInsert, ClientUpdate } from '../types/client'
import { activityRepository } from './activity.repository'

export class ClientHasRelatedDataError extends Error {}

export class ClientsRepository {
  private allCache: Client[] | null = null
  private allRequest: Promise<Client[]> | null = null

  getCachedAll(): Client[] | null {
    return this.allCache
  }

  async getAll(): Promise<Client[]> {
    if (this.allCache) return this.allCache
    if (this.allRequest) return this.allRequest
    const request = Promise.resolve(supabase.from('clients').select('*')).then(({ data, error }) => {
      if (error) throw error
      this.allCache = data
      return data
    }).finally(() => { this.allRequest = null })
    this.allRequest = request
    return request
  }

  async getById(id: string): Promise<Client | null> {
    const { data, error } = await supabase
      .from('clients')
      .select('*')
      .eq('id', id)
      .maybeSingle()

    if (error) {
      throw error
    }

    if (data && this.allCache) {
      this.allCache = this.allCache.some((client) => client.id === data.id)
        ? this.allCache.map((client) => client.id === data.id ? data : client)
        : [data, ...this.allCache]
    }
    return data
  }

  async create(input: ClientInsert): Promise<Client> {
    const { data, error } = await supabase.from('clients').insert(input).select().single()

    if (error) {
      throw error
    }

    this.allCache = this.allCache ? [data, ...this.allCache] : null
    void activityRepository.track('client_created')
    return data
  }

  async update(id: string, input: ClientUpdate): Promise<Client> {
    const { data, error } = await supabase
      .from('clients')
      .update(input)
      .eq('id', id)
      .select()
      .single()

    if (error) {
      throw error
    }

    this.allCache = this.allCache?.map((client) => client.id === id ? data : client) ?? null
    return data
  }

  async delete(id: string): Promise<void> {
    if (await this.hasRelatedData(id)) {
      throw new ClientHasRelatedDataError()
    }

    const { error } = await supabase.from('clients').delete().eq('id', id)

    if (error) {
      if (error.code === '23503') {
        throw new ClientHasRelatedDataError()
      }
      throw error
    }
    this.allCache = this.allCache?.filter((client) => client.id !== id) ?? null
  }

  async getIdsWithRelatedData(ids: string[]): Promise<Set<string>> {
    if (ids.length === 0) return new Set()

    const [operations, moneyDebts, containerDebts] = await Promise.all([
      supabase.from('operations').select('client_id').in('client_id', ids),
      supabase.from('client_money_debts').select('client_id').in('client_id', ids),
      supabase.from('client_container_debts').select('client_id').in('client_id', ids),
    ])

    const error = operations.error ?? moneyDebts.error ?? containerDebts.error
    if (error) throw error

    return new Set([
      ...(operations.data ?? []).map((row) => row.client_id).filter((id): id is string => Boolean(id)),
      ...(moneyDebts.data ?? []).map((row) => row.client_id),
      ...(containerDebts.data ?? []).map((row) => row.client_id),
    ])
  }

  async hasRelatedData(id: string): Promise<boolean> {
    return (await this.getIdsWithRelatedData([id])).has(id)
  }
}

export const clientsRepository = new ClientsRepository()
