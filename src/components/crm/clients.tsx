/**
 * Clients: the people the team looks after. The list shows whose they are, when they were last in touch (red once a
 * follow-up is due) and how many documents are still missing; the card (`ClientPanel`) holds the rest: keep-in-touch
 * rhythm, dates, documents on Drive, deals, tasks, notes and the timeline with mail and meetings.
 */
import * as React from "react"
import { CalendarDays, Check, CircleDashed, CircleDot, ExternalLink, FileText, FolderOpen, Handshake, HeartHandshake, Phone, Plus, Repeat, Trash2, Upload, UserRound, X } from "lucide-react"
import { toast } from "@yusufceng1z/ding-react"
import { UserAvatar } from "@/components/app/user-avatar"
import { shortDate } from "@/components/mailbox/message-view"
import { uploadToDrive } from "@/components/drive/upload"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import { ActionMenuButton } from "@/components/workspace/action-menu"
import { DetailHeader } from "@/components/workspace/detail-header"
import { ListBody, ListEmpty, ListRow } from "@/components/workspace/list-pane"
import { api } from "@/lib/api-client"
import { dateDue, todayIso } from "@/lib/crm/reminders"
import { t, tp } from "@/lib/i18n/panel"
import { navigatePanel } from "@/lib/panel-history"
import { cn } from "@/lib/utils"
import type { ClientRow, getClient } from "@/lib/server/crm/clients"
import { LogBox, Tasks, Timeline } from "./deal-panel"
import { money, NONE, PersonSelect, personName, type Deal, type Person, type Stage, type Task, type TimelineItem } from "./shared"
import { CardEmpty, CardRow, CardRows, Chip, InlineActions, InlineAdd, LoadingRows, NumberProperty, PanelBody, PanelTitle, PersonProperty, Properties, Property, SectionCard, SelectProperty } from "./ui"
import { DatePicker } from "@/components/ui/date-time-picker"
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field"

export type { ClientRow }
type Client = Awaited<ReturnType<typeof getClient>>
const DAY = 86_400_000

const STATUS = { open: "New", active: "Active", closed: "Closed" } as const
const STATUS_COLOR = { open: "#d97706", active: "#16a34a", closed: "#94a3b8" } as const
const statusTone = (s: ClientRow["status"]) => (s === "active" ? "success" : s === "closed" ? "secondary" : "warning") as "success" | "secondary" | "warning"

/** "today", "3 days ago", "never". */
function ago(ms: number | null) {
  if (ms == null) return t("never")
  const d = Math.floor((Date.now() - ms) / DAY)
  return d <= 0 ? t("today") : tp(d, { one: "{n} day ago", other: "{n} days ago" })
}

export function ClientList({ clients, selectedId, people, onOpen }: { clients: ClientRow[]; selectedId: string | null; people: Person[]; onOpen: (id: string) => void }) {
  if (!clients.length)
    return <ListEmpty icon={<UserRound />} title={t("No clients yet")} description={t("Add the people you look after: their documents, dates and when to get back in touch live on their card.")} />
  return (
    <ListBody>
      {clients.map((c) => (
        <ListRow
          key={c.id}
          rowId={c.id}
          color={c.due ? "#dc2626" : c.missingDocs ? "#d97706" : "#16a34a"}
          strong={c.due}
          selected={selectedId === c.id}
          title={c.name}
          meta={c.missingDocs ? <span className="flex items-center gap-1 text-xs text-amber-700 dark:text-amber-400"><FileText className="size-3" />{c.missingDocs}</span> : null}
          time={<span className={cn(c.due && "text-destructive font-medium")}>{ago(c.lastContactAt)}</span>}
          snippet={[t(STATUS[c.status]), c.email || c.phone, personName(people, c.ownerId)].filter(Boolean).join(" · ")}
          onClick={() => onOpen(c.id)}
        />
      ))}
    </ListBody>
  )
}

