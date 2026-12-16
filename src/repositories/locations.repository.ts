import { supabase } from '../lib/supabase'
import type { Location } from '../types/location'

const normalizedName = (name: string) => name.trim().toLocaleLowerCase('ru-RU')

class LocationsRepository {
  private allCache: Location[] | null = null
  private allRequest: Promise<Location[]> | null = null

  getCachedAll(): Location[] | null {
    return this.allCache
  }

  async getAll(): Promise<Location[]> {
    if (this.allCache) return this.allCache
    if (this.allRequest) return this.allRequest
    const request = Promise.resolve(supabase.from('locations').select('*').order('name')).then(({ data, error }) => {
      if (error) throw error
      this.allCache = data
      return data
    }).finally(() => { this.allRequest = null })
    this.allRequest = request
    return request
  }

  async createOrGet(name: string): Promise<Location> {
    const trimmedName = name.trim()
    const existing = (await this.getAll()).find((location) => normalizedName(location.name) === normalizedName(trimmedName))
    if (existing) return existing
    const { data, error } = await supabase.from('locations').insert({ name: trimmedName }).select().single()
    if (!error) {
      this.allCache = this.allCache ? [...this.allCache, data].sort((left, right) => left.name.localeCompare(right.name, 'ru')) : null
      return data
    }
    if (error.code === '23505') {
      this.allCache = null
      const concurrent = (await this.getAll()).find((location) => normalizedName(location.name) === normalizedName(trimmedName))
      if (concurrent) return concurrent
    }
    throw error
  }
}

export const locationsRepository = new LocationsRepository()
