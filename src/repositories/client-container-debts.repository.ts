import { supabase } from '../lib/supabase'
import type { Tables } from '../lib/database.types'

export type ClientContainerDebt = Tables<'client_container_debts'>

export type ClientContainerDebtInput = {
  container_type_id: string
  side: 'return' | 'receive'
  quantity: number
}

export class ClientContainerDebtsRepository {
  async getForClient(clientId: string): Promise<ClientContainerDebt[]> {
    const { data, error } = await supabase
      .from('client_container_debts')
      .select('*')
      .eq('client_id', clientId)

    if (error) {
      throw error
    }

    return data
  }

  async save(clientId: string, input: ClientContainerDebtInput, id?: string): Promise<void> {
    if (input.quantity <= 0) {
      if (id) await this.delete(id)
      return
    }

    const current = await this.getForClient(clientId)
    const matching = current.find(
      (debt) =>
        debt.container_type_id === input.container_type_id && debt.side === input.side,
    )
    const targetId = matching?.id ?? id
    const values = { ...input, updated_at: new Date().toISOString() }

    if (targetId) {
      const { error } = await supabase
        .from('client_container_debts')
        .update(values)
        .eq('id', targetId)
      if (error) throw error

      if (id && targetId !== id) await this.delete(id)
      return
    }

    const { error } = await supabase
      .from('client_container_debts')
      .insert({ client_id: clientId, ...values })
    if (error) throw error
  }

  async delete(id: string): Promise<void> {
    const { error } = await supabase.from('client_container_debts').delete().eq('id', id)
    if (error) throw error
  }
}

export const clientContainerDebtsRepository = new ClientContainerDebtsRepository()
