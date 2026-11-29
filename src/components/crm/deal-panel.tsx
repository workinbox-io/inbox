/**
 * One deal, beside the board: its properties (saved as they change, Linear-style), people, tasks, a note/call/meeting
 * box, an AI summary, and the timeline: CRM activity, mail with its people and meetings with them (read live).
 */
import * as React from "react"
import { Building2, CalendarCheck, CalendarDays, Check, CircleDollarSign, CircleDot, Footprints, Handshake, Mail, MessageSquareText, Phone, Sparkles, Trash2, Trophy, UserRound, Users, X, XCircle } from "lucide-react"
import { toast } from "@yusufceng1z/ding-react"
import { UserAvatar } from "@/components/app/user-avatar"
import { shortDate } from "@/components/mailbox/message-view"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { DatePicker, formatDay } from "@/components/ui/date-time-picker"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { SegmentedControl } from "@/components/ui/segmented-control"
import { Textarea } from "@/components/ui/textarea"
import { ActionMenuButton, type MenuAction } from "@/components/workspace/action-menu"
import { DetailHeader } from "@/components/workspace/detail-header"
import { api } from "@/lib/api-client"
import { t } from "@/lib/i18n/panel"
import { navigatePanel } from "@/lib/panel-history"
import { cn } from "@/lib/utils"
import { CardEmpty, CardRow, CardRows, Chip, DateProperty, InlineActions, InlineAdd, LoadingRows, PanelBody, PanelTitle, PersonProperty, Properties, Property, SectionCard, SelectProperty, TextProperty } from "./ui"
import { ContactInput } from "./contact-input"
import { money, MoneyInput, personName, stageColor, type Company, type Deal, type Person, type Stage, type Task, type TimelineItem } from "./shared"

type Patch = Partial<Pick<Deal, "title" | "value" | "ownerId" | "companyId" | "expectedClose" | "nextStep" | "nextStepAt" | "note" | "lostReason" | "stageId">> & { contactIds?: string[] }

const isoDay = (ms: number | null) => (ms ? new Date(ms).toISOString().slice(0, 10) : null)

