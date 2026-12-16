import { supabase } from '../lib/supabase'
import type { Tables } from '../lib/database.types'

export type ClientMoneyDebt = Tables<'client_money_debts'>

export type ClientMoneyDebtInput = {
  side: 'me' | 'client'
  amount: number
  comment: string | null
}

export class ClientMoneyDebtsRepository {
  async getForClient(clientId: string): Promise<ClientMoneyDebt[]> {
    const { data, error } = await supabase
      .from('client_money_debts')
      .select('*')
      .eq('client_id', clientId)
      .order('created_at')

    if (error) throw error
    return data
  }

  async save(
    clientId: string,
    input: ClientMoneyDebtInput,
    id?: string,
  ): Promise<void> {
    if (input.amount <= 0) {
      if (id) await this.delete(id)
      return
    }

    const values = { ...input, updated_at: new Date().toISOString() }
    const request = id
      ? supabase.from('client_money_debts').update(values).eq('id', id)
      : supabase.from('client_money_debts').insert({ client_id: clientId, ...values })
    const { error } = await request
    if (error) throw error
  }

  async delete(id: string): Promise<void> {
    const { error } = await supabase.from('client_money_debts').delete().eq('id', id)
    if (error) throw error
  }
}

export const clientMoneyDebtsRepository = new ClientMoneyDebtsRepository()