export function NewClientDialog({ open, onOpenChange, templates, people, userId, onCreated }: {
  open: boolean
  onOpenChange: (open: boolean) => void
  templates: string[]
  people: Person[]
  userId: string
  onCreated: (c: Client) => void
}) {
  const [form, setForm] = React.useState({ name: "", email: "", phone: "", ownerId: userId as string | null, template: "" })
  const [busy, setBusy] = React.useState(false)
  React.useEffect(() => void (open && setForm({ name: "", email: "", phone: "", ownerId: userId, template: "" })), [open, userId])
  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }))
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t("New client")}</DialogTitle>
          <DialogDescription>{t("They go to the address book too. With an e-mail, their mail shows on the card.")}</DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-5"
          onSubmit={async (e) => {
            e.preventDefault()
            setBusy(true)
            try {
              onCreated(await api<Client>("POST", "/api/app/crm/clients", { name: form.name.trim(), email: form.email.trim() || undefined, phone: form.phone.trim() || undefined, ownerId: form.ownerId, template: form.template || undefined }))
            } catch (err) {
              toast.error(err instanceof Error ? err.message : t("Couldn't add the client"))
            } finally {
              setBusy(false)
            }
          }}
        >
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="client-name">{t("Name")}</FieldLabel>
              <Input id="client-name" autoFocus required autoComplete="off" value={form.name} onChange={(e) => set({ name: e.target.value })} placeholder={t("e.g. Jan Kowalski")} />
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="client-email">{t("E-mail")}</FieldLabel>
                <Input id="client-email" type="email" autoComplete="off" value={form.email} onChange={(e) => set({ email: e.target.value })} placeholder="jan@example.com" />
              </Field>
              <Field>
                <FieldLabel htmlFor="client-phone">{t("Phone")}</FieldLabel>
                <Input id="client-phone" type="tel" autoComplete="off" value={form.phone} onChange={(e) => set({ phone: e.target.value })} placeholder="+48 600 000 000" />
              </Field>
            </div>
            <Field>
              <FieldLabel htmlFor="client-owner">{t("Owner")}</FieldLabel>
              <PersonSelect people={people} value={form.ownerId} label={t("Owner")} onChange={(ownerId) => set({ ownerId })} />
              <FieldDescription>{t("They get the reminders about this client.")}</FieldDescription>
            </Field>
            {templates.length ? (
              <Field>
                <FieldLabel>{t("Documents to collect")}</FieldLabel>
                <div className="grid gap-2 sm:grid-cols-3" role="radiogroup" aria-label={t("Documents to collect")}>
                  {[{ value: "", label: t("None yet") }, ...templates.map((x) => ({ value: x, label: x }))].map((o) => (
                    <button
                      key={o.value || "none"}
                      type="button"
                      role="radio"
                      aria-checked={form.template === o.value}
                      onClick={() => set({ template: o.value })}
                      className="hover:bg-foreground/[0.03] aria-checked:border-primary aria-checked:bg-primary/5 flex items-center gap-2 rounded-lg border px-3 py-2 text-left text-[13px]"
                    >
                      <FileText className="text-muted-foreground size-4 shrink-0" />
                      <span className="truncate">{o.label}</span>
                    </button>
                  ))}
                </div>
              </Field>
            ) : null}
          </FieldGroup>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>{t("Cancel")}</Button>
            <Button type="submit" disabled={busy || !form.name.trim()}>{t("Add client")}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

