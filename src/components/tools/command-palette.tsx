import { useState, useEffect, useEffectEvent, useRef, useMemo, useCallback, memo } from 'react'
import {
    FaSearch,
    FaExternalLinkAlt,
    FaTh,
    FaList,
    FaFilter,
    FaTimes,
    FaKeyboard
} from 'react-icons/fa'
import { cn } from '@/lib/utils'
import {
    buildPaletteResults,
    type PaletteHeaderRow,
    type PaletteItem,
    type PaletteItemRow,
    type PaletteRow,
    type PaletteViewMode
} from '@/lib/command-palette-search'
import ToolIcon from '@/components/tools/tool-icon'
import type { Tool } from '@/types/tool'

interface CommandPaletteProps {
    isOpen: boolean
    onClose: () => void
    tools: Tool[]
    onShowDetails: (tool: Tool) => void
    onSetViewMode: (mode: PaletteViewMode) => void
    onSetCategory: (category: string) => void
    categories: string[]
}

// Padding of the results area (p-2): a row scrolled into view keeps it
const LIST_PADDING = 8

const LISTBOX_ID = 'command-palette-results'
const getOptionId = (itemIndex: number) => `command-palette-option-${itemIndex}`
const getHeaderId = (headerId: string) => `command-palette-${headerId}`

interface RowGroup {
    header: PaletteHeaderRow
    items: PaletteItemRow[]
}

const groupRows = (rows: readonly PaletteRow[]): RowGroup[] => {
    const groups: RowGroup[] = []
    for (const row of rows) {
        if (row.kind === 'header') groups.push({ header: row, items: [] })
        else groups[groups.length - 1]?.items.push(row)
    }
    return groups
}

/** Scroll the container by the least amount that shows the element */
const scrollElementIntoView = (container: HTMLElement, element: HTMLElement) => {
    const view = container.getBoundingClientRect()
    const rect = element.getBoundingClientRect()
    const top = view.top + LIST_PADDING
    const bottom = view.bottom - LIST_PADDING
    if (rect.top < top) container.scrollTop -= top - rect.top
    else if (rect.bottom > bottom) container.scrollTop += rect.bottom - bottom
}

/**
 * The palette does no work while it is closed: the dialog mounts when it opens,
 * so the query and the selection start fresh on each opening.
 */
const CommandPalette: React.FC<CommandPaletteProps> = (props) => {
    if (!props.isOpen) return null
    return <CommandPaletteDialog {...props} />
}

