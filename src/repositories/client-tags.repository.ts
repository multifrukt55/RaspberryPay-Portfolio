import { supabase } from '../lib/supabase'
import type { ClientTag, ClientTagsData } from '../types/client-tag'

const normalizedName = (name: string) => name.trim().toLocaleLowerCase('ru-RU')

export class ClientTagsRepository {
  private dataCache: ClientTagsData | null = null
  private dataRequest: Promise<ClientTagsData> | null = null

  getCachedData(): ClientTagsData | null {
    return this.dataCache
  }

  async getData(): Promise<ClientTagsData> {
    if (this.dataCache) return this.dataCache
    if (this.dataRequest) return this.dataRequest
    this.dataRequest = Promise.all([
      supabase.from('client_tags').select('*').order('sort_order').order('name'),
      supabase.from('client_tag_links').select('*'),
    ]).then(([tagsResult, linksResult]) => {
      const error = tagsResult.error ?? linksResult.error
      if (error) throw error
      this.dataCache = { tags: tagsResult.data ?? [], links: linksResult.data ?? [] }
      return this.dataCache
    }).finally(() => { this.dataRequest = null })
    return this.dataRequest
  }

  async createOrGet(name: string): Promise<ClientTag> {
    const trimmedName = name.trim()
    const currentTags = (await this.getData()).tags
    const existing = currentTags.find(
      (tag) => normalizedName(tag.name) === normalizedName(trimmedName),
    )
    if (existing) return existing

    const { data, error } = await supabase
      .from('client_tags')
      .insert({ name: trimmedName, sort_order: currentTags.reduce((minimum, tag) => Math.min(minimum, tag.sort_order), 0) - 1 })
      .select()
      .single()
    if (!error) {
      this.dataCache = null
      return data
    }
    if (error.code === '23505') {
      this.dataCache = null
      const createdByAnotherRequest = (await this.getData()).tags.find(
        (tag) => normalizedName(tag.name) === normalizedName(trimmedName),
      )
      if (createdByAnotherRequest) return createdByAnotherRequest
    }
    throw error
  }

  async rename(id: string, name: string): Promise<ClientTag> {
    const trimmedName = name.trim()
    const duplicate = (await this.getData()).tags.find(
      (tag) => tag.id !== id && normalizedName(tag.name) === normalizedName(trimmedName),
    )
    if (!trimmedName || duplicate) throw new Error('TAG_NAME_CONFLICT')
    const { data, error } = await supabase
      .from('client_tags')
      .update({ name: trimmedName })
      .eq('id', id)
      .select()
      .single()
    if (error) throw error
    this.dataCache = null
    return data
  }

  async delete(id: string): Promise<void> {
    const { error } = await supabase.from('client_tags').delete().eq('id', id)
    if (error) throw error
    this.dataCache = null
  }

  async setColor(id: string, colorKey: string): Promise<ClientTag> {
    const { data, error } = await supabase.from('client_tags').update({ color_key: colorKey }).eq('id', id).select().single()
    if (error) throw error
    this.dataCache = null
    return data
  }

  async reorder(tags: ClientTag[]): Promise<void> {
    for (const [sortOrder, tag] of tags.entries()) {
      const { error } = await supabase.from('client_tags').update({ sort_order: sortOrder }).eq('id', tag.id)
      if (error) throw error
    }
    this.dataCache = null
  }

  async setForClient(clientId: string, tagIds: string[]): Promise<void> {
    const { data: current, error: currentError } = await supabase
      .from('client_tag_links')
      .select('tag_id')
      .eq('client_id', clientId)
    if (currentError) throw currentError

    const next = new Set(tagIds)
    const currentIds = new Set((current ?? []).map((link) => link.tag_id))
    const removed = [...currentIds].filter((id) => !next.has(id))
    const added = [...next].filter((id) => !currentIds.has(id))

    if (removed.length > 0) {
      const { error } = await supabase
        .from('client_tag_links')
        .delete()
        .eq('client_id', clientId)
        .in('tag_id', removed)
      if (error) throw error
    }
    if (added.length > 0) {
      const { error } = await supabase
        .from('client_tag_links')
        .insert(added.map((tagId) => ({ client_id: clientId, tag_id: tagId })))
      if (error) throw error
    }
    if (removed.length > 0 || added.length > 0) this.dataCache = null
  }
}

export const clientTagsRepository = new ClientTagsRepository()
