import { describe, expect, test } from 'bun:test'
import { buildPaletteResults, type PaletteResults } from './command-palette-search'
import { fuzzySearch } from './fuzzy-search'
import toolsData from '@/data/tools.json'
import type { Tool, ToolsData } from '@/types/tool'

const makeTool = (
    id: string,
    name: string,
    extra: Partial<Pick<Tool, 'description' | 'labels' | 'technologies'>> = {}
): Tool => ({
    id,
    name,
    description: extra.description ?? `Description of ${name}`,
    labels: extra.labels ?? [],
    category: 'Utilities',
    url: `https://example.com/${id}`,
    free: true,
    technologies: extra.technologies ?? [],
    featured: false,
    status: 'active'
})

const CATEGORIES = ['All', 'Obsidian', 'CLI Tools']

const titlesOf = (results: PaletteResults) => results.items.map((item) => item.title)

const rowsOf = (results: PaletteResults) =>
    results.rows.map((row) =>
        row.kind === 'header'
            ? `# ${row.label}${row.isFirst ? ' (first)' : ''}`
            : `${row.itemIndex} ${row.item.title}`
    )

describe('buildPaletteResults with an empty query', () => {
    const tools = [makeTool('b', 'Beta'), makeTool('a', 'Alpha')]

    test('lists every tool in input order, then the actions, then the category filters', () => {
        expect(titlesOf(buildPaletteResults('', tools, CATEGORIES))).toEqual([
            'Beta',
            'Alpha',
            'Switch to Grid View',
            'Switch to List View',
            'Filter: All',
            'Filter: Obsidian',
            'Filter: CLI Tools'
        ])
    })

    test('a blank query is the same as an empty query', () => {
        expect(titlesOf(buildPaletteResults('   ', tools, CATEGORIES))).toEqual(
            titlesOf(buildPaletteResults('', tools, CATEGORIES))
        )
    })

    test('rows are group headers followed by their items, with the item index', () => {
        const results = buildPaletteResults('', tools, ['All'])
        expect(rowsOf(results)).toEqual([
            '# Tools (first)',
            '0 Beta',
            '1 Alpha',
            '# Actions',
            '2 Switch to Grid View',
            '3 Switch to List View',
            '# Filter by Category',
            '4 Filter: All'
        ])
        expect(results.rowIndexByItemIndex).toEqual([1, 2, 4, 5, 7])
    })

    test('items carry what their command needs', () => {
        const results = buildPaletteResults('', tools, ['All', 'Obsidian'])
        expect(results.items[0]).toMatchObject({
            id: 'tool-b',
            type: 'tool',
            title: 'Beta',
            subtitle: 'Description of Beta',
            tool: tools[0]
        })
        expect(results.items[2]).toMatchObject({
            id: 'action-grid',
            type: 'action',
            viewMode: 'grid'
        })
        expect(results.items[3]).toMatchObject({
            id: 'action-list',
            type: 'action',
            viewMode: 'list'
        })
        expect(results.items[4]).toMatchObject({
            id: 'category-All',
            type: 'category',
            category: 'All',
            subtitle: 'Show only all tools'
        })
        expect(results.items[5]).toMatchObject({ subtitle: 'Show only Obsidian tools' })
    })

    test('no tools and no categories still lists the actions', () => {
        expect(rowsOf(buildPaletteResults('', [], []))).toEqual([
            '# Actions (first)',
            '0 Switch to Grid View',
            '1 Switch to List View'
        ])
    })
})

