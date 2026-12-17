import { describe, expect, test } from 'bun:test'
import uFuzzy from '@leeoniya/ufuzzy'
import { searchTools, TOOL_SEARCH_CONFIG } from './tool-search'
import toolsData from '@/data/tools.json'
import type { Tool, ToolsData } from '@/types/tool'

const data = toolsData as ToolsData

type Field = keyof typeof TOOL_SEARCH_CONFIG.fields
const FIELDS = Object.keys(TOOL_SEARCH_CONFIG.fields) as Field[]

const valuesOf = (tool: Tool, field: Field): string[] => {
    const value = tool[field]
    return Array.isArray(value) ? value : value ? [value] : []
}

const idsOf = (query: string) => searchTools(data.tools, query).map((tool) => tool.id)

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

describe('searchTools on the real data', () => {
    test('"own token" finds GitHub Radar (end of its description)', () => {
        expect(idsOf('own token')).toContain('github-radar')
    })

    const phraseCases = data.tools.flatMap((tool) =>
        FIELDS.flatMap((field) =>
            valuesOf(tool, field).flatMap((value) => {
                const phrase = lastThreeWords(value)
                return phrase ? [[tool.id, field, phrase] as const] : []
            })
        )
    )

    test('the phrase cases cover many tools and fields', () => {
        expect(phraseCases.length).toBeGreaterThanOrEqual(100)
    })

    test.each(phraseCases)(
        'the tool %p is found by the last words of its %s: %p',
        (id, _, phrase) => {
            expect(idsOf(phrase)).toContain(id)
        }
    )
})

/**
 * The search of release 3.18.0, before the position penalty got a limit.
 * It is the reference for the order of results when every match starts early.
 */
const legacyMatcher = new uFuzzy({
    interIns: 50,
    intraMode: 1,
    intraIns: 1,
    interSplit: '[^a-zA-Z0-9]+',
    intraSplit: '[a-zA-Z][0-9]|[0-9][a-zA-Z]|[a-z][A-Z]'
})

const legacySubsequenceScore = (text: string, query: string): number => {
    let score = 10
    let queryIndex = 0
    let lastMatchIndex = -1
    let consecutiveBonus = 0
    for (let i = 0; i < text.length && queryIndex < query.length; i++) {
        if (text[i] === query[queryIndex]) {
            if (lastMatchIndex === i - 1) consecutiveBonus += 5
            if (i === 0 && queryIndex === 0) score += 20
            lastMatchIndex = i
            queryIndex++
        }
    }
    if (queryIndex < query.length) return 0
    return score + consecutiveBonus + (query.length / text.length) * 20
}

/** Ids in the order of the old score, and the latest start of a match in any field */
const legacySearch = (rawQuery: string): { ids: string[]; latestStart: number } => {
    const query = rawQuery.trim().toLowerCase()
    let latestStart = 0
    const scored: { id: string; score: number }[] = []
    for (const tool of data.tools) {
        let bestScore = 0
        for (const field of FIELDS) {
            const weight = TOOL_SEARCH_CONFIG.fields[field].weight
            for (const value of valuesOf(tool, field)) {
                const text = value.toLowerCase()
                const haystack = [text]
                const idxs = legacyMatcher.filter(haystack, query)
                let score = 0
                if (idxs && idxs.length > 0) {
                    const start = legacyMatcher.info(idxs, haystack, query).start[0] ?? 0
                    latestStart = Math.max(latestStart, start)
                    score = weight * 100 + (start === 0 ? 50 : -start * 2)
                    score += (query.length / text.length) * 30
                    if (text === query) score += 200
                    else if (text.includes(query)) score += 100
                } else {
                    const subScore = legacySubsequenceScore(text, query)
                    if (subScore > 0) score = weight * 50 + subScore
                }
                bestScore = Math.max(bestScore, score)
            }
        }
        if (bestScore > 0) scored.push({ id: tool.id, score: bestScore })
    }
    scored.sort((a, b) => b.score - a.score)
    return { ids: scored.map((result) => result.id), latestStart }
}

describe('searchTools keeps the order of early matches', () => {
    // Real queries whose matches all start in the first 50 characters of their field
    const EARLY_QUERIES = [
        'kanban',
        'rust',
        'cli',
        'music',
        'guide',
        'tracker',
        'trudvang',
        'vite',
        'utilities',
        'platforms',
        'publications',
        'video tools',
        'open source',
        'free resources',
        'cli tools',
        'dashboard',
        'prompt',
        'dataview',
        'podcast',
        'plan de tables',
        'admx',
        'replicate',
        'remarkable',
        'time machine',
        'transcriber',
        'expander',
        'whatsapp',
        'reddit',
        'clarity',
        'premiere'
    ]

    const early = EARLY_QUERIES.filter((query) => legacySearch(query).latestStart < 50)

    test('most of the queries still match early only (the data can change)', () => {
        expect(EARLY_QUERIES).toHaveLength(30)
        expect(early.length).toBeGreaterThanOrEqual(25)
    })

    test.each(early)('the query %p lists the same tools in the same order', (query) => {
        const { ids } = legacySearch(query)
        expect(ids.length).toBeGreaterThan(0)
        expect(idsOf(query)).toEqual(ids)
    })
})