export function DealPanel({ deal, stages, people, companies, onPatch, onChanged, onTrash, onBack, onOpenCompany }: {
  deal: Deal
  stages: Stage[]
  people: Person[]
  companies: Company[]
  onPatch: (patch: Patch) => Promise<void>
  /** The deal changed on the server (people added): take this copy. */
  onChanged: (d: Deal) => void
  onTrash: () => void
  onBack: () => void
  onOpenCompany: (id: string) => void
}) {
  const [timeline, setTimeline] = React.useState<TimelineItem[] | null>(null)
  const [tasks, setTasks] = React.useState<Task[]>([])
  const [summary, setSummary] = React.useState<string | null>(null)
  const [summarizing, setSummarizing] = React.useState(false)
  const stage = stages.find((s) => s.id === deal.stageId)
  const load = React.useCallback(() => {
    void api<TimelineItem[]>("GET", `/api/app/crm/deals/${deal.id}/timeline`).then(setTimeline, () => setTimeline([]))
    void api<Task[]>("GET", `/api/app/crm/tasks?dealId=${deal.id}`).then(setTasks, () => {})
  }, [deal.id])
  React.useEffect(() => {
    setTimeline(null)
    setSummary(null)
    load()
  }, [load])
  // Activity written by a change shows up after it.
  React.useEffect(() => {
    const timer = setTimeout(load, 400)
    return () => clearTimeout(timer)
  }, [deal.updatedAt, load])

  const [losing, setLosing] = React.useState(false)
  const close = (kind: "won" | "lost", reason = "") => {
    const target = stages.find((s) => s.kind === kind)
    if (target) void onPatch({ stageId: target.id, ...(reason ? { lostReason: reason } : {}) })
  }
  const summarize = async () => {
    setSummarizing(true)
    try {
      setSummary((await api<{ text: string }>("POST", `/api/app/crm/deals/${deal.id}/summary`)).text)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t("The summary failed. Try again."))
    } finally {
      setSummarizing(false)
    }
  }
  const write = () => {
    const to = deal.people.map((p) => p.email).filter(Boolean).join(",")
    navigatePanel(`/app/mail?compose=1${to ? `&to=${encodeURIComponent(to)}` : ""}`)
  }
  const actions: MenuAction[] = [
    { label: t("Write an e-mail"), icon: Mail, onSelect: write },
    { label: t("Summarize with AI"), icon: Sparkles, onSelect: () => void summarize() },
    { label: t("Move to trash"), icon: Trash2, onSelect: onTrash, destructive: true },
  ]

  return (
    <div className="flex h-full min-h-0 flex-col">
      <DetailHeader onBack={onBack} backLabel={t("Back")} closeLabel={t("Close details")} heading={
        <PanelTitle
          leading={<span className="grid size-8 place-items-center rounded-xl bg-rose-500/12 text-rose-700 dark:text-rose-400"><Handshake className="size-5" /></span>}
          title={<TitleInput value={deal.title} label={t("Deal name")} onCommit={(title) => void onPatch({ title })} />}
          badge={stage ? { label: stage.name, tone: stage.kind === "won" ? "success" : stage.kind === "lost" ? "danger" : "secondary" } : undefined}
          meta={<>{money(deal.value, deal.currency)}{deal.companyName ? <span>· {deal.companyName}</span> : null}{deal.ownerId ? <span>· {personName(people, deal.ownerId)}</span> : null}</>}
        />
      }>
        <div className="flex shrink-0 items-center gap-1">
          {stage?.kind === "open" ? (
            <>
              <Button size="sm" variant="outline" className="max-@md:w-8 max-@md:!px-0" aria-label={t("Won")} title={t("Won")} onClick={() => close("won")}>
                <Trophy /> <span className="hidden @md:inline">{t("Won")}</span>
              </Button>
              <Button size="sm" variant="ghost" className="max-@md:w-8 max-@md:!px-0" aria-label={t("Lost")} title={t("Lost")} onClick={() => setLosing(true)}>
                <XCircle /> <span className="hidden @md:inline">{t("Lost")}</span>
              </Button>
            </>
          ) : null}
          <ActionMenuButton actions={actions} label={t("More")} />
        </div>
      </DetailHeader>
      <PanelBody>
        <SectionCard>
          <Properties>
            <Property icon={CircleDot} label={t("Stage")} htmlFor="deal-stage">
              <SelectProperty id="deal-stage" value={deal.stageId} options={stages.map((s) => ({ value: s.id, label: s.name }))} onCommit={(stageId) => stageId && void onPatch({ stageId })} render={(id) => <Chip color={stageColor(stages, id)}>{stages.find((s) => s.id === id)?.name}</Chip>} />
            </Property>
            <Property icon={CircleDollarSign} label={t("Value")} htmlFor="deal-value">
              <MoneyInput id="deal-value" value={deal.value} currency={deal.currency} onCommit={(value) => void onPatch({ value })} />
            </Property>
            <Property icon={UserRound} label={t("Owner")} htmlFor="deal-owner">
              <PersonProperty id="deal-owner" value={deal.ownerId} people={people} onCommit={(ownerId) => void onPatch({ ownerId })} />
            </Property>
            <Property icon={Building2} label={t("Company")} htmlFor="deal-company">
              <div className="group/co relative w-full">
                <SelectProperty id="deal-company" value={deal.companyId} options={companies.map((c) => ({ value: c.id, label: c.name }))} onCommit={(companyId) => void onPatch({ companyId })} placeholder={t("None")} allowEmpty />
                {deal.companyId ? <button type="button" onClick={() => onOpenCompany(deal.companyId!)} className="text-muted-foreground hover:text-foreground absolute top-1/2 right-7 hidden -translate-y-1/2 text-xs group-hover/co:block">{t("Open")}</button> : null}
              </div>
            </Property>
            <Property icon={CalendarCheck} label={t("Expected close")} htmlFor="deal-close">
              <DateProperty id="deal-close" value={deal.expectedClose} onCommit={(expectedClose) => void onPatch({ expectedClose })} />
            </Property>
            <Property icon={Footprints} label={t("Next step")} htmlFor="deal-next">
              <div className="flex w-full min-w-0 items-center">
                <TextProperty id="deal-next" value={deal.nextStep} placeholder={t("e.g. Send the proposal")} onCommit={(nextStep) => void onPatch({ nextStep })} />
                <div className="w-32 shrink-0">
                  <DateProperty value={isoDay(deal.nextStepAt)} placeholder={t("When")} onCommit={(d) => void onPatch({ nextStepAt: d ? Date.parse(`${d}T09:00:00`) : null })} />
                </div>
              </div>
            </Property>
            {stage?.kind === "lost" ? (
              <Property icon={XCircle} label={t("Lost because")} htmlFor="deal-lost">
                <TextProperty id="deal-lost" value={deal.lostReason} onCommit={(lostReason) => void onPatch({ lostReason })} />
              </Property>
            ) : null}
          </Properties>
        </SectionCard>

        {summarizing || summary ? (
          <SectionCard title={t("Summary")} icon={Sparkles} action={summary ? <Button size="sm" variant="ghost" onClick={() => setSummary(null)}>{t("Hide")}</Button> : null}>
            {summarizing ? <LoadingRows /> : <p className="text-sm whitespace-pre-wrap">{summary}</p>}
          </SectionCard>
        ) : null}

        <People deal={deal} onRemove={(id) => void onPatch({ contactIds: deal.people.filter((p) => p.id !== id).map((p) => p.id) })} onChanged={onChanged} onWrite={write} />
        <Tasks link={{ dealId: deal.id }} tasks={tasks} setTasks={setTasks} people={people} />
        <LogBox url={`/api/app/crm/deals/${deal.id}/activity`} onLogged={load} />
        <SectionCard title={t("Timeline")}>
          <Timeline items={timeline} stages={stages} people={people} />
        </SectionCard>
      </PanelBody>
      <LostDialog open={losing} onOpenChange={setLosing} onConfirm={(reason) => (setLosing(false), close("lost", reason))} />
    </div>
  )
}

