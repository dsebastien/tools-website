import { describe, expect, test } from 'bun:test'
import { fuzzySearch, simpleFuzzySearch, type FuzzySearchConfig } from './fuzzy-search'

interface Item {
    name: string
    description: string
}

const CONFIG: FuzzySearchConfig<'name' | 'description'> = {
    fields: { name: { weight: 5 }, description: { weight: 3 } }
}

const ITEMS: Item[] = [
    { name: 'Obsidian Starter Kit', description: 'A vault to start' },
    { name: 'Delta', description: 'Quick notes about animals' },
    { name: 'Gamma', description: 'Write quick notes' }
]

const names = (query: string, fuzzyFields?: readonly ('name' | 'description')[]) =>
    fuzzySearch(ITEMS, query, CONFIG, (item, field) => item[field], { fuzzyFields }).map(
        (item) => item.name
    )

describe('fuzzySearch', () => {
    test('by default every field matches letters in order', () => {
        expect(names('obsk')).toEqual(['Obsidian Starter Kit'])
        expect(names('qna')).toContain('Delta')
    })

    test('fuzzyFields limits the loose match to the named fields', () => {
        expect(names('obsk', ['name'])).toEqual(['Obsidian Starter Kit'])
        expect(names('qna', ['name'])).toEqual([])
        expect(new Set(names('quick notes', ['name']))).toEqual(new Set(['Delta', 'Gamma']))
    })

    test('an empty fuzzyFields list needs a substring in every field', () => {
        expect(names('obsk', [])).toEqual([])
        expect(names('starter', [])).toEqual(['Obsidian Starter Kit'])
    })
})

describe('fuzzySearch and the position of a match', () => {
    /** Number of filler words in each text */
    const FILLER_WORDS = 400

    /** A text of fixed length with "own token" at the given start (a multiple of 3) */
    const textWithMatchAt = (start: number): string => {
        const before = 'zz '.repeat(start / 3)
        const after = ' zz'.repeat(FILLER_WORDS - start / 3)
        return `${before}own token${after}`
    }

    test.each([402, 900])('a match that starts at %p still matches', (start) => {
        const text = textWithMatchAt(start)
        expect(text.indexOf('own token')).toBe(start)
        expect(simpleFuzzySearch([text], 'own token', (item) => item)).toEqual([text])
    })

    test.each([
        [9, 39],
        [39, 60],
        [60, 120],
        [120, 261],
        [261, 402]
    ])('a match at %p ranks above the same match at %p', (early, late) => {
        const items = [
            { name: 'Late', description: textWithMatchAt(late) },
            { name: 'Early', description: textWithMatchAt(early) }
        ]
        expect(items[0]!.description).toHaveLength(items[1]!.description.length)
        for (const fuzzyFields of [undefined, [] as const]) {
            const result = fuzzySearch(items, 'own token', CONFIG, (item, field) => item[field], {
                fuzzyFields
            }).map((item) => item.name)
            expect(result).toEqual(['Early', 'Late'])
        }
    })

    test('a near miss counts only where a penalty with no limit keeps it above 0', () => {
        const nearMissAt = (start: number) => textWithMatchAt(start).replace('token', 'toxen')
        const search = (text: string) => simpleFuzzySearch([text], 'own token', (item) => item)
        expect(search(nearMissAt(9))).toHaveLength(1)
        expect(search(nearMissAt(402))).toEqual([])
        // The same field with the real query still matches
        expect(search(textWithMatchAt(402))).toHaveLength(1)
    })

    test('a late match stays above a match in a field of lower weight that does not start it (same field length)', () => {
        type Field = 'primary' | 'secondary'
        const config: FuzzySearchConfig<Field> = {
            fields: { primary: { weight: 3 }, secondary: { weight: 2 } }
        }
        const idsFor = (secondaryStart: number) =>
            fuzzySearch(
                [
                    { id: 'secondary', primary: 'zz', secondary: textWithMatchAt(secondaryStart) },
                    { id: 'primary', primary: textWithMatchAt(300), secondary: 'zz' }
                ],
                'own token',
                config,
                (item, field) => item[field]
            ).map((item) => item.id)
        expect(idsFor(3)).toEqual(['primary', 'secondary'])
        // At the start of its field the lower field gets 50 more points and ranks first
        expect(idsFor(0)).toEqual(['secondary', 'primary'])
    })
})