export function ClientPanel({ id, people, stages, templates, onBack, onChanged, onRemoved, onOpenDeal, onNewDeal }: {
  id: string
  people: Person[]
  stages: Stage[]
  templates: { name: string; documents: string[] }[]
  onBack: () => void
  onChanged: (c: ClientRow) => void
  onRemoved: (id: string) => void
  onOpenDeal: (d: Deal) => void
  onNewDeal: (c: Client) => void
}) {
  const [c, setC] = React.useState<Client | null>(null)
  const [timeline, setTimeline] = React.useState<TimelineItem[] | null>(null)
  const [tasks, setTasks] = React.useState<Task[]>([])
  const load = React.useCallback(async () => {
    const next = await api<Client>("GET", `/api/app/crm/clients/${id}`)
    setC(next)
    setTasks(next.tasks)
    onChanged(next)
    void api<TimelineItem[]>("GET", `/api/app/crm/clients/${id}/timeline`).then(setTimeline, () => setTimeline([]))
  }, [id])
  React.useEffect(() => {
    setC(null)
    setTimeline(null)
    void load().catch(() => toast.error(t("Client not found")))
  }, [load])
  if (!c) return (
    <div className="flex h-full min-h-0 flex-col">
      <DetailHeader onBack={onBack} backLabel={t("Back to clients")} closeLabel={t("Close details")} heading={<span className="text-sm font-medium">{t("Client")}</span>} />
      <PanelBody><SectionCard><LoadingRows rows={4} /></SectionCard></PanelBody>
    </div>
  )

  const patch = async (body: Record<string, unknown>) => {
    try {
      const next = await api<Client>("PATCH", `/api/app/crm/clients/${id}`, body)
      setC({ ...next, tasks })
      onChanged(next)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t("Couldn't save the change"))
    }
  }
  const write = () => c.email && navigatePanel(`/app/mail?compose=1&to=${encodeURIComponent(c.email)}`)
  const next = Math.max(0, Math.ceil((c.dueAt - Date.now()) / DAY))

  return (
    <div className="flex h-full min-h-0 flex-col">
      <DetailHeader onBack={onBack} backLabel={t("Back to clients")} closeLabel={t("Close details")} heading={
        <PanelTitle
          leading={<UserAvatar seed={c.email || c.id} size={32} />}
          title={<span className="block truncate text-lg font-semibold tracking-tight">{c.name}</span>}
          badge={{ label: t(STATUS[c.status]), tone: statusTone(c.status) }}
          meta={<>{c.email ? <span>{c.email}</span> : null}{c.phone ? <a href={`tel:${c.phone.replace(/[^\d+]/g, "")}`} className="hover:underline">· {c.phone}</a> : null}</>}
        />
      }>
        <div className="flex shrink-0 items-center gap-1">
          {c.email ? <Button size="sm" variant="outline" onClick={write}>{t("Write")}</Button> : null}
          <ActionMenuButton
            label={t("More")}
            actions={[
              { label: t("Open contact"), icon: UserRound, onSelect: () => navigatePanel(`/app/contacts/${id}`) },
              { label: t("Remove from CRM"), icon: Trash2, destructive: true, confirm: { title: t("Remove {name} from the CRM?", { name: c.name }), description: t("The contact, mail and files stay; documents, dates and reminders go.") }, onSelect: async () => (await api("DELETE", `/api/app/crm/clients/${id}`), onRemoved(id)) },
            ]}
          />
        </div>
      </DetailHeader>
      <PanelBody>
        <SectionCard>
          <Properties>
            <Property icon={HeartHandshake} label={t("Next contact")}>
              <span className={cn("flex h-8 items-center gap-2 px-2 text-[13px]", c.due && "text-destructive font-medium")}>
                {c.due ? t("Due now") : tp(next, { one: "in {n} day", other: "in {n} days" })}
                <span className="text-muted-foreground font-normal">· {c.lastContactAt ? t("last {when}", { when: ago(c.lastContactAt) }) : t("no contact yet")}</span>
              </span>
            </Property>
            <Property icon={Repeat} label={t("Every")} htmlFor="client-every">
              <NumberProperty id="client-every" value={c.ownDays} placeholder={t("{n} days (team default)", { n: c.followUpDays })} suffix={c.ownDays != null ? t("days") : undefined} onCommit={(followUpDays) => followUpDays !== c.ownDays && void patch({ followUpDays })} />
            </Property>
            <Property icon={UserRound} label={t("Owner")} htmlFor="client-owner-p">
              <PersonProperty id="client-owner-p" value={c.ownerId} people={people} onCommit={(ownerId) => void patch({ ownerId })} />
            </Property>
            <Property icon={CircleDot} label={t("Status")} htmlFor="client-status">
              <SelectProperty id="client-status" value={c.status} options={(Object.keys(STATUS) as (keyof typeof STATUS)[]).map((s) => ({ value: s, label: t(STATUS[s]) }))} onCommit={(status) => status && void patch({ status })} render={(s) => <Chip color={STATUS_COLOR[s]}>{t(STATUS[s])}</Chip>} />
            </Property>
            {c.phone ? (
              <Property icon={Phone} label={t("Phone")}>
                <a href={`tel:${c.phone.replace(/[^\d+]/g, "")}`} className="flex h-8 items-center px-2 text-[13px] hover:underline">{c.phone}</a>
              </Property>
            ) : null}
          </Properties>
        </SectionCard>

        <Documents client={c} templates={templates} onChanged={() => void load()} />
        <Dates client={c} onChanged={() => void load()} />

        <SectionCard title={t("Deals")} icon={Handshake} action={<Button size="sm" variant="ghost" onClick={() => onNewDeal(c)}><Plus /> {t("New deal")}</Button>} flush>
          {c.deals.length ? (
            <CardRows>
              {c.deals.map((d) => (
                <li key={d.id}>
                  <button type="button" onClick={() => onOpenDeal(d)} className="hover:bg-foreground/[0.03] flex min-h-11 w-full items-center justify-between gap-2 px-4 py-2 text-left text-sm">
                    <span className="truncate">{d.title}</span>
                    <span className="text-muted-foreground shrink-0 text-xs">{stages.find((s) => s.id === d.stageId)?.name ?? ""} · {money(d.value, d.currency)}</span>
                  </button>
                </li>
              ))}
            </CardRows>
          ) : (
            <p className="text-muted-foreground p-4 text-sm">{t("No deals yet.")}</p>
          )}
        </SectionCard>

        <Tasks link={{ contactId: id }} tasks={tasks} setTasks={setTasks} people={people} />
        <NoteCard value={c.note} onCommit={(note) => void patch({ note })} />
        <LogBox url={`/api/app/crm/clients/${id}/activity`} onLogged={() => void load()} />
        <SectionCard title={t("Timeline")}>
          <Timeline items={timeline} stages={stages} people={people} />
        </SectionCard>
      </PanelBody>
    </div>
  )
}

