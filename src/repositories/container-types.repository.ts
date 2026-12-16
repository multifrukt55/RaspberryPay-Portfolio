import { supabase } from '../lib/supabase'
import type {
  ContainerType,
  ContainerTypeInsert,
  ContainerTypeUpdate,
} from '../types/container'

export class ContainerTypesRepository {
  async getAll(): Promise<ContainerType[]> {
    const { data, error } = await supabase
      .from('container_types')
      .select('*')
      .not('owner_id', 'is', null)
      .eq('archived', false)
      .order('name')

    if (error) {
      throw error
    }

    return data
  }

  async getById(id: string): Promise<ContainerType | null> {
    const { data, error } = await supabase
      .from('container_types')
      .select('*')
      .eq('id', id)
      .maybeSingle()

    if (error) {
      throw error
    }

    return data
  }

  async create(input: ContainerTypeInsert): Promise<ContainerType> {
    const { data, error } = await supabase
      .from('container_types')
      .insert(input)
      .select()
      .single()

    if (error) {
      throw error
    }

    return data
  }

  async update(id: string, input: ContainerTypeUpdate): Promise<ContainerType> {
    const { data, error } = await supabase
      .from('container_types')
      .update(input)
      .eq('id', id)
      .select()
      .single()

    if (error) {
      throw error
    }

    return data
  }

  async delete(id: string): Promise<void> {
    const { error } = await supabase
      .from('container_types')
      .update({ archived: true })
      .eq('id', id)

    if (error) {
      throw error
    }
  }
}

export const containerTypesRepository = new ContainerTypesRepository()
