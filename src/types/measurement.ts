import type { Tables, TablesInsert, TablesUpdate } from '../lib/database.types'

export type Measurement = Tables<'measurements'>
export type MeasurementInsert = TablesInsert<'measurements'>
export type MeasurementUpdate = TablesUpdate<'measurements'>
