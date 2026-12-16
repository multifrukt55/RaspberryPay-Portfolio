import type { Enums, Tables, TablesInsert, TablesUpdate } from '../lib/database.types'

export type Operation = Tables<'operations'>
export type OperationInsert = Omit<TablesInsert<'operations'>, 'owner_id' | 'shift_id'>
export type OperationUpdate = Omit<TablesUpdate<'operations'>, 'owner_id' | 'shift_id'>
export type OperationType = Enums<'operation_type'>