describe('buildPaletteResults with a query', () => {
    test('matches tools on name, description, labels and technologies, case-insensitive', () => {
        const tools = [
            makeTool('a', 'Journal Bases'),
            makeTool('b', 'Voice', { description: 'Talk to your notes' }),
            makeTool('c', 'Tracker', { labels: ['habits'] }),
            makeTool('d', 'Renderer', { technologies: ['Rust'] }),
            makeTool('e', 'Unrelated')
        ]
        const names = (query: string) =>
            buildPaletteResults(query, tools, [])
                .items.filter((item) => item.type === 'tool')
                .map((item) => item.title)

        expect(names('JOURNAL')).toEqual(['Journal Bases'])
        expect(names('your notes')).toEqual(['Voice'])
        expect(names('Habits')).toEqual(['Tracker'])
        expect(names('rust')).toEqual(['Renderer'])
        expect(names('zzzz')).toEqual([])
    })

    test('orders tools: exact title, title prefix, title substring, then other fields', () => {
        const tools = [
            makeTool('label-hit', 'Alpha', { labels: ['notes'] }),
            makeTool('contains-1', 'Daily Notes Helper'),
            makeTool('prefix-1', 'Notes Sync'),
            makeTool('exact', 'Notes'),
            makeTool('contains-2', 'My Notes'),
            makeTool('description-hit', 'Beta', { description: 'Keeps your notes tidy' }),
            makeTool('prefix-2', 'Notes Graph')
        ]
        // Inside a rank, the fuzzy search score keeps its order
        const titles = titlesOf(buildPaletteResults('notes', tools, []))
        expect(titles[0]).toBe('Notes')
        expect(new Set(titles.slice(1, 3))).toEqual(new Set(['Notes Sync', 'Notes Graph']))
        expect(new Set(titles.slice(3, 5))).toEqual(new Set(['Daily Notes Helper', 'My Notes']))
        expect(new Set(titles.slice(5))).toEqual(new Set(['Alpha', 'Beta']))
    })

    test('header ids have no spaces, so they are valid DOM ids', () => {
        const tools = [makeTool('notes', 'Notes')]
        for (const query of ['', 'notes', 'filter', 'switch']) {
            const headers = buildPaletteResults(query, tools, ['All', 'Obsidian']).rows.filter(
                (row) => row.kind === 'header'
            )
            for (const header of headers) {
                expect(header.id).toMatch(/^[\w-]+$/)
            }
        }
        const ids = buildPaletteResults('', tools, ['All'])
            .rows.filter((row) => row.kind === 'header')
            .map((row) => row.id)
        expect(ids).toEqual(['header-tools', 'header-actions', 'header-categories'])
    })
    test('an exact title match ignores case and surrounding spaces', () => {
        const tools = [makeTool('sync', 'Notes Sync'), makeTool('notes', 'Notes')]
        expect(titlesOf(buildPaletteResults('  NOTES ', tools, []))).toEqual([
            'Notes',
            'Notes Sync'
        ])
    })

    test('filters actions and categories; a better title match lists its group first', () => {
        const tools = [makeTool('grid', 'Grid Maker')]
        // Title prefix (tool) before title substring (action)
        expect(titlesOf(buildPaletteResults('grid', tools, CATEGORIES))).toEqual([
            'Grid Maker',
            'Switch to Grid View'
        ])
        expect(titlesOf(buildPaletteResults('obsidian', [], CATEGORIES))).toEqual([
            'Filter: Obsidian'
        ])
    })

    test('a query that matches only categories starts with the category header', () => {
        const results = buildPaletteResults('cli tools', [makeTool('x', 'Xylophone')], CATEGORIES)
        expect(results.rows[0]).toMatchObject({
            kind: 'header',
            label: 'Filter by Category',
            isFirst: true
        })
        expect(titlesOf(results)).toContain('Filter: CLI Tools')
        expect(results.rowIndexByItemIndex[0]).toBe(1)
    })

    test('a typed action comes before tools that only match in another field', () => {
        const tools = [
            // Scattered words and letters: no match any more
            makeTool('scattered', 'Checklists', { description: 'Switch notes to a checklist' }),
            // A real substring of the description: still a match, after the action
            makeTool('substring', 'Layout Kit', { description: 'Lets you switch to list mode' })
        ]
        const results = buildPaletteResults('switch to list', tools, CATEGORIES)
        expect(rowsOf(results)).toEqual([
            '# Actions (first)',
            '0 Switch to List View',
            '# Tools',
            '1 Layout Kit'
        ])
        expect(results.items[0]).toMatchObject({ type: 'action', viewMode: 'list' })
        expect(results.rowIndexByItemIndex).toEqual([1, 3])
    })

    test('the title still matches letters in order', () => {
        const tools = [makeTool('osk', 'Obsidian Starter Kit'), makeTool('x', 'Xylophone')]
        expect(titlesOf(buildPaletteResults('obsk', tools, []))).toEqual(['Obsidian Starter Kit'])
    })

    test('letters in order in a description, label or technology are no match', () => {
        const tools = [
            makeTool('d', 'Delta', { description: 'Quick notes about animals' }),
            makeTool('l', 'Lambda', { labels: ['quick-notes-archive'] }),
            makeTool('t', 'Tau', { technologies: ['QuickNoteAPI'] })
        ]
        expect(titlesOf(buildPaletteResults('qna', tools, []))).toEqual([])
        // The same fields still match on a substring
        expect(new Set(titlesOf(buildPaletteResults('quick', tools, [])))).toEqual(
            new Set(['Delta', 'Lambda', 'Tau'])
        )
    })

    test('a substring of a tool title lists that tool first', () => {
        const tools = [
            makeTool('other', 'Note Tools', { description: 'A starter for your notes' }),
            makeTool('osk', 'Obsidian Starter Kit')
        ]
        const results = buildPaletteResults('starter', tools, ['All', 'Starter Packs'])
        expect(titlesOf(results)[0]).toBe('Obsidian Starter Kit')
    })

    test('"filter" and a category name lists that category filter first', () => {
        const tools = [
            makeTool('f', 'Filter Box', { description: 'Filter obsidian notes and cli tools' })
        ]
        expect(titlesOf(buildPaletteResults('filter obsidian', tools, CATEGORIES))[0]).toBe(
            'Filter: Obsidian'
        )
        expect(titlesOf(buildPaletteResults('filter cli', tools, CATEGORIES))[0]).toBe(
            'Filter: CLI Tools'
        )
        expect(titlesOf(buildPaletteResults('Filter: CLI Tools', tools, CATEGORIES))[0]).toBe(
            'Filter: CLI Tools'
        )
    })

    test('with an equal best match the groups keep the order tools, actions, categories', () => {
        const tools = [makeTool('p', 'Preview')]
        // Title substring in each group
        expect(rowsOf(buildPaletteResults('view', tools, ['Overview']))).toEqual([
            '# Tools (first)',
            '0 Preview',
            '# Actions',
            '1 Switch to Grid View',
            '2 Switch to List View',
            '# Filter by Category',
            '3 Filter: Overview'
        ])
    })

    test('actions and category filters are ordered by rank inside their group', () => {
        // "Filter: Notes" is an exact title, "Filter: Notes Tools" a title prefix
        const results = buildPaletteResults('filter: notes', [], ['Notes Tools', 'Notes'])
        expect(titlesOf(results)).toEqual(['Filter: Notes', 'Filter: Notes Tools'])
    })

    test('no match gives no rows', () => {
        const results = buildPaletteResults('qqqqqq', [makeTool('x', 'Xylophone')], ['All'])
        expect(results.rows).toEqual([])
        expect(results.items).toEqual([])
        expect(results.rowIndexByItemIndex).toEqual([])
    })

    test('the same tool gives the same item object for two queries', () => {
        const tools = [makeTool('flow', 'Flow')]
        const first = buildPaletteResults('fl', tools, [])
        const second = buildPaletteResults('flo', tools, [])
        expect(first.items[0]).toBe(second.items[0]!)
        expect(buildPaletteResults('', tools, []).items[0]).toBe(first.items[0]!)
    })

    test('new tool or category arrays give new items', () => {
        const tools = [makeTool('flow', 'Flow')]
        expect(buildPaletteResults('', tools, []).items[0]).not.toBe(
            buildPaletteResults('', [...tools], []).items[0]
        )
        const categories = ['All']
        expect(buildPaletteResults('', [], categories).items[2]).not.toBe(
            buildPaletteResults('', [], [...categories]).items[2]
        )
    })
})

