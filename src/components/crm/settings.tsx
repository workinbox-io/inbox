/**
 * The CRM's settings in one wide dialog with its sections on the left, laid out like the app's settings (inset row
 * lists): stages (drag to reorder), reminders and document checklists, automations (written as a sentence), public
 * lead forms with a live preview (owners and admins) and import (CSV or an old "Deals" collection).
 */
import * as React from "react"
import { Bell, Copy, FileText, GripVertical, Import, Plus, Trash2, Workflow, X, Zap, type LucideIcon } from "lucide-react"
import { toast } from "@yusufceng1z/ding-react"
import { PrefHeading, PrefList, PrefRow } from "@/components/mailbox/pref-ui"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { ActionMenuButton } from "@/components/workspace/action-menu"
import { api } from "@/lib/api-client"
import { embedSnippet } from "@/lib/crm/forms"
import { guessColumns, toImportRows } from "@/lib/crm/import"
import { parseCsv } from "@/lib/csv"
import { t, tp } from "@/lib/i18n/panel"
import { cn } from "@/lib/utils"
import type { CrmAction, CrmTrigger } from "@/db/schema/crm"
import { stageColor, type Person, type PipelineJson } from "./shared"
import { Chip, NumberProperty, PersonProperty, SelectProperty, TextProperty } from "./ui"

export type SettingsTab = "pipeline" | "reminders" | "automations" | "forms" | "import"

const SECTIONS: { id: SettingsTab; label: string; icon: LucideIcon; manage?: boolean }[] = [
  { id: "pipeline", label: "Stages", icon: Workflow },
  { id: "reminders", label: "Reminders", icon: Bell },
  { id: "automations", label: "Automations", icon: Zap },
  { id: "forms", label: "Lead forms", icon: FileText, manage: true },
  { id: "import", label: "Import", icon: Import },
]

export function CrmSettings({ open, tab, onOpenChange, pipeline, people, canManage, onSaved }: {
  open: boolean
  tab: SettingsTab
  onOpenChange: (open: boolean) => void
  pipeline: PipelineJson
  people: Person[]
  canManage: boolean
  /** Something changed that the board shows: reload it. */
  onSaved: () => void
}) {
  const [section, setSection] = React.useState<SettingsTab>(tab)
  React.useEffect(() => void (open && setSection(tab)), [open, tab])
  const sections = SECTIONS.filter((s) => !s.manage || canManage)
  const current = sections.find((s) => s.id === section) ?? sections[0]!
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="gap-0 overflow-hidden p-0 sm:max-w-4xl">
        <div className="grid h-[min(44rem,85vh)] grid-rows-[auto_1fr] sm:grid-cols-[13rem_1fr] sm:grid-rows-1">
          <nav aria-label={t("CRM settings")} className="bg-surface flex gap-1 overflow-x-auto border-b p-2 sm:flex-col sm:border-r sm:border-b-0 sm:p-3">
            <p className="text-muted-foreground hidden px-2 pt-1 pb-2 text-xs font-medium sm:block">{t("CRM settings")}</p>
            {sections.map((s) => (
              <button key={s.id} type="button" onClick={() => setSection(s.id)} aria-current={s.id === current.id || undefined} className="text-muted-foreground hover:bg-foreground/[0.04] aria-[current]:bg-background aria-[current]:text-foreground flex shrink-0 items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-[13px] aria-[current]:shadow-xs">
                <s.icon className="size-4" /> {t(s.label)}
              </button>
            ))}
          </nav>
          <div className="flex min-h-0 flex-col overflow-y-auto">
            <DialogHeader className="border-b px-6 py-4 text-left">
              <DialogTitle>{t(current.label)}</DialogTitle>
              <DialogDescription>{DESCRIPTIONS[current.id]()}</DialogDescription>
            </DialogHeader>
            <div className="grid flex-1 content-start gap-6 p-6">
              {current.id === "pipeline" ? <Stages pipeline={pipeline} onSaved={onSaved} /> : null}
              {current.id === "reminders" ? <Reminders canManage={canManage} onSaved={onSaved} /> : null}
              {current.id === "automations" ? <Automations pipeline={pipeline} people={people} /> : null}
              {current.id === "forms" ? <Forms pipeline={pipeline} people={people} /> : null}
              {current.id === "import" ? <ImportSection pipeline={pipeline} onSaved={onSaved} /> : null}
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}

