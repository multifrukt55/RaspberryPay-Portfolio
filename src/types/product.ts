import type { Tables, TablesInsert, TablesUpdate } from '../lib/database.types'

export type Product = Tables<'products'>
export type ProductInsert = Omit<TablesInsert<'products'>, 'owner_id'>
export type ProductUpdate = Omit<TablesUpdate<'products'>, 'owner_id'>