function NoteCard({ value, onCommit }: { value: string; onCommit: (v: string) => void }) {
  const [draft, setDraft] = React.useState(value)
  React.useEffect(() => setDraft(value), [value])
  return (
    <SectionCard title={t("About the client")}>
      <Textarea aria-label={t("About the client")} placeholder={t("What they need, budget, preferences…")} rows={3} value={draft} onChange={(e) => setDraft(e.target.value)} onBlur={() => draft !== value && onCommit(draft)} />
    </SectionCard>
  )
}

function Documents({ client, templates, onChanged }: { client: Client; templates: { name: string; documents: string[] }[]; onChanged: () => void }) {
  const [name, setName] = React.useState("")
  const [busy, setBusy] = React.useState<string | null>(null)
  const fileRef = React.useRef<HTMLInputElement>(null)
  const target = React.useRef<string | null>(null)
  const base = `/api/app/crm/clients/${client.id}`
  const docs = client.documents
  const missing = docs.filter((d) => !d.receivedAt).length

  const folder = () => api<{ id: string }>("POST", `${base}/folder`).then((r) => r.id)
  const upload = async (file: File, docId: string | null) => {
    setBusy(docId ?? "new")
    try {
      const item = await uploadToDrive(file, await folder(), () => {})
      if (docId) await api("PATCH", `${base}/documents/${docId}`, { driveItemId: item.id })
      toast.success(t("Uploaded to the client's folder."))
      onChanged()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t("Upload failed"))
    } finally {
      setBusy(null)
    }
  }
  const add = async (names: string[]) => {
    if (!names.length) return
    await api("POST", `${base}/documents`, { names }).catch((e) => toast.error(e instanceof Error ? e.message : t("Couldn't save the change")))
    setName("")
    onChanged()
  }
  const toggle = async (id: string, received: boolean) => {
    await api("PATCH", `${base}/documents/${id}`, { received }).catch(() => toast.error(t("Couldn't save the change")))
    onChanged()
  }
  const remove = async (id: string) => {
    await api("DELETE", `${base}/documents/${id}`)
    onChanged()
  }
  return (
    <SectionCard
      title={t("Documents")}
      icon={FileText}
      action={
        <>
          {docs.length ? <Badge variant={missing ? "warning" : "success"}>{missing ? tp(missing, { one: "{n} missing", other: "{n} missing" }) : t("Complete")}</Badge> : null}
          <Button size="sm" variant="ghost" onClick={async () => navigatePanel(`/app/drive/${await folder()}`)}><FolderOpen /> {t("Folder")}</Button>
        </>
      }
      flush
    >
      {docs.length ? (
        <CardRows>
          {docs.map((d) => (
            <CardRow key={d.id} className="group">
              <button type="button" onClick={() => void toggle(d.id, !d.receivedAt)} aria-label={d.receivedAt ? t("Mark {doc} missing", { doc: d.name }) : t("Mark {doc} received", { doc: d.name })} className={cn("grid size-5 shrink-0 place-items-center rounded-full", d.receivedAt ? "bg-emerald-500 text-white" : "text-muted-foreground")}>
                {d.receivedAt ? <Check className="size-3.5" /> : <CircleDashed className="size-5" />}
              </button>
              <span className="min-w-0 flex-1">
                <span className={cn("block truncate", d.receivedAt && "text-muted-foreground")}>{d.name}</span>
                <span className="text-muted-foreground block text-xs">
                  {d.receivedAt ? t("Received {date}", { date: shortDate(new Date(d.receivedAt).toISOString()) }) : t("Asked {date}", { date: shortDate(new Date(d.requestedAt).toISOString()) })}
                </span>
              </span>
              {d.driveItemId ? (
                <a href={`/app/open/file/${d.driveItemId}`} className="text-muted-foreground hover:text-foreground" aria-label={t("Open the file")}><ExternalLink className="size-4" /></a>
              ) : (
                <Button size="sm" variant="ghost" disabled={busy === d.id} onClick={() => ((target.current = d.id), fileRef.current?.click())}><Upload /> {t("Upload")}</Button>
              )}
              <button type="button" onClick={() => void remove(d.id)} aria-label={t("Remove {doc}", { doc: d.name })} className="text-muted-foreground hover:text-foreground opacity-0 group-hover:opacity-100 focus:opacity-100"><X className="size-4" /></button>
            </CardRow>
          ))}
        </CardRows>
      ) : null}
      {!docs.length ? <CardEmpty>{t("Ask for the documents you need; tick them off as they come.")}</CardEmpty> : null}
      {templates.length ? (
        <div className="border-border/60 flex flex-wrap items-center gap-1.5 border-t px-4 py-2.5">
          <span className="text-muted-foreground text-xs">{t("Checklists:")}</span>
          {templates.map((tpl) => (
            <button key={tpl.name} type="button" onClick={() => void add(tpl.documents)} className="bg-foreground/[0.04] hover:bg-foreground/[0.08] flex items-center gap-1 rounded-full px-2.5 py-1 text-xs"><Plus className="size-3" />{tpl.name}</button>
          ))}
        </div>
      ) : null}
      <InlineAdd label={t("Ask for a document")}>
        {(close) => (
          <form className="grid gap-2" onSubmit={(e) => (e.preventDefault(), name.trim() && void add([name]).then(close))}>
            <Input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder={t("e.g. ID card")} aria-label={t("Document")} />
            <div className="flex items-center gap-2">
              <Button type="button" size="sm" variant="ghost" disabled={busy === "new"} onClick={() => ((target.current = null), fileRef.current?.click())}><Upload /> {t("Upload a file instead")}</Button>
              <div className="ml-auto"><InlineActions onCancel={close} disabled={!name.trim()} /></div>
            </div>
          </form>
        )}
      </InlineAdd>
      <input ref={fileRef} type="file" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void upload(f, target.current) }} />
    </SectionCard>
  )
}