function LostDialog({ open, onOpenChange, onConfirm }: { open: boolean; onOpenChange: (o: boolean) => void; onConfirm: (reason: string) => void }) {
  const [reason, setReason] = React.useState("")
  React.useEffect(() => void (open && setReason("")), [open])
  const QUICK = [t("Too expensive"), t("Chose a competitor"), t("No budget"), t("No reply")]
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("Mark as lost")}</DialogTitle>
          <DialogDescription>{t("Reports group lost deals by this reason.")}</DialogDescription>
        </DialogHeader>
        <form className="grid gap-4" onSubmit={(e) => (e.preventDefault(), onConfirm(reason.trim()))}>
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="lost-reason">{t("Why was it lost?")}</FieldLabel>
              <Input id="lost-reason" autoFocus value={reason} onChange={(e) => setReason(e.target.value)} placeholder={t("e.g. Too expensive")} />
              <div className="flex flex-wrap gap-1.5">
                {QUICK.map((q) => (
                  <button key={q} type="button" onClick={() => setReason(q)} aria-pressed={reason === q} className="bg-foreground/[0.04] hover:bg-foreground/[0.08] aria-pressed:bg-primary aria-pressed:text-primary-foreground rounded-full px-2.5 py-1 text-xs">{q}</button>
                ))}
              </div>
              <FieldDescription>{t("Optional.")}</FieldDescription>
            </Field>
          </FieldGroup>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>{t("Cancel")}</Button>
            <Button type="submit" variant="destructive">{t("Mark as lost")}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