const DESCRIPTIONS: Record<SettingsTab, () => string> = {
  pipeline: () => t("The steps a deal goes through. The chance to win weights each column's total and the forecast."),
  reminders: () => t("When to remind a client's owner, and where the reminders go."),
  automations: () => t("Do something by itself when a deal is added, moves, is won or lost."),
  forms: () => t("A form for your website: each message becomes a contact and a deal."),
  import: () => t("Bring deals over from another CRM or a spreadsheet."),
}

function Save({ busy, disabled, onClick }: { busy?: boolean; disabled?: boolean; onClick: () => void }) {
  return (
    <div className="bg-background/90 sticky bottom-0 -mx-6 -mb-6 flex justify-end border-t px-6 py-3 backdrop-blur">
      <Button size="sm" onClick={onClick} disabled={busy || disabled}>{t("Save changes")}</Button>
    </div>
  )
}

// ---- Stages ----

type StageDraft = { key: string; id?: string; name: string; probability: number; kind: "open" | "won" | "lost"; rotDays: number }
const KIND_LABEL = { open: "Open", won: "Won", lost: "Lost" } as const
const STAGE_GRID = "grid grid-cols-[1.25rem_minmax(0,1fr)_5.5rem_6.5rem_7rem_2rem] items-center gap-2"

function Stages({ pipeline, onSaved }: { pipeline: PipelineJson; onSaved: () => void }) {
  const [name, setName] = React.useState(pipeline.name)
  const [stages, setStages] = React.useState<StageDraft[]>(pipeline.stages.map(({ id, name, probability, kind, rotDays }) => ({ key: id, id, name, probability, kind, rotDays })))
  const [busy, setBusy] = React.useState(false)
  const [drag, setDrag] = React.useState<number | null>(null)
  const set = (i: number, patch: Partial<StageDraft>) => setStages((l) => l.map((s, j) => (j === i ? { ...s, ...patch } : s)))
  const moveTo = (from: number, to: number) =>
    setStages((l) => {
      const next = [...l]
      const [item] = next.splice(from, 1)
      next.splice(to, 0, item!)
      return next
    })
  const save = async () => {
    setBusy(true)
    try {
      await api("PUT", `/api/app/crm/pipelines/${pipeline.id}`, { name, stages: stages.map(({ key: _k, ...s }) => s) })
      toast.success(t("Saved."))
      onSaved()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t("Couldn't save the change"))
    } finally {
      setBusy(false)
    }
  }
  const colors = stages.map((x) => ({ id: x.key, kind: x.kind }))
  const addStage = () => setStages((l) => [...l.filter((s) => s.kind === "open"), { key: crypto.randomUUID(), name: t("New stage"), probability: 50, kind: "open", rotDays: 14 }, ...l.filter((s) => s.kind !== "open")])
  return (
    <>
      <section className="grid gap-2">
        <PrefHeading>{t("Pipeline name")}</PrefHeading>
        <Input value={name} onChange={(e) => setName(e.target.value)} aria-label={t("Pipeline name")} className="max-w-sm" />
      </section>
      <section className="grid gap-2">
        <PrefHeading action={<Button size="sm" variant="ghost" onClick={addStage}><Plus /> {t("Add stage")}</Button>}>{t("Stages")}</PrefHeading>
        <div className={cn(STAGE_GRID, "text-muted-foreground px-3.5 text-[11px] font-medium")}>
          <span /><span>{t("Name")}</span><span>{t("Chance")}</span><span>{t("Kind")}</span><span title={t("Days without a change before a deal reads as stale; 0 = never")}>{t("Stale after")}</span><span />
        </div>
        <PrefList>
          {stages.map((s, i) => (
            <div
              key={s.key}
              draggable
              onDragStart={(e) => (setDrag(i), (e.dataTransfer.effectAllowed = "move"))}
              onDragOver={(e) => (e.preventDefault(), drag !== null && drag !== i && (moveTo(drag, i), setDrag(i)))}
              onDragEnd={() => setDrag(null)}
              className={cn(STAGE_GRID, "px-3.5 py-1", drag === i && "opacity-50")}
            >
              <GripVertical className="text-muted-foreground size-4 cursor-grab" aria-hidden />
              <div className="flex min-w-0 items-center gap-1">
                <span className="size-2.5 shrink-0 rounded-full" style={{ background: stageColor(colors, s.key) }} />
                <TextProperty value={s.name} onCommit={(v) => v && set(i, { name: v })} />
              </div>
              <NumberProperty value={s.probability} max={100} suffix="%" onCommit={(v) => set(i, { probability: v ?? 0 })} />
              <SelectProperty value={s.kind} options={(["open", "won", "lost"] as const).map((k) => ({ value: k, label: t(KIND_LABEL[k]) }))} onCommit={(kind) => kind && set(i, { kind })} />
              <NumberProperty value={s.rotDays || null} placeholder={t("never")} suffix={s.rotDays ? t("days") : undefined} max={365} onCommit={(v) => set(i, { rotDays: v ?? 0 })} />
              <ActionMenuButton
                label={t("More")}
                actions={[
                  { label: t("Move up"), onSelect: () => moveTo(i, i - 1), disabled: i === 0 },
                  { label: t("Move down"), onSelect: () => moveTo(i, i + 1), disabled: i === stages.length - 1 },
                  { label: t("Remove stage"), icon: Trash2, destructive: true, disabled: stages.length === 1, onSelect: () => setStages((l) => l.filter((_, j) => j !== i)) },
                ]}
              />
            </div>
          ))}
        </PrefList>
        <p className="text-muted-foreground text-xs">{t("Drag to reorder. A stage that still has deals can't be removed.")}</p>
      </section>
      <Save busy={busy} disabled={!name.trim() || stages.some((s) => !s.name.trim())} onClick={() => void save()} />
    </>
  )
}

