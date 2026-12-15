// Model catalogs: one fetch per provider, each mapped through that provider's
// own guidance translator (providers/guidance.ts), then the hand-written
// exceptions. The list is the provider's authority for what exists; guidance
// is what it (or models.dev, for OpenAI) says about each model.

import { errorMessage } from './providers/shapes'
import {
  applyExceptions,
  catalogModelFromAnthropic,
  catalogModelFromCustom,
  catalogModelFromOpenAI,
  catalogModelFromOpenRouter,
  nonChatModel,
  openRouterHidden,
} from './providers/guidance'
import type { CatalogModel, ProviderPreset } from './types'

type JsonRecord = Record<string, unknown>

export function modelListHeaders(preset: ProviderPreset, apiKey: string): Record<string, string> {
  const headers: Record<string, string> = { ...preset.headers }
  if (apiKey) {
    if (preset.auth.kind === 'bearer') headers.Authorization = `Bearer ${apiKey}`
    else if (preset.auth.header) headers[preset.auth.header] = apiKey
  }
  return headers
}

export function parseCatalog(preset: ProviderPreset, json: unknown): CatalogModel[] {
  const rows = Array.isArray((json as JsonRecord | null)?.data) ? ((json as JsonRecord).data as JsonRecord[]) : []
  const out: CatalogModel[] = []
  const seen = new Set<string>()
  for (const entry of rows) {
    let model: CatalogModel | null
    if (preset.id === 'openrouter') {
      const id = String(entry.id ?? '')
      if (openRouterHidden(id)) continue
      model = catalogModelFromOpenRouter(entry)
    } else if (preset.id === 'anthropic') model = catalogModelFromAnthropic(entry)
    else if (preset.id === 'openai') model = catalogModelFromOpenAI(entry)
    else model = catalogModelFromCustom(entry)
    if (!model || nonChatModel(model.id) || seen.has(model.id)) continue
    seen.add(model.id)
    out.push(applyExceptions(preset.id, model))
  }
  out.sort((a, b) => a.id.localeCompare(b.id))
  return out
}

/** The model-list URL. OpenRouter narrows server-side to text output from
 * endpoints that serve Chat Completions; the id filter in guidance.ts still
 * catches the chat-served classifiers and media models it keeps. */
export function modelsUrl(preset: ProviderPreset, baseUrl: string): string {
  const query = new URLSearchParams()
  if (preset.id === 'openrouter') {
    query.set('output_modalities', 'text')
    query.set('endpoints', '/api/v1/chat/completions')
  }
  if (preset.id === 'anthropic') query.set('limit', '1000')
  const qs = query.toString()
  return `${baseUrl}${preset.modelsPath}${qs ? `?${qs}` : ''}`
}

export async function fetchCatalog(preset: ProviderPreset, baseUrl: string, apiKey: string): Promise<CatalogModel[]> {
  const res = await fetch(modelsUrl(preset, baseUrl), { method: 'GET', headers: modelListHeaders(preset, apiKey) })
  const raw = await res.text()
  let json: unknown = null
  try { json = raw ? JSON.parse(raw) : null } catch { /* keep raw for the error */ }
  if (!res.ok) throw new Error(`HTTP ${res.status} — ${errorMessage(json) ?? raw.slice(0, 200)}`)
  return parseCatalog(preset, json)
}

/** OpenRouter's ZDR-capable model ids (`/api/v1/endpoints/zdr`). */
export async function fetchZdrModels(baseUrl: string): Promise<Set<string>> {
  const res = await fetch(`${baseUrl}/api/v1/endpoints/zdr`)
  const raw = await res.text()
  let json: unknown = null
  try { json = raw ? JSON.parse(raw) : null } catch { /* keep raw */ }
  if (!res.ok) throw new Error(`HTTP ${res.status} — ${errorMessage(json) ?? raw.slice(0, 200)}`)
  const rows = Array.isArray((json as JsonRecord | null)?.data) ? ((json as JsonRecord).data as JsonRecord[]) : []
  return new Set(rows.map(row => String(row.model_id ?? '')).filter(Boolean))
}
