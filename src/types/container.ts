import type { Enums, Tables, TablesInsert, TablesUpdate } from '../lib/database.types'

export type ContainerType = Tables<'container_types'>
export type ContainerTypeInsert = Omit<TablesInsert<'container_types'>, 'owner_id'>
export type ContainerTypeUpdate = Omit<TablesUpdate<'container_types'>, 'owner_id'>
export type ContainerOwner = Enums<'container_owner'>
export type ContainerDirection = Enums<'container_direction'>
