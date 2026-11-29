/**
 * The CRM's building blocks, so every view reads the same: one view frame (the kit's list header with title, counts
 * and a toolbar), cards like the settings' (surface, header band, hairlines), label–value grids, a panel title and
 * loading rows. Pipeline, lists, clients, companies, tasks, reports and the detail panels all use these.
 */
import * as React from "react"
import { CalendarDays, Plus } from "lucide-react"
import { UserAvatar } from "@/components/app/user-avatar"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { DatePicker, formatDay } from "@/components/ui/date-time-picker"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { GHOST_FIELD } from "@/components/workspace/ui"
import { t } from "@/lib/i18n/panel"
import { Skeleton } from "@/components/ui/skeleton"
import { ListHeader, ListPane } from "@/components/workspace/list-pane"
import { cn } from "@/lib/utils"

/** A main view: the header (title, subtitle with counts, toolbar on the right) and its body, which scrolls unless `fill`. */
export function CrmView({ title, subtitle, actions, filters, fill, children }: { title: React.ReactNode; subtitle?: React.ReactNode; actions?: React.ReactNode; filters?: React.ReactNode; fill?: boolean; children: React.ReactNode }) {
  return (
    <ListPane label={typeof title === "string" ? title : "CRM"}>
      <ListHeader title={title} subtitle={subtitle ? <span className="hidden @xl:inline">{subtitle}</span> : undefined} actions={actions}>
        {filters ? <div className="flex flex-wrap items-center gap-2">{filters}</div> : null}
      </ListHeader>
      <div className={cn("min-h-0 flex-1", fill ? "flex flex-col overflow-hidden" : "overflow-y-auto")}>{children}</div>
    </ListPane>
  )
}

/** A page of cards inside a view: the same width and gaps everywhere. */
export function CrmPage({ children, narrow }: { children: React.ReactNode; narrow?: boolean }) {
  return <div className={cn("grid w-full gap-4 px-3 pb-6", narrow ? "max-w-3xl" : "max-w-5xl")}>{children}</div>
}

/** A card: header band (icon, title, an action on the right), a hairline, then the content. */
export function SectionCard({ title, icon: Icon, action, children, flush, className }: {
  title?: React.ReactNode
  icon?: React.ComponentType<{ className?: string }>
  action?: React.ReactNode
  children: React.ReactNode
  /** Content without padding (lists that run edge to edge). */
  flush?: boolean
  className?: string
}) {
  return (
    <section className={cn("bg-surface min-w-0 overflow-hidden rounded-2xl", className)}>
      {title ? (
        <header className="border-border/60 flex min-h-11 items-center justify-between gap-2 border-b px-4 py-2">
          <h3 className="flex min-w-0 items-center gap-2 text-sm font-medium">
            {Icon ? <Icon className="text-muted-foreground size-4 shrink-0" /> : null}
            <span className="truncate">{title}</span>
          </h3>
          {action ? <div className="flex shrink-0 items-center gap-1">{action}</div> : null}
        </header>
      ) : null}
      <div className={flush ? undefined : "p-4"}>{children}</div>
    </section>
  )
}

/** Rows that run edge to edge in a flush card, hairlines between them. */
export function CardRows({ children }: { children: React.ReactNode }) {
  return <ul className="divide-border/60 divide-y">{children}</ul>
}

export function CardRow({ children, className }: { children: React.ReactNode; className?: string }) {
  return <li className={cn("flex min-h-11 items-center gap-3 px-4 py-2 text-sm", className)}>{children}</li>
}

/** Label–value pairs. */
export function FieldGrid({ children }: { children: React.ReactNode }) {
  return <div className="grid grid-cols-[7.5rem_minmax(0,1fr)] items-center gap-x-3 gap-y-2 text-sm">{children}</div>
}

export function Field({ label, htmlFor, children }: { label: string; htmlFor?: string; children: React.ReactNode }) {
  return (
    <>
      {htmlFor ? <label htmlFor={htmlFor} className="text-muted-foreground">{label}</label> : <span className="text-muted-foreground">{label}</span>}
      <div className="flex min-w-0 items-center gap-1">{children}</div>
    </>
  )
}

