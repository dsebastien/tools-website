/**
 * Search logic of the command palette.
 *
 * Pure functions: they build plain item descriptors and the flat list of rows
 * (group headers and items) that the palette renders.
 */

import { fuzzySearch, type FuzzySearchConfig } from '@/lib/fuzzy-search'
import type { Tool } from '@/types/tool'

export type PaletteViewMode = 'grid' | 'list'

interface PaletteItemBase {
    id: string
    title: string
    subtitle: string
}

export interface ToolPaletteItem extends PaletteItemBase {
    type: 'tool'
    tool: Tool
}

export interface ActionPaletteItem extends PaletteItemBase {
    type: 'action'
    viewMode: PaletteViewMode
}

export interface CategoryPaletteItem extends PaletteItemBase {
    type: 'category'
    category: string
}

export type PaletteItem = ToolPaletteItem | ActionPaletteItem | CategoryPaletteItem

export interface PaletteHeaderRow {
    kind: 'header'
    id: string
    label: string
    /** True for the first header of the list */
    isFirst: boolean
}

export interface PaletteItemRow {
    kind: 'item'
    item: PaletteItem
    /** Index of the item among all items, used for the selection */
    itemIndex: number
}

export type PaletteRow = PaletteHeaderRow | PaletteItemRow

export interface PaletteResults {
    /** Items in display order */
    items: PaletteItem[]
    /** Headers and items in display order */
    rows: PaletteRow[]
    /** Row index of each item, by item index */
    rowIndexByItemIndex: number[]
}

const ACTION_ITEMS: ActionPaletteItem[] = [
    {
        id: 'action-grid',
        type: 'action',
        title: 'Switch to Grid View',
        subtitle: 'Display tools in a grid layout',
        viewMode: 'grid'
    },
    {
        id: 'action-list',
        type: 'action',
        title: 'Switch to List View',
        subtitle: 'Display tools in a list layout',
        viewMode: 'list'
    }
]

const toolItemsCache = new WeakMap<readonly Tool[], ToolPaletteItem[]>()

/** Built once for a tools array, then reused: a tool keeps the same item object */
const getToolItems = (tools: readonly Tool[]): ToolPaletteItem[] => {
    let items = toolItemsCache.get(tools)
    if (!items) {
        items = tools.map((tool) => ({
            id: `tool-${tool.id}`,
            type: 'tool',
            title: tool.name,
            subtitle: tool.description,
            tool
        }))
        toolItemsCache.set(tools, items)
    }
    return items
}

const categoryItemsCache = new WeakMap<readonly string[], CategoryPaletteItem[]>()

const getCategoryItems = (categories: readonly string[]): CategoryPaletteItem[] => {
    let items = categoryItemsCache.get(categories)
    if (!items) {
        items = categories.map((category) => ({
            id: `category-${category}`,
            type: 'category',
            title: `Filter: ${category}`,
            subtitle: `Show only ${category === 'All' ? 'all tools' : `${category} tools`}`,
            category
        }))
        categoryItemsCache.set(categories, items)
    }
    return items
}

type PaletteSearchField = 'title' | 'subtitle' | 'labels' | 'technologies'

/** Fields and weights of the fuzzy search, weighted by importance */
const PALETTE_SEARCH_CONFIG: FuzzySearchConfig<PaletteSearchField> = {
    fields: {
        title: { weight: 5 },
        subtitle: { weight: 3 },
        labels: { weight: 2 },
        technologies: { weight: 2 }
    }
}

const getFieldValue = (item: PaletteItem, field: PaletteSearchField): string | string[] | null => {
    switch (field) {
        case 'title':
            return item.title
        case 'subtitle':
            return item.subtitle
        case 'labels':
            return item.type === 'tool' ? item.tool.labels : null
        case 'technologies':
            return item.type === 'tool' ? item.tool.technologies : null
    }
}

const search = <T extends PaletteItem>(items: T[], query: string): T[] =>
    fuzzySearch(items, query, PALETTE_SEARCH_CONFIG, getFieldValue)

/**
 * Rank of a matched tool for a lower-cased query.
 * 0: exact title, 1: title starts with the query, 2: title contains it, 3: any other match.
 */
const rankTool = (item: ToolPaletteItem, query: string): number => {
    const title = item.title.toLowerCase()
    if (title === query) return 0
    if (title.startsWith(query)) return 1
    if (title.includes(query)) return 2
    return 3
}

const RANK_COUNT = 4

/** Tools that match the query: by rank, and by fuzzy search score inside a rank */
const matchTools = (tools: readonly Tool[], query: string): ToolPaletteItem[] => {
    const buckets: ToolPaletteItem[][] = Array.from({ length: RANK_COUNT }, () => [])
    for (const item of search(getToolItems(tools), query)) {
        buckets[rankTool(item, query)]!.push(item)
    }
    return buckets.flat()
}

const appendGroup = (
    results: PaletteResults,
    slug: string,
    label: string,
    items: readonly PaletteItem[]
) => {
    if (items.length === 0) return
    results.rows.push({
        kind: 'header',
        // The id is used in the DOM (aria-labelledby): no spaces
        id: `header-${slug}`,
        label,
        isFirst: results.rows.length === 0
    })
    for (const item of items) {
        const itemIndex = results.items.length
        results.rowIndexByItemIndex.push(results.rows.length)
        results.items.push(item)
        results.rows.push({ kind: 'item', item, itemIndex })
    }
}

/**
 * Build the items and rows of the palette for a query.
 * An empty or blank query lists every tool, the actions and the category filters.
 * A query keeps the commands that the fuzzy search matches (tool name, description,
 * labels and technologies; title and subtitle of the actions and category filters).
 */
export function buildPaletteResults(
    query: string,
    tools: readonly Tool[],
    categories: readonly string[]
): PaletteResults {
    const results: PaletteResults = { items: [], rows: [], rowIndexByItemIndex: [] }
    const lowerQuery = query.trim().toLowerCase()
    const categoryItems = getCategoryItems(categories)

    if (!lowerQuery) {
        appendGroup(results, 'tools', 'Tools', getToolItems(tools))
        appendGroup(results, 'actions', 'Actions', ACTION_ITEMS)
        appendGroup(results, 'categories', 'Filter by Category', categoryItems)
        return results
    }

    appendGroup(results, 'tools', 'Tools', matchTools(tools, lowerQuery))
    appendGroup(results, 'actions', 'Actions', search(ACTION_ITEMS, lowerQuery))
    appendGroup(results, 'categories', 'Filter by Category', search(categoryItems, lowerQuery))
    return results
}
