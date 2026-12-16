import type { Tables } from '../lib/database.types'

export type ClientTag = Tables<'client_tags'>
export type ClientTagLink = Tables<'client_tag_links'>
export type ClientTagsData = {
  tags: ClientTag[]
  links: ClientTagLink[]
}

export const mapClientTags = ({ tags, links }: ClientTagsData) => {
  const tagsById = new Map(tags.map((tag) => [tag.id, tag]))
  const result = links.reduce<Record<string, ClientTag[]>>((result, link) => {
    const tag = tagsById.get(link.tag_id)
    if (tag && !tag.archived) (result[link.client_id] ??= []).push(tag)
    return result
  }, {})
  Object.values(result).forEach((clientTags) => clientTags.sort(
    (left, right) => left.sort_order - right.sort_order || left.name.localeCompare(right.name, 'ru-RU'),
  ))
  return result
}