function Dates({ client, onChanged }: { client: Client; onChanged: () => void }) {
  const [label, setLabel] = React.useState("")
  const [date, setDate] = React.useState("")
  const [yearly, setYearly] = React.useState(false)
  const [days, setDays] = React.useState(7)
  const base = `/api/app/crm/clients/${client.id}/dates`
  const today = todayIso(Date.now())
  const add = async () => {
    await api("POST", base, { label: label.trim(), date, yearly, remindDays: days }).catch((e) => toast.error(e instanceof Error ? e.message : t("Couldn't save the change")))
    setLabel("")
    setDate("")
    setYearly(false)
    onChanged()
  }
  return (
    <SectionCard title={t("Dates")} icon={CalendarDays} flush>
      {client.dates.length ? (
        <CardRows>
          {client.dates.map((d) => {
            const due = dateDue(d.date, d.yearly, d.remindDays, today)
            return (
              <CardRow key={d.id} className="group">
                <span className="min-w-0 flex-1">
                  <span className="block truncate">{d.label}</span>
                  <span className="text-muted-foreground block text-xs">{due.occurs}{d.yearly ? ` · ${t("every year")}` : ""} · {tp(d.remindDays, { one: "reminder {n} day before", other: "reminder {n} days before" })}</span>
                </span>
                {due.due ? <Badge variant="warning">{due.daysLeft ? tp(due.daysLeft, { one: "in {n} day", other: "in {n} days" }) : t("today")}</Badge> : null}
                <button type="button" onClick={async () => (await api("DELETE", `${base}/${d.id}`), onChanged())} aria-label={t("Remove {doc}", { doc: d.label })} className="text-muted-foreground hover:text-foreground opacity-0 group-hover:opacity-100 focus:opacity-100"><X className="size-4" /></button>
              </CardRow>
            )
          })}
        </CardRows>
      ) : null}
      {!client.dates.length ? <CardEmpty>{t("A contract's end, a fixed rate ending, a birthday: you're reminded before it.")}</CardEmpty> : null}
      <InlineAdd label={t("Add date")}>
        {(close) => (
          <form className="grid gap-2" onSubmit={(e) => (e.preventDefault(), label.trim() && date && void add().then(close))}>
            <div className="flex gap-2">
              <Input autoFocus value={label} onChange={(e) => setLabel(e.target.value)} placeholder={t("e.g. End of the fixed rate")} aria-label={t("What")} />
              <DatePicker value={date || undefined} onChange={(d) => setDate(d ?? "")} placeholder={t("Date")} aria-label={t("Date")} className="w-40 shrink-0" />
            </div>
            <div className="flex flex-wrap items-center gap-3 text-[13px]">
              <label className="flex items-center gap-2"><Switch checked={yearly} onCheckedChange={setYearly} /> {t("Every year")}</label>
              <label className="text-muted-foreground flex items-center gap-1.5">{t("Remind")}<Input type="number" min={0} max={365} value={days} onChange={(e) => setDays(Math.max(0, Number(e.target.value) || 0))} className="h-7 w-14 text-center" />{t("days before")}</label>
              <div className="ml-auto"><InlineActions onCancel={close} disabled={!label.trim() || !date} /></div>
            </div>
          </form>
        )}
      </InlineAdd>
    </SectionCard>
  )
}