const CommandPaletteDialog: React.FC<CommandPaletteProps> = ({
    onClose,
    tools,
    onShowDetails,
    onSetViewMode,
    onSetCategory,
    categories
}) => {
    const [query, setQuery] = useState('')
    const [selectedIndexState, setSelectedIndex] = useState(0)
    const inputRef = useRef<HTMLInputElement>(null)
    const scrollRef = useRef<HTMLDivElement>(null)
    const lastPointerRef = useRef<{ x: number; y: number } | null>(null)

    const { rows, items, rowIndexByItemIndex } = useMemo(
        () => buildPaletteResults(query, tools, categories),
        [query, tools, categories]
    )
    const groups = useMemo(() => groupRows(rows), [rows])
    // Keep the selection inside the items, also when the props change while the palette is open
    const selectedIndex = Math.min(selectedIndexState, Math.max(items.length - 1, 0))

    useEffect(() => {
        inputRef.current?.focus()
    }, [])

    const activate = useCallback(
        (item: PaletteItem) => {
            switch (item.type) {
                case 'tool':
                    window.open(item.tool.url, '_blank', 'noopener,noreferrer')
                    break
                case 'action':
                    onSetViewMode(item.viewMode)
                    break
                case 'category':
                    onSetCategory(item.category)
                    break
            }
            onClose()
        },
        [onSetViewMode, onSetCategory, onClose]
    )

    const showDetails = useCallback(
        (tool: Tool) => {
            onShowDetails(tool)
            onClose()
        },
        [onShowDetails, onClose]
    )

    // Select on pointer movement only: rows that scroll under a still pointer
    // must not take the selection from the keyboard
    const handlePointerMove = useCallback((itemIndex: number, x: number, y: number) => {
        const last = lastPointerRef.current
        if (last && last.x === x && last.y === y) return
        lastPointerRef.current = { x, y }
        setSelectedIndex(itemIndex)
    }, [])

    const handleQueryChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        setQuery(e.target.value)
        setSelectedIndex(0)
        if (scrollRef.current) scrollRef.current.scrollTop = 0
    }

    const moveSelection = (next: number, goingUp: boolean) => {
        setSelectedIndex(next)
        const container = scrollRef.current
        const option = document.getElementById(getOptionId(next))
        if (!container || !option) return
        // Going up to the first item of a group also shows the group header
        const previousRow = rows[(rowIndexByItemIndex[next] ?? 0) - 1]
        if (goingUp && previousRow?.kind === 'header') {
            const header = document.getElementById(getHeaderId(previousRow.id))
            if (header) scrollElementIntoView(container, header)
        }
        scrollElementIntoView(container, option)
    }

    // Keyboard navigation. An Effect Event reads the current items and selection,
    // so the document listener below subscribes only once.
    const handleKeyDown = useEffectEvent((e: KeyboardEvent) => {
        // Keys that belong to an open text composition (IME) are not for the palette
        if (e.isComposing || e.keyCode === 229) return
        switch (e.key) {
            case 'ArrowDown':
                e.preventDefault()
                if (selectedIndex < items.length - 1) moveSelection(selectedIndex + 1, false)
                break
            case 'ArrowUp':
                e.preventDefault()
                if (selectedIndex > 0) moveSelection(selectedIndex - 1, true)
                break
            case 'Enter': {
                // Enter on another control (the close button) belongs to that control.
                // Everywhere else, also with the focus on the results, it runs the selection
                if (
                    e.target !== inputRef.current &&
                    e.target instanceof Element &&
                    e.target.closest(
                        'button, a[href], input, textarea, select, summary, [role="button"], [role="link"], [contenteditable="true"]'
                    )
                )
                    break
                e.preventDefault()
                const item = items[selectedIndex]
                if (item) activate(item)
                break
            }
            case 'Escape':
                e.preventDefault()
                onClose()
                break
        }
    })

    useEffect(() => {
        const listener = (e: KeyboardEvent) => handleKeyDown(e)
        document.addEventListener('keydown', listener)
        return () => document.removeEventListener('keydown', listener)
    }, [])

    const handleBackdropClick = (e: React.MouseEvent) => {
        if (e.target === e.currentTarget) {
            onClose()
        }
    }

    return (
        <div
            className='fixed inset-0 z-[100] flex items-start justify-center bg-black/70 pt-[15vh] backdrop-blur-sm'
            onClick={handleBackdropClick}
            role='dialog'
            aria-modal='true'
            aria-label='Command palette'
        >
            <div className='bg-background border-primary/10 w-full max-w-xl overflow-hidden rounded-2xl border shadow-2xl'>
                {/* Search Input */}
                <div className='border-primary/10 flex items-center gap-3 border-b px-4 py-3'>
                    <FaSearch className='text-primary/40 h-5 w-5' />
                    <input
                        ref={inputRef}
                        type='text'
                        value={query}
                        onChange={handleQueryChange}
                        placeholder="Type to search tools, actions, or press 'Esc' to close..."
                        className='placeholder:text-primary/40 flex-1 bg-transparent text-lg outline-none'
                        role='combobox'
                        aria-label='Search tools and commands'
                        aria-autocomplete='list'
                        aria-expanded={rows.length > 0}
                        aria-controls={rows.length > 0 ? LISTBOX_ID : undefined}
                        aria-activedescendant={
                            items.length > 0 ? getOptionId(selectedIndex) : undefined
                        }
                    />
                    <button
                        onClick={onClose}
                        className='text-primary/40 hover:text-primary rounded p-1 transition-colors'
                        aria-label='Close command palette'
                    >
                        <FaTimes className='h-4 w-4' />
                    </button>
                </div>

                {/* Result count for screen readers */}
                <div className='sr-only' aria-live='polite'>
                    {query.trim()
                        ? `${items.length} ${items.length === 1 ? 'result' : 'results'}`
                        : ''}
                </div>

                {/* Results */}
                <div ref={scrollRef} className='max-h-[60vh] overflow-auto p-2'>
                    {rows.length === 0 ? (
                        <div className='text-primary/40 py-8 text-center'>
                            No results found for "{query}"
                        </div>
                    ) : (
                        <div id={LISTBOX_ID} role='listbox' aria-label='Results'>
                            {groups.map(({ header, items: groupItems }) => (
                                <div
                                    key={header.id}
                                    role='group'
                                    aria-labelledby={getHeaderId(header.id)}
                                    className='mb-2'
                                >
                                    <div
                                        id={getHeaderId(header.id)}
                                        aria-hidden='true'
                                        className='text-primary/40 px-3 py-1.5 text-xs font-medium tracking-wider uppercase'
                                    >
                                        {header.label}
                                    </div>
                                    {groupItems.map((row) => (
                                        <CommandItem
                                            key={row.item.id}
                                            item={row.item}
                                            itemIndex={row.itemIndex}
                                            isSelected={selectedIndex === row.itemIndex}
                                            onPointerMove={handlePointerMove}
                                            onActivate={activate}
                                            onShowDetails={showDetails}
                                        />
                                    ))}
                                </div>
                            ))}
                        </div>
                    )}
                </div>

                {/* Footer */}
                <div className='border-primary/10 text-primary/40 flex items-center gap-4 border-t px-4 py-2 text-xs'>
                    <span className='flex items-center gap-1'>
                        <kbd className='border-primary/20 bg-primary/5 rounded border px-1.5 py-0.5'>
                            ↑↓
                        </kbd>
                        Navigate
                    </span>
                    <span className='flex items-center gap-1'>
                        <kbd className='border-primary/20 bg-primary/5 rounded border px-1.5 py-0.5'>
                            Enter
                        </kbd>
                        Select
                    </span>
                    <span className='flex items-center gap-1'>
                        <kbd className='border-primary/20 bg-primary/5 rounded border px-1.5 py-0.5'>
                            Esc
                        </kbd>
                        Close
                    </span>
                </div>
            </div>
        </div>
    )
}