export function TitleInput({ value, label, onCommit }: { value: string; label: string; onCommit: (v: string) => void }) {
  const [draft, setDraft] = React.useState(value)
  React.useEffect(() => setDraft(value), [value])
  return (
    <input
      aria-label={label}
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => (draft.trim() && draft.trim() !== value ? onCommit(draft.trim()) : setDraft(value))}
      onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
      className="hover:bg-foreground/[0.03] focus-visible:ring-ring/30 -mx-1 w-full truncate rounded-md bg-transparent px-1 text-lg font-semibold tracking-tight outline-none focus-visible:ring-[3px]"
    />
  )
}

function People({ deal, onRemove, onChanged, onWrite }: { deal: Deal; onRemove: (id: string) => void; onChanged: (d: Deal) => void; onWrite: () => void }) {
  const add = async (email: string, name?: string) => {
    try {
      onChanged(await api<Deal>("POST", `/api/app/crm/deals/${deal.id}/people`, { email, name }))
      return true
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t("Couldn't add them"))
      return false
    }
  }
  return (
    <SectionCard title={t("People")} icon={Users} action={deal.people.length ? <Button size="sm" variant="ghost" onClick={onWrite}><Mail /> {t("Write")}</Button> : null} flush>
      {deal.people.length ? (
        <CardRows>
          {deal.people.map((p) => (
            <CardRow key={p.id} className="group">
              <UserAvatar seed={p.email || p.id} size={26} />
              <a href={`/app/contacts/${p.id}`} className="grid min-w-0 flex-1 leading-tight hover:underline">
                <span className="truncate">{p.name || p.email}</span>
                {p.name ? <span className="text-muted-foreground truncate text-xs">{p.email}</span> : null}
              </a>
              <button type="button" onClick={() => onRemove(p.id)} aria-label={t("Remove {name}", { name: p.name || p.email })} className="text-muted-foreground hover:text-foreground opacity-0 group-hover:opacity-100 focus:opacity-100">
                <X className="size-4" />
              </button>
            </CardRow>
          ))}
        </CardRows>
      ) : (
        <CardEmpty>{t("Add the people you talk to: their mail shows on the timeline.")}</CardEmpty>
      )}
      <InlineAdd label={t("Add person")}>
        {(close) => <ContactInput autoFocus placeholder={t("Name or e-mail")} onPick={async (email, name) => (await add(email, name)) && close()} onCancel={close} />}
      </InlineAdd>
    </SectionCard>
  )
}

/** Tasks of a deal or a client (`link`: what a new task is attached to). */
export function Tasks({ link, tasks, setTasks, people }: { link: { dealId: string } | { contactId: string }; tasks: Task[]; setTasks: React.Dispatch<React.SetStateAction<Task[]>>; people: Person[] }) {
  const toggle = async (task: Task) => {
    const done = !task.doneAt
    setTasks((l) => l.map((x) => (x.id === task.id ? { ...x, doneAt: done ? Date.now() : null } : x)))
    await api("PATCH", `/api/app/crm/tasks/${task.id}`, { done }).catch(() => toast.error(t("Couldn't save the change")))
  }
  const remove = async (task: Task) => {
    setTasks((l) => l.filter((x) => x.id !== task.id))
    await api("DELETE", `/api/app/crm/tasks/${task.id}`).catch(() => toast.error(t("Couldn't save the change")))
  }
  const open = tasks.filter((x) => !x.doneAt).length
  return (
    <SectionCard title={t("Tasks")} icon={Check} action={tasks.length ? <span className="text-muted-foreground text-xs tabular-nums">{open}/{tasks.length}</span> : null} flush>
      {tasks.length ? (
        <CardRows>
          {tasks.map((task) => {
            const late = !task.doneAt && task.dueAt != null && task.dueAt < Date.now()
            return (
              <CardRow key={task.id} className="group">
                <Checkbox checked={!!task.doneAt} onCheckedChange={() => void toggle(task)} aria-label={task.title} />
                <span className={cn("min-w-0 flex-1 truncate", task.doneAt && "text-muted-foreground line-through")}>{task.title}</span>
                {task.dueAt ? <span className={cn("flex items-center gap-1 text-xs tabular-nums", late ? "text-destructive" : "text-muted-foreground")}><CalendarDays className="size-3" />{shortDate(new Date(task.dueAt).toISOString())}</span> : null}
                {task.assigneeId ? <UserAvatar seed={people.find((p) => p.id === task.assigneeId)?.email ?? task.assigneeId} size={18} /> : null}
                <button type="button" onClick={() => void remove(task)} aria-label={t("Remove {doc}", { doc: task.title })} className="text-muted-foreground hover:text-foreground opacity-0 group-hover:opacity-100 focus:opacity-100"><X className="size-4" /></button>
              </CardRow>
            )
          })}
        </CardRows>
      ) : (
        <CardEmpty>{t("Nothing to do. Add a call to make or an offer to send.")}</CardEmpty>
      )}
      <InlineAdd label={t("Add task")}>{(close) => <TaskForm link={link} people={people} onAdded={(task) => (setTasks((l) => [...l, task]), close())} onCancel={close} />}</InlineAdd>
    </SectionCard>
  )
}