// ---- Reminders ----

type CrmSettingsJson = { followUpDays: number; missingDocsDays: number; channels: { bell: boolean; email: boolean; dm: boolean; channelId: string | null }; templates: { name: string; documents: string[] }[] }
type Channel = { id: string; name: string; kind: string }

function useChannels() {
  const [channels, setChannels] = React.useState<Channel[]>([])
  React.useEffect(() => void api<{ channels: Channel[] }>("GET", "/api/app/chat").then((r) => setChannels(r.channels.filter((c) => c.kind === "channel")), () => {}), [])
  return channels
}

function Reminders({ canManage, onSaved }: { canManage: boolean; onSaved: () => void }) {
  const [s, setS] = React.useState<CrmSettingsJson | null>(null)
  const channels = useChannels()
  const [busy, setBusy] = React.useState(false)
  React.useEffect(() => void api<CrmSettingsJson>("GET", "/api/app/crm/settings").then(setS, () => {}), [])
  if (!s) return null
  const set = (patch: Partial<CrmSettingsJson>) => setS({ ...s, ...patch })
  const ch = (patch: Partial<CrmSettingsJson["channels"]>) => set({ channels: { ...s.channels, ...patch } })
  const save = async () => {
    setBusy(true)
    try {
      setS(await api<CrmSettingsJson>("PUT", "/api/app/crm/settings", { ...s, templates: s.templates.filter((x) => x.name.trim()).map((x) => ({ name: x.name.trim(), documents: x.documents.map((d) => d.trim()).filter(Boolean) })) }))
      toast.success(t("Saved."))
      onSaved()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t("Couldn't save the change"))
    } finally {
      setBusy(false)
    }
  }
  const days = (value: number, onChange: (v: number) => void) => (
    <div className="w-28"><NumberProperty value={value || null} placeholder={t("never")} suffix={t("days")} max={3650} onCommit={(v) => onChange(v ?? 0)} /></div>
  )
  return (
    <fieldset disabled={!canManage} className="grid gap-6">
      {!canManage ? <p className="text-muted-foreground text-sm">{t("Owners and admins change these.")}</p> : null}
      <section className="grid gap-2">
        <PrefHeading>{t("When")}</PrefHeading>
        <PrefList>
          <PrefRow title={t("No contact with a client")} description={t("Counted from the last mail either way, note or call. Each client can have their own.")}>{days(s.followUpDays, (followUpDays) => set({ followUpDays }))}</PrefRow>
          <PrefRow title={t("Documents still missing")} description={t("Counted from when they were asked for.")}>{days(s.missingDocsDays, (missingDocsDays) => set({ missingDocsDays }))}</PrefRow>
          <PrefRow title={t("Dates on a client's card and tasks")} description={t("Set on each date and task.")} />
        </PrefList>
      </section>
      <section className="grid gap-2">
        <PrefHeading>{t("Send to the client's owner by")}</PrefHeading>
        <PrefList>
          <PrefRow title={t("Notifications")} description={t("In the bell and as a push on their phone.")}><Switch checked={s.channels.bell} onCheckedChange={(bell) => ch({ bell })} aria-label={t("Notifications")} /></PrefRow>
          <PrefRow title={t("E-mail")} description={t("One message with everything due.")}><Switch checked={s.channels.email} onCheckedChange={(email) => ch({ email })} aria-label={t("E-mail")} /></PrefRow>
          <PrefRow title={t("Chat message from Work Inbox")} description={t("A private conversation in Chat.")}><Switch checked={s.channels.dm} onCheckedChange={(dm) => ch({ dm })} aria-label={t("Chat message from Work Inbox")} /></PrefRow>
          <PrefRow title={t("Post in a team channel")} description={t("The owner is mentioned, the team sees it.")}>
            {s.channels.channelId ? (
              <Select value={s.channels.channelId} onValueChange={(channelId) => ch({ channelId })}>
                <SelectTrigger size="sm" className="w-40" aria-label={t("Channel")}><SelectValue /></SelectTrigger>
                <SelectContent>{channels.map((c) => <SelectItem key={c.id} value={c.id}>#{c.name}</SelectItem>)}</SelectContent>
              </Select>
            ) : null}
            <Switch checked={!!s.channels.channelId} disabled={!channels.length} onCheckedChange={(on) => ch({ channelId: on ? (channels[0]?.id ?? null) : null })} aria-label={t("Post in a team channel")} />
          </PrefRow>
        </PrefList>
      </section>
      <section className="grid gap-2">
        <PrefHeading action={canManage ? <Button size="sm" variant="ghost" onClick={() => set({ templates: [...s.templates, { name: t("New checklist"), documents: [] }] })}><Plus /> {t("Add checklist")}</Button> : null}>{t("Document checklists")}</PrefHeading>
        <div className="grid gap-3 sm:grid-cols-2">
          {s.templates.map((tpl, i) => (
            <Checklist key={i} value={tpl} onChange={(next) => set({ templates: s.templates.map((x, j) => (j === i ? next : x)) })} onRemove={() => set({ templates: s.templates.filter((_, j) => j !== i) })} />
          ))}
        </div>
      </section>
      {canManage ? <Save busy={busy} onClick={() => void save()} /> : null}
    </fieldset>
  )
}

function Checklist({ value, onChange, onRemove }: { value: { name: string; documents: string[] }; onChange: (v: { name: string; documents: string[] }) => void; onRemove: () => void }) {
  const [doc, setDoc] = React.useState("")
  const add = () => {
    if (!doc.trim()) return
    onChange({ ...value, documents: [...value.documents, doc.trim()] })
    setDoc("")
  }
  return (
    <div className="bg-background grid content-start gap-2 rounded-xl p-3">
      <div className="flex items-center gap-1">
        <FileText className="text-muted-foreground size-4 shrink-0" />
        <TextProperty value={value.name} onCommit={(name) => name && onChange({ ...value, name })} className="font-medium" />
        <Button size="icon-sm" variant="ghost" onClick={onRemove} aria-label={t("Remove checklist")}><Trash2 /></Button>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {value.documents.map((d, i) => (
          <span key={`${d}-${i}`} className="bg-foreground/[0.05] inline-flex items-center gap-1 rounded-full py-0.5 pr-1 pl-2.5 text-xs">
            {d}
            <button type="button" onClick={() => onChange({ ...value, documents: value.documents.filter((_, j) => j !== i) })} aria-label={t("Remove {doc}", { doc: d })} className="text-muted-foreground hover:text-foreground grid size-4 place-items-center rounded-full"><X className="size-3" /></button>
          </span>
        ))}
        <input value={doc} onChange={(e) => setDoc(e.target.value)} onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), add())} onBlur={add} placeholder={t("+ Add document")} aria-label={t("Add document")} className="placeholder:text-muted-foreground min-w-28 flex-1 bg-transparent px-1 text-xs outline-none" />
      </div>
    </div>
  )
}