const ItemIcon: React.FC<{ item: PaletteItem }> = ({ item }) => {
    switch (item.type) {
        case 'tool':
            return <ToolIcon icon={item.tool.icon} category={item.tool.category} size='sm' />
        case 'action':
            return item.viewMode === 'grid' ? (
                <FaTh className='text-secondary h-4 w-4' />
            ) : (
                <FaList className='text-secondary h-4 w-4' />
            )
        case 'category':
            return <FaFilter className='text-secondary h-4 w-4' />
    }
}

interface CommandItemProps {
    item: PaletteItem
    itemIndex: number
    isSelected: boolean
    onPointerMove: (itemIndex: number, x: number, y: number) => void
    onActivate: (item: PaletteItem) => void
    onShowDetails: (tool: Tool) => void
}

const CommandItem: React.FC<CommandItemProps> = memo(
    ({ item, itemIndex, isSelected, onPointerMove, onActivate, onShowDetails }) => {
        return (
            <div
                id={getOptionId(itemIndex)}
                className={cn(
                    'group flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2 transition-colors',
                    isSelected ? 'bg-secondary/20' : 'hover:bg-primary/5'
                )}
                onMouseMove={(e) => {
                    // A browser can send a move event with no movement after a scroll
                    if (e.movementX === 0 && e.movementY === 0) return
                    onPointerMove(itemIndex, e.clientX, e.clientY)
                }}
                onClick={() => onActivate(item)}
                role='option'
                aria-selected={isSelected}
            >
                <div className='bg-primary/5 group-hover:bg-secondary/10 flex h-10 w-10 shrink-0 items-center justify-center rounded-lg transition-colors'>
                    <ItemIcon item={item} />
                </div>
                <div className='min-w-0 flex-1'>
                    <div className='truncate font-medium'>{item.title}</div>
                    {item.subtitle && (
                        <div className='text-primary/50 truncate text-sm'>{item.subtitle}</div>
                    )}
                </div>
                {item.type === 'tool' && (
                    <div className='flex shrink-0 items-center gap-2'>
                        <button
                            onClick={(e) => {
                                e.stopPropagation()
                                onShowDetails(item.tool)
                            }}
                            className='text-primary/40 hover:text-secondary rounded p-1.5 transition-colors'
                            title='View details'
                            aria-label={`View details of ${item.title}`}
                            tabIndex={-1}
                        >
                            <FaKeyboard className='h-4 w-4' />
                        </button>
                        <FaExternalLinkAlt className='text-primary/40 h-3 w-3' />
                    </div>
                )}
            </div>
        )
    }
)

CommandItem.displayName = 'CommandItem'

export default CommandPalette