function TaskForm({ link, people, onAdded, onCancel }: { link: { dealId: string } | { contactId: string }; people: Person[]; onAdded: (t: Task) => void; onCancel: () => void }) {
  const [title, setTitle] = React.useState("")
  const [due, setDue] = React.useState<string | null>(null)
  const [assigneeId, setAssigneeId] = React.useState<string | null | undefined>(undefined)
  const add = async () => {
    try {
      onAdded(await api<Task>("POST", "/api/app/crm/tasks", { title: title.trim(), ...link, dueAt: due ? Date.parse(`${due}T09:00:00`) : null, ...(assigneeId !== undefined ? { assigneeId } : {}) }))
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t("Couldn't add the task"))
    }
  }
  return (
    <form className="grid gap-2" onSubmit={(e) => (e.preventDefault(), title.trim() && void add())}>
      <Input autoFocus value={title} onChange={(e) => setTitle(e.target.value)} placeholder={t("e.g. Call back about the offer")} aria-label={t("New task")} />
      <div className="flex flex-wrap items-center gap-2">
        <DatePicker value={due ?? undefined} onChange={setDue} placeholder={t("Due date")} clearable aria-label={t("Due")} />
        <div className="w-44"><PersonProperty value={assigneeId === undefined ? null : assigneeId} people={people} onCommit={setAssigneeId} placeholder={t("Me")} /></div>
        <div className="ml-auto"><InlineActions onCancel={onCancel} disabled={!title.trim()} /></div>
      </div>
    </form>
  )
}

const LOG_KINDS = [
  { id: "note", label: "Note", icon: MessageSquareText },
  { id: "call", label: "Call", icon: Phone },
  { id: "meeting", label: "Meeting", icon: CalendarDays },
] as const
type LogKind = (typeof LOG_KINDS)[number]["id"]

