import { supabase } from '../lib/supabase'
import type { Product, ProductInsert, ProductUpdate } from '../types/product'

export class ProductInUseError extends Error {}

export class ProductsRepository {
  async getAll(): Promise<Product[]> {
    const { data, error } = await supabase
      .from('products')
      .select('*')
      .not('owner_id', 'is', null)
      .eq('archived', false)
      .order('name')

    if (error) {
      throw error
    }

    return data
  }

  async getById(id: string): Promise<Product | null> {
    const { data, error } = await supabase
      .from('products')
      .select('*')
      .eq('id', id)
      .maybeSingle()

    if (error) {
      throw error
    }

    return data
  }

  async create(input: ProductInsert): Promise<Product> {
    const { data, error } = await supabase.from('products').insert(input).select().single()

    if (error) {
      throw error
    }

    return data
  }

  async update(id: string, input: ProductUpdate): Promise<Product> {
    const { data, error } = await supabase
      .from('products')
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
    const { data, error } = await supabase.from('products').delete().eq('id', id).select('id')

    if (error?.code === '23503') throw new ProductInUseError('PRODUCT_IN_USE')
    if (error) {
      throw error
    }
    if (!data?.length) throw new Error('PRODUCT_NOT_FOUND')
  }
}

export const productsRepository = new ProductsRepository()