// ---- Automations ----

type Rule = { id: string; name: string; trigger: CrmTrigger; action: CrmAction; enabled: boolean; pipelineId: string | null }

function Automations({ pipeline, people }: { pipeline: PipelineJson; people: Person[] }) {
  const [rules, setRules] = React.useState<Rule[]>([])
  const channels = useChannels()
  const [draft, setDraft] = React.useState<{ trigger: string; action: CrmAction["type"]; target: string | null; title: string; days: number }>({ trigger: "won", action: "email", target: null, title: "", days: 2 })
  const load = React.useCallback(() => void api<Rule[]>("GET", "/api/app/crm/automations").then(setRules, () => {}), [])
  React.useEffect(load, [load])
  const stageName = (id?: string) => pipeline.stages.find((s) => s.id === id)?.name ?? ""
  const triggers = [
    { value: "created", label: t("a deal is added") },
    { value: "won", label: t("a deal is won") },
    { value: "lost", label: t("a deal is lost") },
    ...pipeline.stages.filter((s) => s.kind === "open").map((s) => ({ value: `stage:${s.id}`, label: t("a deal moves to {stage}", { stage: s.name }) })),
  ]
  const ACTIONS: Record<CrmAction["type"], string> = { email: t("e-mail"), chat: t("post in a channel"), task: t("add a task for the owner") }
  const triggerText = (tr: CrmTrigger) => (tr.on === "stage" ? (tr.stageId ? t("a deal moves to {stage}", { stage: stageName(tr.stageId) }) : t("a deal changes stage")) : (triggers.find((x) => x.value === tr.on)?.label ?? ""))
  const actionText = (a: CrmAction) =>
    a.type === "email"
      ? t("e-mail {who}", { who: a.userIds.map((id) => people.find((p) => p.id === id)?.name).filter(Boolean).join(", ") })
      : a.type === "chat"
        ? t("post in #{channel}", { channel: channels.find((c) => c.id === a.channelId)?.name ?? "?" })
        : t("add the task “{title}”", { title: a.title })
  const add = async () => {
    const trigger: CrmTrigger = draft.trigger.startsWith("stage:") ? { on: "stage", stageId: draft.trigger.slice(6) } : ({ on: draft.trigger } as CrmTrigger)
    const action: CrmAction = draft.action === "email" ? { type: "email", userIds: [draft.target!] } : draft.action === "chat" ? { type: "chat", channelId: draft.target! } : { type: "task", title: draft.title, days: draft.days, assignee: "owner" }
    try {
      await api("POST", "/api/app/crm/automations", { name: "", trigger, action, enabled: true, pipelineId: pipeline.id })
      setDraft((d) => ({ ...d, target: null, title: "" }))
      load()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t("Couldn't save the change"))
    }
  }
  const ready = draft.action === "task" ? !!draft.title.trim() : !!draft.target
  const word = "text-muted-foreground text-sm"
  return (
    <>
      <section className="grid gap-2">
        <PrefHeading>{t("New automation")}</PrefHeading>
        <div className="bg-background grid gap-3 rounded-xl p-4">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className={word}>{t("When")}</span>
            <div className="w-56"><SelectProperty value={draft.trigger} options={triggers} onCommit={(trigger) => trigger && setDraft((d) => ({ ...d, trigger }))} render={(v) => <span className="font-medium">{triggers.find((x) => x.value === v)?.label}</span>} /></div>
            <span className={word}>{t("then")}</span>
            <div className="w-52"><SelectProperty value={draft.action} options={(Object.keys(ACTIONS) as CrmAction["type"][]).map((k) => ({ value: k, label: ACTIONS[k] }))} onCommit={(action) => action && setDraft((d) => ({ ...d, action, target: null }))} render={(v) => <span className="font-medium">{ACTIONS[v]}</span>} /></div>
            {draft.action === "email" ? <div className="w-48"><PersonProperty value={draft.target} people={people} onCommit={(target) => setDraft((d) => ({ ...d, target }))} placeholder={t("whom?")} /></div> : null}
            {draft.action === "chat" ? <div className="w-44"><SelectProperty value={draft.target} options={channels.map((c) => ({ value: c.id, label: `#${c.name}` }))} onCommit={(target) => setDraft((d) => ({ ...d, target }))} placeholder={t("which channel?")} /></div> : null}
          </div>
          {draft.action === "task" ? (
            <div className="flex flex-wrap items-center gap-2">
              <Input value={draft.title} onChange={(e) => setDraft((d) => ({ ...d, title: e.target.value }))} placeholder={t("Task, e.g. Send the invoice")} aria-label={t("Task")} className="h-8 max-w-xs" />
              <span className={word}>{t("due in")}</span>
              <Input type="number" min={0} max={365} value={draft.days} onChange={(e) => setDraft((d) => ({ ...d, days: Number(e.target.value) || 0 }))} aria-label={t("Due in days")} className="h-8 w-16 text-center" />
              <span className={word}>{t("days")}</span>
            </div>
          ) : null}
          <div className="flex justify-end"><Button size="sm" onClick={() => void add()} disabled={!ready}><Plus /> {t("Add automation")}</Button></div>
        </div>
      </section>
      <section className="grid gap-2">
        <PrefHeading>{tp(rules.length, { one: "{n} automation", other: "{n} automations" })}</PrefHeading>
        {rules.length ? (
          <PrefList>
            {rules.map((r) => (
              <PrefRow key={r.id} icon={Zap} title={<span><span className="text-muted-foreground">{t("When")} </span>{triggerText(r.trigger)}<span className="text-muted-foreground"> → </span>{actionText(r.action)}</span>}>
                <Switch checked={r.enabled} onCheckedChange={(enabled) => void api("PUT", `/api/app/crm/automations/${r.id}`, { ...r, enabled }).then(load)} aria-label={t("On")} />
                <Button size="icon-sm" variant="ghost" onClick={() => void api("DELETE", `/api/app/crm/automations/${r.id}`).then(load)} aria-label={t("Delete")}><Trash2 /></Button>
              </PrefRow>
            ))}
          </PrefList>
        ) : (
          <p className="text-muted-foreground text-sm">{t("No automations yet.")}</p>
        )}
      </section>
    </>
  )
}

