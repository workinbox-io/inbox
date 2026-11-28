/** Scrollable weeks, a few events per day and "+N more" (opens the day). */
import * as React from "react"
import { addDays, sameDay, startOfMonth, wallTime, type HourCycle } from "@/lib/calendar/time"
import { t } from "@/lib/i18n/panel"
import { cn } from "@/lib/utils"
import { ActionMenu, type MenuAction } from "@/components/workspace/action-menu"
import { Chip, menuOf, Weekday } from "./time-grid"
import { MONTH_BUFFER_WEEKS, MONTH_WINDOW_WEEKS, TODAY_CIRCLE, eventKey, fmt, fmtTime, type Draft, type EventView } from "./shared"

const SHOWN = 3

export function MonthGrid({
  date,
  days,
  onMonth,
  tz,
  hourCycle,
  now,
  events,
  colorOf,
  selectedKey,
  onSelect,
  onDay,
  onCreate,
  eventActions,
  spaceActions,
}: {
  date: number
  days: number[]
  onMonth: (date: number) => void
  tz: string
  hourCycle: HourCycle
  now: number
  events: EventView[]
  colorOf: (e: EventView) => string
  selectedKey: string | null
  onSelect: (e: EventView) => void
  onDay: (day: number) => void
  onCreate: (d: Draft) => void
  eventActions: (e: EventView) => MenuAction[]
  spaceActions: (at: number, allDay: boolean) => MenuAction[]
}) {
  const scrollRef = React.useRef<HTMLDivElement>(null)
  const gridRef = React.useRef<HTMLDivElement>(null)
  const scrollTimer = React.useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const pending = React.useRef<{ month: number; week: number; fraction: number } | null>(null)
  const currentMonth = startOfMonth(date, tz)
  const current = wallTime(currentMonth, tz)

  React.useLayoutEffect(() => {
    const scroll = scrollRef.current!
    const height = gridRef.current!.firstElementChild!.getBoundingClientRect().height
    const anchor = pending.current
    pending.current = null
    // A scroll-induced change loads a new range. Keep the same week and partial row in view.
    const index = anchor?.month === date ? days.indexOf(anchor.week) : -1
    scroll.scrollTop = height * (anchor && index >= 0 ? index / 7 + anchor.fraction : MONTH_BUFFER_WEEKS)
    return () => clearTimeout(scrollTimer.current)
  }, [date, days])

  function onScroll(event: React.UIEvent<HTMLDivElement>) {
    const scroll = event.currentTarget
    clearTimeout(scrollTimer.current)
    // Moving scrollTop while the browser is still scrolling can interrupt trackpad momentum.
    scrollTimer.current = setTimeout(() => {
      const height = gridRef.current!.firstElementChild!.getBoundingClientRect().height
      if (!height) return
      const position = Math.max(0, scroll.scrollTop) / height
      // Allow for subpixel rounding when the first week is aligned exactly to the top.
      const row = Math.floor(position + 0.01)
      const endOfWeek = days[row * 7 + 6]
      if (endOfWeek === undefined) return
      const month = startOfMonth(endOfWeek, tz)
      if (month === currentMonth) return
      pending.current = { month, week: days[row * 7]!, fraction: position - row }
      onMonth(month)
    }, 180)
  }

  return (
    <div ref={scrollRef} onScroll={onScroll} tabIndex={0} aria-label={t("Month")} className="min-h-0 flex-1 overflow-y-auto overscroll-y-contain [overflow-anchor:none]">
      <div className="bg-background sticky top-0 z-10 grid grid-cols-7 border-b">
        {days.slice(0, 7).map((d) => (
          <div key={d} className="text-muted-foreground @container flex min-w-0 justify-center border-l py-2 text-[11px] font-medium tracking-wide">
            <Weekday day={d} tz={tz} />
          </div>
        ))}
      </div>
      <div ref={gridRef} className="grid h-[300%] grid-cols-7" style={{ gridTemplateRows: `repeat(${MONTH_WINDOW_WEEKS}, minmax(7rem, 1fr))` }}>
        {days.map((d) => {
          const next = addDays(d, 1, tz)
          const list = events.filter((e) => e.start < next && e.end > d)
          const w = wallTime(d, tz)
          const outside = w.year !== current.year || w.month !== current.month
          return (
            <ActionMenu key={d} actions={() => spaceActions(d, true)}>
            <div
              className={cn("flex min-h-0 flex-col gap-0.5 overflow-hidden border-b border-l p-1", outside ? "bg-muted/60" : [0, 6].includes(new Date(Date.UTC(w.year, w.month - 1, w.day)).getUTCDay()) && "bg-muted/30")}
              onDoubleClick={() => onCreate({ start: d, end: next, allDay: true })}
            >
              <button
                type="button"
                onClick={() => onDay(d)}
                aria-label={fmt(d, tz, { dateStyle: "full" })}
                className={cn(
                  "hover:bg-muted grid size-6 shrink-0 place-items-center self-start rounded-full text-xs tabular-nums",
                  outside && "text-muted-foreground/70",
                  sameDay(d, now, tz) && cn(TODAY_CIRCLE, "font-semibold"),
                )}
              >
                {w.day}
              </button>
              {list.slice(0, SHOWN).map((e) =>
                e.allDay ? (
                  <Chip key={eventKey(e)} e={e} color={colorOf(e)} selected={selectedKey === eventKey(e)} onClick={() => onSelect(e)} actions={menuOf(eventActions(e))} />
                ) : (
                  <ActionMenu key={eventKey(e)} actions={menuOf(eventActions(e))}>
                  <button
                    type="button"
                    onContextMenu={(ev) => ev.stopPropagation()}
                    onClick={() => onSelect(e)}
                    className={cn("hover:bg-muted flex items-center gap-1 truncate rounded px-1 text-left text-[11px]", selectedKey === eventKey(e) && "bg-muted", e.myStatus === "declined" && "line-through opacity-50")}
                  >
                    <span className="size-1.5 shrink-0 rounded-full" style={{ background: colorOf(e) }} />
                    {/* A timed event over several days shows its time on the first one only. */}
                    {e.start >= d ? <span className="text-muted-foreground tabular-nums">{fmtTime(e.start, tz, hourCycle)}</span> : null}
                    <span className="truncate">{e.role === "busy" ? t("Busy") : e.title || t("(No title)")}</span>
                  </button>
                  </ActionMenu>
                ),
              )}
              {list.length > SHOWN ? (
                <button type="button" onClick={() => onDay(d)} className="text-muted-foreground hover:text-foreground px-1 text-left text-[11px]">
                  {t("+{count} more", { count: list.length - SHOWN })}
                </button>
              ) : null}
            </div>
            </ActionMenu>
          )
        })}
      </div>
    </div>
  )
}