/** Notes, calls and meetings: posted to `url` (a deal's or a client's activity). */
export function LogBox({ url, onLogged }: { url: string; onLogged: () => void }) {
  const [kind, setKind] = React.useState<LogKind>("note")
  const [text, setText] = React.useState("")
  const [busy, setBusy] = React.useState(false)
  const save = async () => {
    if (!text.trim()) return
    setBusy(true)
    try {
      await api("POST", url, { kind, text: text.trim() })
      setText("")
      onLogged()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t("Couldn't save the note"))
    } finally {
      setBusy(false)
    }
  }
  const placeholder = { note: t("Write a note…"), call: t("How did the call go?"), meeting: t("What came out of the meeting?") }[kind]
  return (
    <section className="bg-surface focus-within:ring-ring/30 grid gap-2 rounded-2xl p-3 focus-within:ring-[3px]">
      <Textarea value={text} onChange={(e) => setText(e.target.value)} rows={2} placeholder={placeholder} aria-label={placeholder} onKeyDown={(e) => (e.metaKey || e.ctrlKey) && e.key === "Enter" && void save()} className="min-h-14 resize-none border-0 bg-transparent p-1 shadow-none focus-visible:ring-0 dark:bg-transparent" />
      <div className="flex items-center justify-between gap-2">
        <SegmentedControl size="sm" value={kind} onValueChange={setKind} options={LOG_KINDS.map((k) => ({ value: k.id, label: <span className="flex items-center gap-1"><k.icon className="size-3.5" />{t(k.label)}</span> }))} aria-label={t("What to log")} />
        <Button size="sm" onClick={() => void save()} disabled={busy || !text.trim()}>{t("Save")} <kbd className="text-[10px] opacity-60">⌘↵</kbd></Button>
      </div>
    </section>
  )
}

export function Timeline({ items, stages, people }: { items: TimelineItem[] | null; stages: Stage[]; people: Person[] }) {
  if (!items) return <LoadingRows />
  if (!items.length) return <p className="text-muted-foreground text-sm">{t("Nothing here yet. Mail with the deal's people and logged calls show up here.")}</p>
  const stageName = (id: unknown) => stages.find((s) => s.id === id)?.name ?? "?"
  const FIELD: Record<string, string> = { title: t("name"), value: t("value"), ownerId: t("owner"), companyId: t("company"), expectedClose: t("expected close"), nextStep: t("next step"), lostReason: t("lost reason") }
  return (
    <ol className="ml-1 grid gap-3 border-l pl-4" aria-label={t("Timeline")}>
      {items.map((i) => (
        <li key={`${i.kind}:${i.id}`} className="relative grid gap-0.5 text-sm">
          <span className="bg-border absolute top-1.5 -left-[21px] size-2.5 rounded-full ring-4 ring-surface" aria-hidden />
          <span className="text-muted-foreground text-xs">{shortDate(new Date(i.at).toISOString())}</span>
          {i.kind === "mail" ? (
            <a href={`/app/mail?t=${i.id}`} className="flex items-center gap-1.5 hover:underline">
              <Mail className="text-muted-foreground size-3.5 shrink-0" aria-hidden />
              <span className={cn("truncate", i.unread && "font-semibold")}>{i.subject || t("(no subject)")}</span>
              <span className="text-muted-foreground truncate text-xs">{i.contact}</span>
            </a>
          ) : i.kind === "event" ? (
            <a href={`/app/calendar?event=${i.id}`} className="flex items-center gap-1.5 hover:underline">
              <CalendarDays className="text-muted-foreground size-3.5 shrink-0" aria-hidden />
              <span className="truncate">{i.title || t("(no title)")}</span>
            </a>
          ) : (
            <span>
              <span className="font-medium">{i.actor ?? t("Automation")}</span>{" "}
              {i.type === "created"
                ? t("added the deal")
                : i.type === "stage"
                  ? t("moved it from {from} to {to}", { from: stageName(i.data.from), to: stageName(i.data.to) })
                  : i.type === "won"
                    ? t("marked it won")
                    : i.type === "lost"
                      ? t("marked it lost")
                      : i.type === "field"
                        ? t("changed the {field}", { field: FIELD[String(i.data.field)] ?? String(i.data.field) })
                        : i.type === "call"
                          ? t("logged a call")
                          : i.type === "meeting"
                            ? t("logged a meeting")
                            : t("added a note")}
              {typeof i.data.text === "string" ? <span className="text-foreground/90 mt-1 block whitespace-pre-wrap">{i.data.text}</span> : null}
              {i.type === "field" && i.data.field === "ownerId" ? <span className="text-muted-foreground"> · {personName(people, i.data.to as string) || t("nobody")}</span> : null}
            </span>
          )}
        </li>
      ))}
    </ol>
  )
}