// ---- Lead forms ----

type Form = { id: string; name: string; token: string; pipelineId: string; stageId: string; ownerId: string | null; thanks: string; enabled: boolean }

function Forms({ pipeline, people }: { pipeline: PipelineJson; people: Person[] }) {
  const [forms, setForms] = React.useState<Form[]>([])
  const [selected, setSelected] = React.useState<string | null>(null)
  const [name, setName] = React.useState("")
  const [ownerId, setOwnerId] = React.useState<string | null>(null)
  const [version, setVersion] = React.useState(0)
  const firstOpen = pipeline.stages.find((s) => s.kind === "open") ?? pipeline.stages[0]!
  const load = React.useCallback(() => void api<Form[]>("GET", "/api/app/crm/forms").then((f) => (setForms(f), setSelected((s) => s ?? f[0]?.id ?? null), setVersion((v) => v + 1)), () => {}), [])
  React.useEffect(load, [load])
  const copy = async (text: string) => {
    await navigator.clipboard.writeText(text).catch(() => {})
    toast.success(t("Copied."))
  }
  const save = (f: Form, patch: Partial<Form>) => void api("PUT", `/api/app/crm/forms/${f.id}`, { ...f, ...patch }).then(load, (e) => toast.error(e instanceof Error ? e.message : t("Couldn't save the change")))
  const add = async () => {
    try {
      const { id } = await api<{ id: string }>("POST", "/api/app/crm/forms", { name: name.trim(), pipelineId: pipeline.id, stageId: firstOpen.id, ownerId, thanks: "", enabled: true })
      setName("")
      setSelected(id)
      load()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t("Couldn't save the change"))
    }
  }
  const current = forms.find((f) => f.id === selected) ?? null
  const link = (f: Form) => `${location.origin}/f/${f.token}`
  return (
    <>
      <section className="grid gap-2">
        <PrefHeading>{t("New form")}</PrefHeading>
        <div className="bg-background flex flex-wrap items-center gap-2 rounded-xl p-3">
          <Input value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && name.trim() && void add()} placeholder={t("Form name, e.g. Contact us")} aria-label={t("Form name")} className="h-8 max-w-64" />
          <div className="w-48"><PersonProperty value={ownerId} people={people} onCommit={setOwnerId} placeholder={t("Deal owner")} /></div>
          <Button size="sm" className="ml-auto" onClick={() => void add()} disabled={!name.trim()}><Plus /> {t("Add form")}</Button>
        </div>
      </section>
      {forms.length ? (
        <section className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_18rem]">
          <div className="grid content-start gap-4">
            <div className="grid gap-2">
              <PrefHeading>{t("Forms")}</PrefHeading>
              <PrefList>
                {forms.map((f) => (
                  <PrefRow key={f.id} icon={FileText} title={f.name} description={link(f)} onClick={() => setSelected(f.id)} className={cn(selected === f.id && "bg-foreground/[0.03]")}>
                    <Switch checked={f.enabled} onCheckedChange={(enabled) => save(f, { enabled })} aria-label={t("On")} />
                    <ActionMenuButton
                      label={t("More")}
                      actions={[
                        { label: t("Copy link"), icon: Copy, onSelect: () => void copy(link(f)) },
                        { label: t("Copy embed code"), icon: Copy, onSelect: () => void copy(embedSnippet(location.origin, f.token)) },
                        { label: t("Delete"), icon: Trash2, destructive: true, confirm: { title: t("Delete {name}?", { name: f.name }), description: t("The link stops working; deals it made stay.") }, onSelect: () => void api("DELETE", `/api/app/crm/forms/${f.id}`).then(() => (setSelected(null), load())) },
                      ]}
                    />
                  </PrefRow>
                ))}
              </PrefList>
            </div>
            {current ? (
              <div className="grid gap-2">
                <PrefHeading>{current.name}</PrefHeading>
                <PrefList>
                  <PrefRow title={t("New deals land in")}>
                    <div className="w-44"><SelectProperty value={current.stageId} options={pipeline.stages.filter((s) => s.kind === "open").map((s) => ({ value: s.id, label: s.name }))} onCommit={(stageId) => stageId && save(current, { stageId })} render={(id) => <Chip color={stageColor(pipeline.stages, id)}>{pipeline.stages.find((s) => s.id === id)?.name}</Chip>} /></div>
                  </PrefRow>
                  <PrefRow title={t("Deal owner")} description={t("Told about every new lead.")}>
                    <div className="w-44"><PersonProperty value={current.ownerId} people={people} onCommit={(ownerId) => save(current, { ownerId })} /></div>
                  </PrefRow>
                  <PrefRow title={t("Thank-you message")}>
                    <div className="w-64"><TextProperty value={current.thanks} placeholder={t("We got your message…")} onCommit={(thanks) => save(current, { thanks })} /></div>
                  </PrefRow>
                </PrefList>
              </div>
            ) : null}
          </div>
          {current ? (
            <div className="grid content-start gap-2">
              <PrefHeading>{t("Preview")}</PrefHeading>
              <iframe key={`${current.id}-${version}`} src={`/f/${current.token}?embed=1`} title={t("Preview")} className="bg-background h-[28rem] w-full rounded-xl border" />
            </div>
          ) : null}
        </section>
      ) : (
        <p className="text-muted-foreground text-sm">{t("No forms yet. Add one, then paste its link or embed code on your website.")}</p>
      )}
    </>
  )
}

