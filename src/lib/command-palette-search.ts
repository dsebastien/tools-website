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

/**
 * Only the title matches loosely (typos, letters in order, such as "obsk" for
 * "Obsidian Starter Kit"). On a long field such as a description, letters in order
 * match almost any short query, so the other fields need a real substring.
 */
const FUZZY_FIELDS: readonly PaletteSearchField[] = ['title']

const search = <T extends PaletteItem>(items: T[], query: string): T[] =>
    fuzzySearch(items, query, PALETTE_SEARCH_CONFIG, getFieldValue, { fuzzyFields: FUZZY_FIELDS })

const rankText = (title: string, query: string): number => {
    if (title === query) return 0
    if (title.startsWith(query)) return 1
    if (title.includes(query)) return 2
    return 3
}

/** Lower case, no apostrophes, with each run of spaces and punctuation as one space */
const normalize = (text: string): string =>
    text
        .toLowerCase()
        .replace(/['\u2019]/g, '')
        .replace(/[^\p{L}\p{N}]+/gu, ' ')
        .trim()

/**
 * Rank of a matched item for a lower-cased query.
 * 0: exact title, 1: title starts with the query, 2: title contains it, 3: any other match.
 * Spaces and punctuation are also compared loosely, so "filter obsidian" is the exact
 * title "Filter: Obsidian".
 */
const rankItem = (item: PaletteItem, query: string): number => {
    const rank = rankText(item.title.toLowerCase(), query)
    const normalizedQuery = normalize(query)
    if (rank === 0 || !normalizedQuery) return rank
    return Math.min(rank, rankText(normalize(item.title), normalizedQuery))
}

const RANK_COUNT = 4

interface RankedGroup {
    slug: string
    label: string
    items: PaletteItem[]
    /** Best rank of the items; RANK_COUNT for an empty group */
    bestRank: number
}

/** Items that match the query: by rank, and by fuzzy search score inside a rank */
const matchGroup = (
    slug: string,
    label: string,
    items: PaletteItem[],
    query: string
): RankedGroup => {
    const buckets: PaletteItem[][] = Array.from({ length: RANK_COUNT }, () => [])
    for (const item of search(items, query)) {
        buckets[rankItem(item, query)]!.push(item)
    }
    const bestRank = buckets.findIndex((bucket) => bucket.length > 0)
    return {
        slug,
        label,
        items: buckets.flat(),
        bestRank: bestRank === -1 ? RANK_COUNT : bestRank
    }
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
 * Only the title matches loosely; the other fields need the query as a substring.
 * Inside a group the items are ordered by rank, then by fuzzy search score. The groups
 * are ordered by the best rank of their items; with an equal best rank the order is
 * tools, actions, category filters. So the first item, which Enter runs, is the best match.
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

    const groups = [
        matchGroup('tools', 'Tools', getToolItems(tools), lowerQuery),
        matchGroup('actions', 'Actions', ACTION_ITEMS, lowerQuery),
        matchGroup('categories', 'Filter by Category', categoryItems, lowerQuery)
    ]
    // A stable sort: an equal best rank keeps the order above
    groups.sort((a, b) => a.bestRank - b.bestRank)
    for (const group of groups) {
        appendGroup(results, group.slug, group.label, group.items)
    }
    return results
}