/** The top of a detail panel: avatar or icon, the name (often an input), a status badge and a line under it. */
export function PanelTitle({ leading, title, badge, meta }: { leading?: React.ReactNode; title: React.ReactNode; badge?: { label: string; tone?: "success" | "warning" | "danger" | "secondary" }; meta?: React.ReactNode }) {
  return (
    <div className="flex items-start gap-3">
      {leading ? <div className="shrink-0 pt-0.5">{leading}</div> : null}
      <div className="grid min-w-0 flex-1 gap-1">
        <div className="min-w-0">{title}</div>
        {badge || meta ? (
          <div className="text-muted-foreground flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-xs [overflow-wrap:anywhere]">
            {badge ? <Badge variant={badge.tone ?? "secondary"} className="min-w-0 max-w-full"><span className="truncate">{badge.label}</span></Badge> : null}
            {meta}
          </div>
        ) : null}
      </div>
    </div>
  )
}

/** Placeholder rows while something loads, the shape of the rows that come. */
export function LoadingRows({ rows = 3 }: { rows?: number }) {
  return (
    <div className="grid gap-2" aria-busy="true">
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} className="h-4" style={{ width: `${90 - i * 15}%` }} />
      ))}
    </div>
  )
}

/** A detail panel's body: padded column of cards. */
export function PanelBody({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="grid gap-4 p-4">{children}</div>
    </div>
  )
}

// ---- Properties: Linear-like fields (Collections' record panel), framed only when hovered or focused ----

/** The property list: label with an icon on the left, the editor on the right. */
export function Properties({ children }: { children: React.ReactNode }) {
  return <dl className="grid grid-cols-[minmax(6rem,8.5rem)_minmax(0,1fr)] items-start gap-x-2 gap-y-0.5">{children}</dl>
}

export function Property({ icon: Icon, label, htmlFor, children }: { icon: React.ComponentType<{ className?: string }>; label: string; htmlFor?: string; children: React.ReactNode }) {
  return (
    <>
      <dt className="text-muted-foreground flex h-8 min-w-0 items-center gap-2 text-[13px]">
        <Icon className="size-3.5 shrink-0" />
        {htmlFor ? <label htmlFor={htmlFor} className="truncate">{label}</label> : <span className="truncate">{label}</span>}
      </dt>
      <dd className="flex min-w-0 items-center">{children}</dd>
    </>
  )
}

const empty = (text?: string) => <span className="text-muted-foreground/60">{text ?? t("Empty")}</span>

/** Text saved on blur or Enter, only when it changed; Esc puts the old value back. */
export function TextProperty({ id, value, placeholder, onCommit, className, suffix }: { id?: string; value: string; placeholder?: string; onCommit: (v: string) => void; className?: string; suffix?: React.ReactNode }) {
  const [draft, setDraft] = React.useState(value)
  const ref = React.useRef<HTMLInputElement>(null)
  React.useEffect(() => void (document.activeElement !== ref.current && setDraft(value)), [value])
  return (
    <div className="relative flex w-full items-center">
      <input
        ref={ref}
        id={id}
        value={draft}
        placeholder={placeholder ?? t("Empty")}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => draft.trim() !== value && onCommit(draft.trim())}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur()
          if (e.key === "Escape") (setDraft(value), e.currentTarget.blur(), e.stopPropagation())
        }}
        className={cn(GHOST_FIELD, "placeholder:text-muted-foreground/60", suffix ? "pr-12" : "", className)}
      />
      {suffix ? <span className="text-muted-foreground pointer-events-none absolute right-2 text-xs">{suffix}</span> : null}
    </div>
  )
}

/** Whole numbers (days, %): empty → null. */
export function NumberProperty({ id, value, placeholder, suffix, min = 0, max = 3650, onCommit }: { id?: string; value: number | null; placeholder?: string; suffix?: string; min?: number; max?: number; onCommit: (v: number | null) => void }) {
  return (
    <TextProperty
      id={id}
      value={value == null ? "" : String(value)}
      placeholder={placeholder}
      suffix={suffix}
      className="tabular-nums"
      onCommit={(v) => {
        const n = v === "" ? null : Math.round(Number(v.replace(",", ".")))
        if (n === null || (Number.isFinite(n) && n >= min && n <= max)) onCommit(n)
      }}
    />
  )
}

