import { describe, expect, test } from 'bun:test'
import { fuzzySearch, type FuzzySearchConfig } from './fuzzy-search'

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