describe('buildPaletteResults on the real data', () => {
    const data = toolsData as ToolsData

    // The match rule before the fix: one fuzzy search over all commands
    type OldCommand = { id: string; title: string; subtitle: string; tool?: Tool }
    const oldCommands: OldCommand[] = [
        ...data.tools.map((tool) => ({
            id: `tool-${tool.id}`,
            title: tool.name,
            subtitle: tool.description,
            tool
        })),
        {
            id: 'action-grid',
            title: 'Switch to Grid View',
            subtitle: 'Display tools in a grid layout'
        },
        {
            id: 'action-list',
            title: 'Switch to List View',
            subtitle: 'Display tools in a list layout'
        },
        ...data.categories.map((category) => ({
            id: `category-${category}`,
            title: `Filter: ${category}`,
            subtitle: `Show only ${category === 'All' ? 'all tools' : `${category} tools`}`
        }))
    ]
    type OldField = 'title' | 'subtitle' | 'labels' | 'technologies'
    const oldFieldValues = (cmd: OldCommand, field: OldField): string | string[] | null => {
        switch (field) {
            case 'title':
                return cmd.title
            case 'subtitle':
                return cmd.subtitle
            case 'labels':
                return cmd.tool?.labels ?? null
            case 'technologies':
                return cmd.tool?.technologies ?? null
        }
    }
    const oldMatchIds = (query: string): string[] =>
        fuzzySearch(
            oldCommands,
            query,
            {
                fields: {
                    title: { weight: 5 },
                    subtitle: { weight: 3 },
                    labels: { weight: 2 },
                    technologies: { weight: 2 }
                }
            },
            oldFieldValues
        ).map((cmd) => cmd.id)

    /** Commands that the fuzzy search matches on their title alone (typos, letters in order) */
    const titleMatchIds = (query: string): Set<string> =>
        new Set(
            fuzzySearch(oldCommands, query, { fields: { title: { weight: 1 } } }, (cmd) =>
                oldFieldValues(cmd, 'title')
            ).map((cmd) => cmd.id)
        )

    /** Commands with the query as a real substring of a field */
    const substringMatchIds = (query: string): Set<string> => {
        const lower = query.trim().toLowerCase()
        const fields: OldField[] = ['title', 'subtitle', 'labels', 'technologies']
        return new Set(
            oldCommands
                .filter((cmd) =>
                    fields.some((field) => {
                        const value = oldFieldValues(cmd, field)
                        const values = Array.isArray(value) ? value : value ? [value] : []
                        return values.some((v) => v.toLowerCase().includes(lower))
                    })
                )
                .map((cmd) => cmd.id)
        )
    }

    const QUERIES = [
        'a',
        'o',
        'obs',
        'obsk',
        'Obsidian',
        'voice',
        'knowii',
        'journal',
        'grid',
        'list',
        'filter',
        'cli',
        'react',
        'typescript',
        'rust',
        'ai tools',
        'plan de',
        'zzzzzz',
        'notes',
        'kanban',
        'switch to list',
        'switch to grid',
        'filter obsidian',
        'filter ai',
        'starter kit',
        'template',
        'obsidain'
    ]

    test('the empty query lists every tool, both actions and every category', () => {
        const results = buildPaletteResults('', data.tools, data.categories)
        expect(results.items.map((item) => item.id)).toEqual(oldCommands.map((cmd) => cmd.id))
    })

    test.each(QUERIES)(
        'the query %p matches a substring of any field, or the title alone',
        (query) => {
            const ids = buildPaletteResults(query, data.tools, data.categories).items.map(
                (item) => item.id
            )
            const old = new Set(oldMatchIds(query))
            const substring = substringMatchIds(query)
            const title = titleMatchIds(query)
            // Every match was a match before, on a substring or on the title
            for (const id of ids) {
                expect(old.has(id)).toBe(true)
                expect(substring.has(id) || title.has(id)).toBe(true)
            }
            // Every substring or title match of the old search is still a match
            const kept = new Set(ids)
            for (const id of old) {
                if (substring.has(id) || title.has(id)) expect(kept.has(id)).toBe(true)
            }
        }
    )

    test('an apostrophe in a title does not weaken its rank', () => {
        const tools = [makeTool('guide', "Free Beginner's Guide to Obsidian")]
        for (const query of ['beginners guide', "beginner's guide"]) {
            const results = buildPaletteResults(query, tools, ['Beginners Guide'])
            expect(results.items[0]?.title).toBe("Free Beginner's Guide to Obsidian")
        }
    })

    test('"switch to list" lists the action first, so Enter runs it', () => {
        const results = buildPaletteResults('switch to list', data.tools, data.categories)
        expect(results.items[0]?.id).toBe('action-list')
        expect(results.rows[0]).toMatchObject({ kind: 'header', label: 'Actions', isFirst: true })
    })

    test('"obsk" still finds the Obsidian Starter Kit', () => {
        const ids = buildPaletteResults('obsk', data.tools, data.categories).items.map(
            (item) => item.id
        )
        expect(ids).toContain('tool-obsidian-starter-kit')
    })

    test('"own token" finds GitHub Radar (end of its description)', () => {
        const ids = buildPaletteResults('own token', data.tools, data.categories).items.map(
            (item) => item.id
        )
        expect(ids).toContain('tool-github-radar')
    })

    /**
     * The last three words of a text as a phrase, without the final full stop.
     * Null for a text of fewer than three words, or when a word holds a character
     * that the search splits on (anything but a letter or a digit).
     */
    const lastThreeWords = (text: string): string | null => {
        const words = text
            .trim()
            .replace(/[.!?]+$/, '')
            .split(' ')
        if (words.length < 3) return null
        const phrase = words.slice(-3)
        if (phrase.some((word) => !/^[a-zA-Z0-9]+$/.test(word))) return null
        return phrase.join(' ')
    }

    const phraseCases = data.tools.flatMap((tool) =>
        [[tool.name], [tool.description], tool.labels, tool.technologies].flatMap((values) =>
            values.flatMap((value) => {
                const phrase = lastThreeWords(value)
                return phrase ? [[tool.id, phrase] as const] : []
            })
        )
    )

    test('the phrase cases cover many tools and fields', () => {
        expect(phraseCases.length).toBeGreaterThanOrEqual(100)
    })

    test.each(phraseCases)(
        'the tool %p is found by the last words of a field: %p',
        (id, phrase) => {
            const ids = buildPaletteResults(phrase, data.tools, data.categories).items.map(
                (item) => item.id
            )
            expect(ids).toContain(`tool-${id}`)
        }
    )

    test.each(data.tools.map((tool) => [tool.name, tool.id] as const))(
        'the title %p lists its tool first',
        (name, id) => {
            const results = buildPaletteResults(name, data.tools, data.categories)
            expect(results.items[0]?.id).toBe(`tool-${id}`)
        }
    )

    test.each([
        ['starter kit', 'obsidian-starter-kit'],
        ['journal base', 'obsidian-journal-base'],
        ['life track', 'obsidian-life-tracker']
    ])('the title substring %p lists its tool first', (query, id) => {
        const results = buildPaletteResults(query, data.tools, data.categories)
        expect(results.items[0]?.id).toBe(`tool-${id}`)
    })

    test.each(data.categories)('"filter %s" lists that category filter first', (category) => {
        const results = buildPaletteResults(`filter ${category}`, data.tools, data.categories)
        expect(results.items[0]?.id).toBe(`category-${category}`)
    })

    test.each(QUERIES)('rows and item indexes are consistent for %p', (query) => {
        const results = buildPaletteResults(query, data.tools, data.categories)
        const headers = results.rows.filter((row) => row.kind === 'header').length
        expect(results.rows.length).toBe(results.items.length + headers)
        expect(results.rowIndexByItemIndex).toHaveLength(results.items.length)
        results.rowIndexByItemIndex.forEach((rowIndex, itemIndex) => {
            const row = results.rows[rowIndex]
            expect(row?.kind).toBe('item')
            if (row?.kind === 'item') {
                expect(row.itemIndex).toBe(itemIndex)
                expect(row.item).toBe(results.items[itemIndex]!)
            }
        })
    })
})
