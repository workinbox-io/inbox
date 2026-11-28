/**
 * The pipeline board: a column per stage with its count, total and weighted total; cards dragged between and within
 * columns (one PATCH: stage + the midpoint position, lib/collections/board.ts); a quick add at the top of each column.
 */
import * as React from "react"
import { Building2, Clock, Plus } from "lucide-react"
import { UserAvatar } from "@/components/app/user-avatar"
import { positionBetween } from "@/lib/collections/board"
import { columnSum, staleness } from "@/lib/crm/rules"
import { t, tp } from "@/lib/i18n/panel"
import { cn } from "@/lib/utils"
import { money, personName, type Deal, type Person, type Stage } from "./shared"

export function Board({ stages, deals, people, currency, selectedId, onOpen, onMove, onAdd }: {
  stages: Stage[]
  deals: Deal[]
  people: Person[]
  currency: string
  selectedId: string | null
  onOpen: (d: Deal) => void
  onMove: (d: Deal, stageId: string, position: number) => void
  onAdd: (stageId: string, title: string) => void
}) {
  const [dragId, setDragId] = React.useState<string | null>(null)
  const [over, setOver] = React.useState<{ stageId: string; index: number } | null>(null)
  const now = Date.now()
  const drop = (stage: Stage, column: Deal[]) => {
    const deal = deals.find((d) => d.id === dragId)
    const index = over?.stageId === stage.id ? over.index : column.length
    setDragId(null)
    setOver(null)
    if (!deal) return
    const rest = column.filter((d) => d.id !== deal.id)
    const at = Math.min(index, rest.length)
    onMove(deal, stage.id, positionBetween(rest[at - 1]?.position, rest[at]?.position))
  }
  return (
    <div className="flex min-h-0 min-w-0 flex-1 gap-3 overflow-x-auto px-3 pb-3" role="list" aria-label={t("Pipeline")} tabIndex={0}>
      {stages.map((stage) => {
        const column = deals.filter((d) => d.stageId === stage.id).sort((a, b) => a.position - b.position)
        const sum = columnSum(column, stage)
        return (
          <section
            key={stage.id}
            role="listitem"
            aria-label={stage.name}
            className={cn("bg-surface flex w-72 shrink-0 flex-col rounded-2xl", over?.stageId === stage.id && "ring-primary/40 ring-2")}
            onDragOver={(e) => {
              if (!dragId) return
              e.preventDefault()
              if (over?.stageId !== stage.id) setOver({ stageId: stage.id, index: column.length })
            }}
            onDrop={(e) => (e.preventDefault(), drop(stage, column))}
          >
            <header className="border-border/60 grid gap-0.5 border-b px-4 py-2.5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="truncate text-sm font-medium">{stage.name}</h3>
                <span className="text-muted-foreground text-xs tabular-nums">{sum.count}</span>
              </div>
              <p className="text-muted-foreground text-xs tabular-nums" title={t("Total · weighted by the stage's chance ({p}%)", { p: stage.probability })}>
                {money(sum.total, currency)}
                {stage.kind === "open" && stage.probability < 100 ? ` · ${money(sum.weighted, currency)}` : ""}
              </p>
            </header>
            <QuickAdd onAdd={(title) => onAdd(stage.id, title)} />
            <ul className="grid min-h-12 flex-1 content-start gap-2 overflow-y-auto p-2">
              {column.map((d, i) => {
                const stale = staleness(d, stage, now)
                const owner = personName(people, d.ownerId)
                return (
                  <li
                    key={d.id}
                    draggable
                    onDragStart={(e) => (setDragId(d.id), (e.dataTransfer.effectAllowed = "move"), e.dataTransfer.setData("text/plain", d.title))}
                    onDragEnd={() => (setDragId(null), setOver(null))}
                    onDragOver={(e) => {
                      if (!dragId) return
                      const box = e.currentTarget.getBoundingClientRect()
                      const index = e.clientY < box.top + box.height / 2 ? i : i + 1
                      if (over?.stageId !== stage.id || over.index !== index) setOver({ stageId: stage.id, index })
                    }}
                    className={cn(
                      "bg-background relative rounded-xl shadow-xs ring-1 ring-border/60",
                      dragId === d.id && "opacity-40",
                      over?.stageId === stage.id && dragId && over.index === i && "before:bg-primary before:absolute before:inset-x-0 before:-top-1.5 before:h-0.5 before:rounded",
                    )}
                  >
                    <button type="button" onClick={() => onOpen(d)} aria-current={selectedId === d.id || undefined} className="hover:bg-foreground/[0.02] aria-[current]:bg-accent/60 grid w-full gap-1.5 rounded-xl p-3 text-left">
                      <span className="line-clamp-2 text-sm font-medium">{d.title}</span>
                      {d.companyName ? (
                        <span className="text-muted-foreground flex items-center gap-1 text-xs">
                          <Building2 className="size-3" aria-hidden />
                          <span className="truncate">{d.companyName}</span>
                        </span>
                      ) : null}
                      <span className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-medium tabular-nums">{d.value ? money(d.value, d.currency) : ""}</span>
                        <span className="flex items-center gap-1.5">
                          {stale.stale ? (
                            <span className="flex items-center gap-0.5 text-amber-600" title={tp(stale.days, { one: "No change for {n} day", other: "No change for {n} days" })}>
                              <Clock className="size-3" aria-hidden />
                              {stale.days}d
                            </span>
                          ) : null}
                          {owner ? <UserAvatar seed={people.find((p) => p.id === d.ownerId)?.email ?? d.ownerId!} size={18} /> : null}
                        </span>
                      </span>
                    </button>
                  </li>
                )
              })}
            </ul>
          </section>
        )
      })}
    </div>
  )
}

function QuickAdd({ onAdd }: { onAdd: (title: string) => void }) {
  const [open, setOpen] = React.useState(false)
  const [title, setTitle] = React.useState("")
  if (!open)
    return (
      <button type="button" onClick={() => setOpen(true)} className="text-muted-foreground hover:text-foreground hover:bg-foreground/[0.04] mx-2 mt-2 flex items-center gap-1 rounded-md px-2 py-1.5 text-xs">
        <Plus className="size-3.5" aria-hidden /> {t("Add deal")}
      </button>
    )
  return (
    <form
      className="mx-2 mt-2"
      onSubmit={(e) => {
        e.preventDefault()
        if (title.trim()) onAdd(title.trim())
        setTitle("")
        setOpen(false)
      }}
    >
      <input
        autoFocus
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        onBlur={() => !title.trim() && setOpen(false)}
        onKeyDown={(e) => e.key === "Escape" && (setTitle(""), setOpen(false))}
        placeholder={t("Deal name")}
        aria-label={t("Deal name")}
        className="bg-background h-8 w-full rounded-md border px-2 text-sm"
      />
    </form>
  )
}
