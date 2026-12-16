import type { Tables, TablesInsert, TablesUpdate } from '../lib/database.types'

export type Client = Tables<'clients'>
export type ClientInsert = Omit<TablesInsert<'clients'>, 'owner_id'>
export type ClientUpdate = Omit<TablesUpdate<'clients'>, 'owner_id'>