// ---- Import ----

function ImportSection({ pipeline, onSaved }: { pipeline: PipelineJson; onSaved: () => void }) {
  const [busy, setBusy] = React.useState(false)
  const [collections, setCollections] = React.useState<{ id: string; name: string }[]>([])
  const [collectionId, setCollectionId] = React.useState("")
  const fileRef = React.useRef<HTMLInputElement>(null)
  React.useEffect(() => void api<{ collections: { id: string; name: string }[] }>("GET", "/api/app/collections").then((r) => setCollections(r.collections), () => {}), [])
  const report = (added: number, failed: number) => {
    toast.success(failed ? t("{added} deals added, {failed} rows skipped.", { added, failed }) : tp(added, { one: "{n} deal added.", other: "{n} deals added." }))
    onSaved()
  }
  const fromCsv = async (file: File) => {
    setBusy(true)
    try {
      const [head, ...rows] = parseCsv(await file.text(), 20_000)
      if (!head) throw new Error(t("The file is empty"))
      const all = toImportRows(rows, guessColumns(head))
      let added = 0
      let failed = 0
      for (let i = 0; i < all.length; i += 200) {
        const r = await api<{ added: number; failed: unknown[] }>("POST", "/api/app/crm/import", { pipelineId: pipeline.id, rows: all.slice(i, i + 200) })
        added += r.added
        failed += r.failed.length
      }
      report(added, failed + (rows.length - all.length))
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t("The import failed"))
    } finally {
      setBusy(false)
    }
  }
  const fromCollection = async () => {
    setBusy(true)
    try {
      const r = await api<{ added: number; failed: unknown[] }>("POST", "/api/app/crm/import", { collectionId, pipelineId: pipeline.id })
      report(r.added, r.failed.length)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t("The import failed"))
    } finally {
      setBusy(false)
    }
  }
  return (
    <PrefList>
      <PrefRow icon={FileText} title={t("From a CSV file")} description={t("Pipedrive, HubSpot or a spreadsheet: columns are matched by name (deal, value, stage, owner, company, e-mail, close date).")}>
        <Button size="sm" variant="outline" disabled={busy} onClick={() => fileRef.current?.click()}>{t("Choose file")}</Button>
        <input ref={fileRef} type="file" accept=".csv,text/csv" className="hidden" onChange={(e) => (e.target.files?.[0] && void fromCsv(e.target.files[0]), (e.target.value = ""))} />
      </PrefRow>
      {collections.length ? (
        <PrefRow icon={Import} title={t("From a collection")} description={t("Brings over a “Deals” collection; the collection stays as it is.")}>
          <Select value={collectionId} onValueChange={setCollectionId}>
            <SelectTrigger size="sm" className="w-44" aria-label={t("Collection")}><SelectValue placeholder={t("Pick a collection")} /></SelectTrigger>
            <SelectContent>{collections.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}</SelectContent>
          </Select>
          <Button size="sm" onClick={() => void fromCollection()} disabled={busy || !collectionId}>{t("Import")}</Button>
        </PrefRow>
      ) : null}
    </PrefList>
  )
}
