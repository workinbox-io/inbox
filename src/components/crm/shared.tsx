/** What the CRM's views share: the data shapes from the server, money input, a person picker. */
import * as React from "react"
import { Input } from "@/components/ui/input"
import { GHOST_FIELD, WORKSPACE_COLORS } from "@/components/workspace/ui"
import { cn } from "@/lib/utils"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { formatMoney, parseMoney } from "@/lib/crm/rules"
import { appLocale, t } from "@/lib/i18n/panel"
import type { Deal } from "@/lib/server/crm/deals"
import type { Company } from "@/lib/server/crm/companies"
import type { Pipeline, Stage } from "@/lib/server/crm/pipelines"
import type { Task } from "@/lib/server/crm/tasks"
import type { TimelineItem } from "@/lib/server/crm/timeline"

export type { Company, Deal, Pipeline, Stage, Task, TimelineItem }
export type Person = { id: string; name: string; email: string }
/** Pipelines come through JSON: dates are strings there. */
export type PipelineJson = Omit<Pipeline, "createdAt"> & { createdAt: string | Date }

export const money = (minor: number, currency: string) => formatMoney(minor, currency, appLocale())

export const NONE = "__none__"

/** A money field (a property): shows the formatted value, edits as a number. */
export function MoneyInput({ value, currency, onCommit, id, framed }: { value: number; currency: string; onCommit: (v: number) => void; id?: string; framed?: boolean }) {
  const [draft, setDraft] = React.useState<string | null>(null)
  const props = {
    id,
    inputMode: "decimal" as const,
    value: draft ?? (value || draft !== null ? money(value, currency) : ""),
    placeholder: framed ? "0" : t("Empty"),
    onFocus: () => setDraft(value ? String(value / 100) : ""),
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => setDraft(e.target.value),
    onBlur: () => {
      const v = draft === null ? null : draft.trim() === "" ? 0 : parseMoney(draft)
      setDraft(null)
      if (v !== null && v !== value) onCommit(v)
    },
    onKeyDown: (e: React.KeyboardEvent<HTMLInputElement>) => e.key === "Enter" && e.currentTarget.blur(),
  }
  return framed ? <Input {...props} /> : <input {...props} className={cn(GHOST_FIELD, "tabular-nums placeholder:text-muted-foreground/60")} />
}

export function PersonSelect({ people, value, onChange, label, allowNone = true }: { people: Person[]; value: string | null; onChange: (id: string | null) => void; label: string; allowNone?: boolean }) {
  return (
    <Select value={value ?? NONE} onValueChange={(v) => onChange(v === NONE ? null : v)}>
      <SelectTrigger size="sm" aria-label={label} className="w-full">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {allowNone ? <SelectItem value={NONE}>{t("Nobody")}</SelectItem> : null}
        {people.map((p) => (
          <SelectItem key={p.id} value={p.id}>
            {p.name || p.email}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

export const personName = (people: Person[], id: string | null | undefined) => (id ? (people.find((p) => p.id === id)?.name ?? "") : "")

/** A stage's colour: green won, grey lost, the open ones along the workspace palette. */
export const stageColor = (stages: Pick<Stage, "id" | "kind">[], id: string) => {
  const s = stages.find((x) => x.id === id)
  if (s?.kind === "won") return "#16a34a"
  if (s?.kind === "lost") return "#94a3b8"
  return WORKSPACE_COLORS[Math.max(0, stages.filter((x) => x.kind === "open").findIndex((x) => x.id === id)) % WORKSPACE_COLORS.length]!
}

export const stageTone = (s: Pick<Stage, "kind">) => (s.kind === "won" ? "text-emerald-600" : s.kind === "lost" ? "text-muted-foreground" : "")
