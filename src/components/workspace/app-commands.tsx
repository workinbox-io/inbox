/**
 * One ⌘K for every app. The palette lives in AppSearch (the apps) and AppShell (admin console, staff); the open app adds its own
 * group(s) on top with `useAppCommands` (Chat: channels and people, Calendar: actions and a quick event from the typed
 * text). Islands share this module on a page, so a plain store is enough.
 */
import * as React from "react"
import type { CommandPaletteGroup } from "@/components/ui/command-palette"
import { KIND_LABEL, MentionIcon, mentionSubtitle, useMentionLookup } from "@/components/workspace/mentions"
import { navigatePanel } from "@/lib/panel-history"
import { refHref, type Mentionable } from "@/lib/mentions"

export interface AppCommandSource {
  /** Groups shown above Navigate/Actions; `query` is what's typed, for items made from it. */
  groups: (query: string) => CommandPaletteGroup[]
  placeholder?: string
}

const OPEN_EVENT = "app:open-search"
let current: AppCommandSource | null = null
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((l) => l())

/** Opens the shared palette (rail buttons, "Jump to…", a header button). */
export const openCommandPalette = () => window.dispatchEvent(new Event(OPEN_EVENT))

/** Calls `open` whenever something asks for the palette. */
export function useOpenCommandPalette(open: () => void) {
  React.useEffect(() => {
    window.addEventListener(OPEN_EVENT, open)
    return () => window.removeEventListener(OPEN_EVENT, open)
  }, [open])
}

/** The open app's commands, while it is mounted. Always reads the latest `source`, so no memoizing needed. */
export function useAppCommands(source: AppCommandSource) {
  const ref = React.useRef(source)
  ref.current = source
  React.useEffect(() => {
    const entry: AppCommandSource = {
      groups: (q) => ref.current.groups(q),
      get placeholder() {
        return ref.current.placeholder
      },
    }
    current = entry
    emit()
    return () => {
      if (current === entry) current = null
      emit()
    }
  }, [])
}

/**
 * The ⌘K palettes in the marketing site's look (Navy): square, hairlines, a soft lifted shadow, tinted square icon
 * tiles, the accent on the active row. Passed as `className` so the template's `components/ui` stays as it is.
 */
export const PALETTE_LOOK = [
  "rounded-none border-border shadow-[0_1px_2px_rgba(20,25,60,.06),0_24px_60px_-20px_rgba(20,25,60,.35)]",
  "**:data-[slot=command-input-wrapper]:h-12 **:data-[slot=command-input-wrapper]:px-4",
  "[&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:pt-2 [&_[cmdk-group-heading]]:pb-1",
  "**:data-[slot=command-separator]:mx-0",
  // `!`: CommandDialog's own `[&_[cmdk-item]]:py-3` would win otherwise.
  "**:data-[slot=command-item]:rounded-none **:data-[slot=command-item]:px-3 **:data-[slot=command-item]:py-1! **:data-[slot=command-item]:gap-2.5!",
  "[&_[data-slot=command-item]>span:first-child:not(:last-child)]:size-6",
  "**:data-[slot=command-item]:data-[selected=true]:bg-primary/8 **:data-[slot=command-item]:data-[selected=true]:shadow-[inset_2px_0_0_var(--primary)]",
  // The icon tile: no border, square, tinted with the accent.
  "[&_[data-slot=command-item]>span:first-child:not(:last-child)]:rounded-none [&_[data-slot=command-item]>span:first-child:not(:last-child)]:border-0",
  "[&_[data-slot=command-item]>span:first-child:not(:last-child)]:bg-primary/10 [&_[data-slot=command-item]>span:first-child:not(:last-child)]:text-primary",
  "[&_[data-slot=command-item]>span:first-child:not(:last-child)_svg]:text-primary",
  "**:data-[slot=command-footer]:bg-transparent **:data-[slot=command-footer]:px-4",
  "**:data-[slot=command-kbd]:rounded-none **:data-[slot=command-kbd]:shadow-none",
].join(" ")

/** Results from every app (the @ picker's search), grouped by kind. People are left out: they have no page to open. */
function everythingGroups(results: Mentionable[]): CommandPaletteGroup[] {
  const labels = KIND_LABEL()
  const byKind = new Map<string, CommandPaletteGroup>()
  for (const m of results) {
    const kind = m.kind
    if (kind === "person") continue
    let group = byKind.get(m.kind)
    if (!group) byKind.set(m.kind, (group = { heading: labels[m.kind], items: [] }))
    group.items.push({
      id: `${m.kind}:${m.id}`,
      label: m.title,
      description: mentionSubtitle(m),
      icon: <MentionIcon item={m} size={18} />,
      // The server already matched it (a contact by e-mail, say); don't let the palette's fuzzy filter drop it.
      alwaysShow: true,
      onSelect: () => navigatePanel(refHref({ kind, id: m.id, title: m.title })),
    })
  }
  return [...byKind.values()]
}

/**
 * For the palettes: the app's groups (made from the typed text), the shared ones, then results from every app. The
 * results arrive a moment after typing, so they go last: above, they would push the row the arrow keys are on down.
 */
export function usePaletteGroups(shared: CommandPaletteGroup[], open: boolean) {
  const source = React.useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => current,
    () => null,
  )
  const [query, setQuery] = React.useState("")
  React.useEffect(() => {
    if (!open) setQuery("")
  }, [open])
  const { results, loading } = useMentionLookup(open && query.trim().length >= 2 ? query.trim() : null)
  const own = open && source ? source.groups(query).filter((g) => g.items.length) : []
  const groups = open ? [...own, ...shared, ...everythingGroups(results)] : shared
  return { groups, onQueryChange: setQuery, placeholder: source?.placeholder, loading: open && loading }
}