/** A choice from a short list; `render` draws an option (chips, avatars). */
export function SelectProperty<T extends string>({ id, value, options, onCommit, render, placeholder, allowEmpty }: {
  id?: string
  value: T | null
  options: { value: T; label: string }[]
  onCommit: (v: T | null) => void
  render?: (v: T) => React.ReactNode
  placeholder?: string
  allowEmpty?: boolean
}) {
  const NONE = "__none__"
  return (
    <Select value={value ?? NONE} onValueChange={(v) => onCommit(v === NONE ? null : (v as T))}>
      <SelectTrigger id={id} className={cn(GHOST_FIELD, "justify-start gap-2 [&>svg:last-child]:ml-auto [&>svg:last-child]:opacity-0 hover:[&>svg:last-child]:opacity-60")}>
        {value == null ? empty(placeholder) : render ? render(value) : <SelectValue />}
      </SelectTrigger>
      <SelectContent position="popper" align="start" className="min-w-48">
        {allowEmpty ? <SelectItem value={NONE}><span className="text-muted-foreground">{placeholder ?? t("Empty")}</span></SelectItem> : null}
        {options.map((o) => <SelectItem key={o.value} value={o.value}>{render ? render(o.value) : o.label}</SelectItem>)}
      </SelectContent>
    </Select>
  )
}

/** A person of the org, with their avatar. */
export function PersonProperty({ id, value, people, onCommit, placeholder }: { id?: string; value: string | null; people: { id: string; name: string; email: string }[]; onCommit: (v: string | null) => void; placeholder?: string }) {
  const view = (pid: string) => {
    const p = people.find((x) => x.id === pid)
    return (
      <span className="inline-flex min-w-0 items-center gap-1.5">
        <UserAvatar seed={p?.email ?? pid} size={18} />
        <span className="truncate">{p ? p.name || p.email : t("Former member")}</span>
      </span>
    )
  }
  return <SelectProperty id={id} value={value} options={people.map((p) => ({ value: p.id, label: p.name || p.email }))} onCommit={onCommit} render={view} placeholder={placeholder ?? t("Nobody")} allowEmpty />
}

/** A day (`YYYY-MM-DD`) from the shared date picker, with presets and Clear. */
export function DateProperty({ id, value, onCommit, placeholder }: { id?: string; value: string | null; onCommit: (v: string | null) => void; placeholder?: string }) {
  return (
    <DatePicker value={value ?? undefined} onChange={onCommit} clearable>
      <button type="button" id={id} className={cn(GHOST_FIELD, "flex items-center gap-2 text-left tabular-nums")}>
        {value ? <><CalendarDays className="text-muted-foreground size-3.5" /><span suppressHydrationWarning>{formatDay(value)}</span></> : empty(placeholder)}
      </button>
    </DatePicker>
  )
}

/** A colour chip for choices (stages, statuses). */
export function Chip({ color, children }: { color: string; children: React.ReactNode }) {
  return (
    <span className="inline-flex min-w-0 items-center gap-1.5 truncate">
      <span className="size-2 shrink-0 rounded-full" style={{ background: color }} />
      <span className="truncate">{children}</span>
    </span>
  )
}

/**
 * "+ Add …" at the bottom of a card, opening a small form in place: Enter (or the button) adds, Esc or the cross
 * closes. `children` gets a `close` to call after adding.
 */
export function InlineAdd({ label, children }: { label: string; children: (close: () => void) => React.ReactNode }) {
  const [open, setOpen] = React.useState(false)
  if (!open)
    return (
      <button type="button" onClick={() => setOpen(true)} className="text-muted-foreground hover:text-foreground hover:bg-foreground/[0.03] flex min-h-10 w-full items-center gap-2 px-4 text-left text-[13px]">
        <Plus className="size-3.5" /> {label}
      </button>
    )
  return (
    <div className="bg-foreground/[0.02] border-border/60 border-t p-3" onKeyDown={(e) => e.key === "Escape" && (e.stopPropagation(), setOpen(false))}>
      {children(() => setOpen(false))}
    </div>
  )
}

/** The row of buttons under an inline form. */
export function InlineActions({ onCancel, disabled, label }: { onCancel: () => void; disabled?: boolean; label?: string }) {
  return (
    <div className="flex justify-end gap-1">
      <Button type="button" size="sm" variant="ghost" onClick={onCancel}>{t("Cancel")}</Button>
      <Button type="submit" size="sm" disabled={disabled}>{label ?? t("Add")}</Button>
    </div>
  )
}

/** A card's empty state: one line and, if useful, what to do. */
export function CardEmpty({ children }: { children: React.ReactNode }) {
  return <p className="text-muted-foreground px-4 py-3 text-[13px]">{children}</p>
}
