/**
 * /app/crm on the workspace kit: a sales pipeline board (or list) of deals, companies, tasks, reports and the trash.
 * The deal or company opens in a panel on the right (the whole screen on phones). Addresses: `?view=`,
 * `?deal=<id>`, `?company=<id>`, `?pipeline=<id>`, `?new=1`. Changes from others arrive over the chat socket
 * (`{ type: "crm" }`); with chat off, the board reloads every 30 s.
 */
import * as React from "react"
import { BarChart3, Building2, CheckSquare, Handshake, KanbanSquare, List, Menu, Plus, RotateCcw, Search, Settings2, Trash2, Upload, UserRound, X } from "lucide-react"
import { toast } from "@yusufceng1z/ding-react"
import { EmptyState } from "@/components/app/empty-state"
import { AccountMenu, type MailUser } from "@/components/mailbox/account-menu"
import { useChatSocket } from "@/components/chat/use-chat-socket"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field"
import { InputGroup, InputGroupAddon, InputGroupInput, InputGroupText } from "@/components/ui/input-group"
import { UserAvatar } from "@/components/app/user-avatar"
import { ContactInput } from "./contact-input"
import { Input } from "@/components/ui/input"
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet"
import { SegmentedControl } from "@/components/ui/segmented-control"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { openCommandPalette, useAppCommands } from "@/components/workspace/app-commands"
import { AppFrame } from "@/components/workspace/app-frame"
import { ListBody, ListEmpty, ListRow, ListSearch } from "@/components/workspace/list-pane"
import { Rail, RailAction, RailItem, RailList, RailSection } from "@/components/workspace/rail"
import { ListDetailLayout, SidePanel, SplitView } from "@/components/workspace/split-view"
import { shortcutsPaused, useAppLayout, WORKSPACE_COLORS } from "@/components/workspace/ui"
import { appOn } from "@/config/modules"
import { api } from "@/lib/api-client"
import { columnSum, parseMoney } from "@/lib/crm/rules"
import { t, tp } from "@/lib/i18n/panel"
import { replaceUrl } from "@/lib/panel-history"
import { Board } from "./board"
import { ClientList, ClientPanel, NewClientDialog, type ClientRow } from "./clients"
import { CompanyList, CompanyPanel, NewCompanyForm } from "./companies"
import { DealPanel } from "./deal-panel"
import { Reports } from "./reports"
import { CrmSettings, type SettingsTab } from "./settings"
import { money, NONE, personName, stageColor, type Company, type Deal, type Person, type PipelineJson } from "./shared"
import { TasksView } from "./tasks"
import { CrmView } from "./ui"

export interface CrmAppProps {
  pipelines: PipelineJson[]
  pipelineId: string
  deals: Deal[]
  companies: Company[]
  people: Person[]
  clients: ClientRow[]
  templates: { name: string; documents: string[] }[]
  userId: string
  canManage: boolean
  account: MailUser
}

type View = "board" | "list" | "clients" | "companies" | "tasks" | "reports" | "trash"
const VIEWS: View[] = ["board", "list", "clients", "companies", "tasks", "reports", "trash"]

function readAddress() {
  const p = new URLSearchParams(location.search)
  const view = p.get("view") as View | null
  return { view: view && VIEWS.includes(view) ? view : p.get("company") ? "companies" : p.get("client") ? "clients" : "board", deal: p.get("deal"), company: p.get("company"), client: p.get("client"), isNew: p.get("new") === "1" } as const
}

export function CrmApp(props: CrmAppProps) {
  const [pipelines, setPipelines] = React.useState(props.pipelines)
  const [pipelineId, setPipelineId] = React.useState(props.pipelineId)
  const [deals, setDeals] = React.useState(props.deals)
  const [companies, setCompanies] = React.useState(props.companies)
  const [menuOpen, setMenuOpen] = React.useState(false)
  const [view, setView] = React.useState<View>("board")
  const [dealId, setDealId] = React.useState<string | null>(null)
  const [companyId, setCompanyId] = React.useState<string | null>(null)
  const [clients, setClients] = React.useState(props.clients)
  const [clientId, setClientId] = React.useState<string | null>(null)
  const [addingClient, setAddingClient] = React.useState(false)
  const [trash, setTrash] = React.useState<Deal[] | null>(null)
  const [query, setQuery] = React.useState("")
  const [mine, setMine] = React.useState(false)
  const [creating, setCreating] = React.useState<{ stageId?: string } | null>(null)
  const [addingCompany, setAddingCompany] = React.useState(false)
  const [settings, setSettings] = React.useState<SettingsTab | null>(null)
  const [templates, setTemplates] = React.useState(props.templates)
  const [taskScope, setTaskScope] = React.useState<"mine" | "all">("mine")
  const [reportDays, setReportDays] = React.useState(90)
  const searchRef = React.useRef<HTMLInputElement>(null)
  const { ref: frameRef, desktop } = useAppLayout()
  const pipeline = pipelines.find((p) => p.id === pipelineId) ?? pipelines[0]
  const stages = pipeline?.stages ?? []
  const currency = deals[0]?.currency ?? "EUR"

  // The address is read once on mount and after back/forward; every change below writes it back.
  React.useEffect(() => {
    const read = () => {
      const a = readAddress()
      setView(a.view)
      setDealId(a.deal)
      setCompanyId(a.company)
      setClientId(a.client)
      if (a.isNew) setCreating({})
    }
    read()
    addEventListener("popstate", read)
    return () => removeEventListener("popstate", read)
  }, [])
  React.useEffect(() => {
    const url = new URL(location.href)
    const set = (k: string, v: string | null) => (v ? url.searchParams.set(k, v) : url.searchParams.delete(k))
    set("view", view === "board" ? null : view)
    set("deal", dealId)
    set("company", companyId)
    set("client", clientId)
    set("pipeline", pipelineId === pipelines[0]?.id ? null : pipelineId)
    url.searchParams.delete("new")
    if (url.href !== location.href) replaceUrl(url)
  }, [view, dealId, companyId, clientId, pipelineId, pipelines])

  const reload = React.useCallback(async (id = pipelineId) => {
    const [d, c, p] = await Promise.all([
      api<Deal[]>("GET", `/api/app/crm/deals?pipelineId=${id}&limit=1000`),
      api<Company[]>("GET", "/api/app/crm/companies"),
      api<PipelineJson[]>("GET", "/api/app/crm/pipelines"),
    ])
    setDeals(d)
    setCompanies(c)
    setPipelines(p)
    void api<ClientRow[]>("GET", "/api/app/crm/clients").then(setClients, () => {})
    void api<{ templates: { name: string; documents: string[] }[] }>("GET", "/api/app/crm/settings").then((s) => setTemplates(s.templates), () => {})
  }, [pipelineId])
  const loadTrash = React.useCallback(() => void api<Deal[]>("GET", `/api/app/crm/deals?trash=1&pipelineId=${pipelineId}`).then(setTrash, () => setTrash([])), [pipelineId])
  React.useEffect(() => {
    if (view === "trash") loadTrash()
  }, [view, loadTrash])

  const live = appOn("chat")
  useChatSocket(
    (e) => {
      if (e.type !== "crm" || e.by === props.userId) return
      if (e.deleted) return setDeals((l) => l.filter((d) => !e.dealIds.includes(d.id)))
      void api<Deal[]>("GET", `/api/app/crm/deals?pipelineId=${pipelineId}&ids=${e.dealIds.join(",")}`).then((fresh) =>
        setDeals((l) => [...l.filter((d) => !fresh.some((f) => f.id === d.id)), ...fresh]),
      )
    },
    () => void reload(),
    live,
  )
  React.useEffect(() => {
    if (live) return
    const timer = setInterval(() => document.visibilityState === "visible" && void reload().catch(() => {}), 30_000)
    return () => clearInterval(timer)
  }, [live, reload])

  const merge = (d: Deal) => setDeals((l) => (l.some((x) => x.id === d.id) ? l.map((x) => (x.id === d.id ? d : x)) : [d, ...l]))
  const patch = async (id: string, body: Record<string, unknown>) => {
    const before = deals.find((d) => d.id === id)
    if (before) merge({ ...before, ...(body as Partial<Deal>), updatedAt: Date.now() })
    try {
      merge(await api<Deal>("PATCH", `/api/app/crm/deals/${id}`, body))
    } catch (e) {
      if (before) merge(before)
      toast.error(e instanceof Error ? e.message : t("Couldn't save the change"))
    }
  }
  const trashDeal = async (id: string) => {
    setDeals((l) => l.filter((d) => d.id !== id))
    setDealId(null)
    await api("DELETE", `/api/app/crm/deals/${id}`)
    toast.success(t("Moved to the trash."), { action: { label: t("Undo"), onClick: () => void api("POST", "/api/app/crm/deals/batch", { ids: [id], action: "restore" }).then(() => reload()) } })
  }
  const create = async (body: Record<string, unknown>) => {
    try {
      const d = await api<Deal>("POST", "/api/app/crm/deals", { pipelineId, ...body })
      merge(d)
      if (d.companyId && !companies.some((c) => c.id === d.companyId)) void api<Company[]>("GET", "/api/app/crm/companies").then(setCompanies)
      return d
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t("Couldn't add the deal"))
      return null
    }
  }
  const openDeal = (id: string) => (setCompanyId(null), setClientId(null), setDealId(id))
  const openClient = (id: string) => (setView("clients"), setDealId(null), setCompanyId(null), setClientId(id))
  const go = (v: View) => (setMenuOpen(false), setView(v), setDealId(null), setCompanyId(null), setClientId(null))
  const mergeClient = (c: ClientRow) => setClients((l) => (l.some((x) => x.id === c.id) ? l.map((x) => (x.id === c.id ? { ...x, ...c } : x)) : [c, ...l]))

  const q = query.trim().toLowerCase()
  // Due first, then missing documents, then by name.
  const shownClients = clients
    .filter((c) => (!mine || c.ownerId === props.userId) && (!q || c.name.toLowerCase().includes(q) || c.email.includes(q) || c.phone.includes(q)))
    .sort((a, b) => Number(b.due) - Number(a.due) || Number(!!b.missingDocs) - Number(!!a.missingDocs) || a.name.localeCompare(b.name))
  const shown = deals.filter((d) => (!mine || d.ownerId === props.userId) && (!q || d.title.toLowerCase().includes(q) || d.companyName?.toLowerCase().includes(q) || d.people.some((p) => p.email.includes(q) || p.name.toLowerCase().includes(q))))
  const openDealRow = deals.find((d) => d.id === dealId) ?? trash?.find((d) => d.id === dealId) ?? null
  const panelOpen = !!(openDealRow || companyId || clientId)
  const closeDetails = React.useCallback(() => {
    setDealId(null)
    setCompanyId(null)
    setClientId(null)
  }, [])

  // Shortcuts: c new deal, / search, Esc closes the panel.
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (shortcutsPaused(e)) return
      if (e.key === "c" && !e.metaKey && !e.ctrlKey) (e.preventDefault(), setCreating({}))
      else if (e.key === "/") (e.preventDefault(), searchRef.current?.focus())
      else if (e.key === "Escape" && panelOpen) closeDetails()
    }
    addEventListener("keydown", onKey)
    return () => removeEventListener("keydown", onKey)
  }, [panelOpen, closeDetails])

  useAppCommands({
    placeholder: t("Search deals and companies or run a command…"),
    groups: (typed) => {
      const s = typed.trim().toLowerCase()
      return [
        ...(s
          ? [
              { heading: t("Deals"), items: deals.filter((d) => d.title.toLowerCase().includes(s)).slice(0, 8).map((d) => ({ id: `deal:${d.id}`, label: d.title, description: d.companyName ?? undefined, icon: <Handshake />, alwaysShow: true, onSelect: () => openDeal(d.id) })) },
              { heading: t("Companies"), items: companies.filter((c) => c.name.toLowerCase().includes(s) || c.domain.includes(s)).slice(0, 5).map((c) => ({ id: `co:${c.id}`, label: c.name, description: c.domain, icon: <Building2 />, alwaysShow: true, onSelect: () => (setView("companies"), setDealId(null), setCompanyId(c.id)) })) },
            ]
          : []),
        {
          heading: t("CRM"),
          items: [
            { id: "crm-new", label: t("New deal"), icon: <Plus />, shortcut: "C", onSelect: () => setCreating({}) },
            { id: "crm-board", label: t("Pipeline"), icon: <KanbanSquare />, onSelect: () => go("board") },
            { id: "crm-tasks", label: t("My tasks"), icon: <CheckSquare />, onSelect: () => go("tasks") },
            { id: "crm-reports", label: t("Reports"), icon: <BarChart3 />, onSelect: () => go("reports") },
            { id: "crm-import", label: t("Import deals"), icon: <Upload />, onSelect: () => setSettings("import") },
          ],
        },
      ]
    },
  })

  const openCount = deals.filter((d) => stages.find((s) => s.id === d.stageId)?.kind === "open").length
  const rail = (
    <Rail label={t("CRM")} footer={desktop ? <AccountMenu user={props.account} canManage={props.canManage} /> : undefined}>
      <RailAction icon={Plus} label={t("New deal")} shortcut="C" onClick={() => (setMenuOpen(false), setCreating({}))} />
      <RailList>
        <RailItem icon={KanbanSquare} label={t("Pipeline")} count={openCount} active={view === "board"} onClick={() => go("board")} />
        <RailItem icon={List} label={t("List")} active={view === "list"} onClick={() => go("list")} />
        <RailItem icon={UserRound} label={t("Clients")} count={clients.filter((c) => c.due).length || undefined} active={view === "clients"} onClick={() => go("clients")} />
        <RailItem icon={Building2} label={t("Companies")} count={companies.length} active={view === "companies"} onClick={() => go("companies")} />
        <RailItem icon={CheckSquare} label={t("My tasks")} active={view === "tasks"} onClick={() => go("tasks")} />
        <RailItem icon={BarChart3} label={t("Reports")} active={view === "reports"} onClick={() => go("reports")} />
        <RailItem icon={Trash2} label={t("Trash")} active={view === "trash"} onClick={() => go("trash")} />
      </RailList>
      <RailSection title={t("Pipelines")}>
        <RailList>
          {pipelines.map((p, i) => (
            <RailItem key={p.id} leading={<span className="size-2 rounded-full" style={{ background: WORKSPACE_COLORS[i % WORKSPACE_COLORS.length] }} />} label={p.name} active={p.id === pipelineId} onClick={() => switchPipeline(p.id)} />
          ))}
          <RailItem icon={Settings2} label={t("Stages and settings")} active={false} onClick={() => (setMenuOpen(false), setSettings("pipeline"))} />
        </RailList>
      </RailSection>
    </Rail>
  )
  const switchPipeline = (id: string) => {
    setMenuOpen(false)
    setPipelineId(id)
    setDealId(null)
    void api<Deal[]>("GET", `/api/app/crm/deals?pipelineId=${id}&limit=1000`).then(setDeals, () => {})
  }

  const ownerFilter = (
    <SegmentedControl
      size="sm"
      value={mine ? "mine" : "all"}
      onValueChange={(v) => setMine(v === "mine")}
      options={[{ value: "all", label: t("Everyone's") }, { value: "mine", label: t("Mine") }]}
      aria-label={t("Whose")}
    />
  )
  const actions = (
    <>
      {view === "clients" ? (
        <Button size="sm" onClick={() => setAddingClient(true)}><Plus /> {t("New client")}</Button>
      ) : view === "companies" ? (
        <Button size="sm" onClick={() => setAddingCompany(true)}><Plus /> {t("Add company")}</Button>
      ) : view === "board" || view === "list" ? (
        <Button size="sm" onClick={() => setCreating({})}><Plus /> {t("New deal")}</Button>
      ) : null}
      <Button variant="ghost" size="icon-sm" aria-label={t("Commands (⌘K)")} title={t("Commands (⌘K)")} onClick={openCommandPalette}><Search /></Button>
      {desktop ? null : (
        <>
          <Button variant="ghost" size="icon-sm" aria-label={t("CRM menu")} onClick={() => setMenuOpen(true)}><Menu /></Button>
          <AccountMenu user={props.account} canManage={props.canManage} compact />
        </>
      )}
    </>
  )
  const search = (placeholder: string) => (
    <div className="w-full @xl:max-w-64"><ListSearch ref={searchRef} value={query} onChange={setQuery} placeholder={placeholder} /></div>
  )

  const listOfDeals = (list: Deal[], inTrash = false) => (
    <ListBody>
      {list.length ? (
        list.map((d) => {
          const stage = stages.find((s) => s.id === d.stageId)
          return (
            <ListRow
              key={d.id}
              rowId={d.id}
              color={WORKSPACE_COLORS[Math.max(0, stages.indexOf(stage!)) % WORKSPACE_COLORS.length]!}
              selected={dealId === d.id}
              title={d.title}
              meta={<span className="text-xs tabular-nums">{d.value ? money(d.value, d.currency) : ""}</span>}
              snippet={[stage?.name, d.companyName, personName(props.people, d.ownerId)].filter(Boolean).join(" · ")}
              onClick={() => openDeal(d.id)}
              actions={inTrash
                ? [{ label: t("Restore"), icon: RotateCcw, onSelect: () => void api("POST", "/api/app/crm/deals/batch", { ids: [d.id], action: "restore" }).then(() => (loadTrash(), reload())) },
                   { label: t("Delete for good"), icon: Trash2, destructive: true, confirm: { title: t("Delete {name} for good?", { name: d.title }), description: t("This can't be undone.") }, onSelect: () => void api("DELETE", `/api/app/crm/deals/${d.id}?purge=1`).then(loadTrash) }]
                : [{ label: t("Move to trash"), icon: Trash2, onSelect: () => void trashDeal(d.id) }]}
            />
          )
        })
      ) : (
        <ListEmpty
          icon={inTrash ? <Trash2 /> : <Handshake />}
          title={inTrash ? t("The trash is empty") : deals.length ? t("No deals match") : t("No deals yet")}
          description={inTrash ? t("Deals stay here for 30 days.") : deals.length ? undefined : t("Add a deal, import a CSV, or add one from an e-mail's sender.")}
        />
      )}
    </ListBody>
  )

  const total = columnSum(shown.filter((d) => stages.find((s) => s.id === d.stageId)?.kind === "open"), { probability: 100 })
  const dealsSubtitle = t("{n} open · {total}", { n: total.count, total: money(total.total, currency) })
  const main =
    view === "tasks" ? (
      <CrmView title={t("Tasks")} actions={actions} filters={<SegmentedControl size="sm" value={taskScope} onValueChange={setTaskScope} options={[{ value: "mine", label: t("Mine") }, { value: "all", label: t("Everyone's") }]} aria-label={t("Whose tasks")} />}>
        <TasksView scope={taskScope} people={props.people} onOpenDeal={openDeal} />
      </CrmView>
    ) : view === "reports" ? (
      <CrmView title={t("Reports")} subtitle={pipeline?.name} actions={actions} filters={<SegmentedControl size="sm" value={String(reportDays)} onValueChange={(v) => setReportDays(Number(v))} options={[30, 90, 365].map((p) => ({ value: String(p), label: t("{n} days", { n: p }) }))} aria-label={t("Period")} />}>
        <Reports pipelineId={pipelineId} days={reportDays} people={props.people} />
      </CrmView>
    ) : view === "clients" ? (
      <CrmView
        title={t("Clients")}
        subtitle={t("{due} to contact · {missing} missing documents", { due: shownClients.filter((c) => c.due).length, missing: shownClients.reduce((s, c) => s + c.missingDocs, 0) })}
        actions={actions}
        filters={<>{search(t("Search clients"))}{ownerFilter}</>}
        fill
      >
        <ClientList clients={shownClients} selectedId={clientId} people={props.people} onOpen={openClient} />
      </CrmView>
    ) : view === "companies" ? (
      <CrmView title={t("Companies")} subtitle={tp(companies.length, { one: "{n} company", other: "{n} companies" })} actions={actions} filters={search(t("Search companies"))} fill>
        <CompanyList companies={companies} query={query} selectedId={companyId} currency={currency} onOpen={(id) => (setDealId(null), setClientId(null), setCompanyId(id))} />
      </CrmView>
    ) : view === "trash" ? (
      <CrmView title={t("Trash")} actions={actions} fill>
        {listOfDeals(trash ?? [], true)}
      </CrmView>
    ) : (
      <CrmView title={pipeline?.name ?? t("Pipeline")} subtitle={dealsSubtitle} actions={actions} filters={<>{search(t("Search deals"))}{ownerFilter}</>} fill>
        {view === "board" ? (
          <Board
            stages={stages}
            deals={shown}
            people={props.people}
            currency={currency}
            selectedId={dealId}
            onOpen={(d) => openDeal(d.id)}
            onMove={(d, stageId, position) => void patch(d.id, { stageId, position })}
            onAdd={(stageId, title) => void create({ title, stageId })}
          />
        ) : (
          listOfDeals([...shown].sort((a, b) => b.updatedAt - a.updatedAt))
        )}
      </CrmView>
    )

  const panel = openDealRow ? (
    <DealPanel
      key={openDealRow.id}
      deal={openDealRow}
      stages={stages}
      people={props.people}
      companies={companies}
      onPatch={(body) => patch(openDealRow.id, body)}
      onChanged={(d) => (merge(d), d.companyId && !companies.some((c) => c.id === d.companyId) && void api<Company[]>("GET", "/api/app/crm/companies").then(setCompanies))}
      onTrash={() => void trashDeal(openDealRow.id)}
      onBack={closeDetails}
      onOpenCompany={(id) => (setView("companies"), setDealId(null), setClientId(null), setCompanyId(id))}
    />
  ) : clientId ? (
    <ClientPanel
      key={clientId}
      id={clientId}
      people={props.people}
      stages={stages}
      templates={templates}
      onBack={closeDetails}
      onChanged={mergeClient}
      onRemoved={(id) => (setClients((l) => l.filter((c) => c.id !== id)), setClientId(null))}
      onOpenDeal={(d) => openDeal(d.id)}
      onNewDeal={async (c) => {
        const d = await create({ title: c.name, contactIds: [c.id] })
        if (d) openDeal(d.id)
      }}
    />
  ) : companyId ? (
    <CompanyPanel
      key={companyId}
      id={companyId}
      deals={deals}
      stages={stages}
      people={props.people}
      onBack={closeDetails}
      onOpenDeal={(d) => openDeal(d.id)}
      onChanged={(c) => setCompanies((l) => l.map((x) => (x.id === c.id ? { ...x, ...c } : x)))}
      onDeleted={(id) => (setCompanies((l) => l.filter((c) => c.id !== id)), setCompanyId(null))}
    />
  ) : null

  const splitList = view === "list" || view === "clients" || view === "companies" || view === "trash"

  return (
    <AppFrame ref={frameRef}>
      {desktop ? rail : null}
      <div className="flex min-h-0 min-w-0 flex-1">
        {desktop && splitList ? (
          <SplitView list={main} showDetail={panelOpen} detail={panel ?? (
            <div className="grid h-full place-items-center p-6">
              <EmptyState
                variant="plain"
                density="dense"
                icon={view === "clients" ? <UserRound /> : view === "companies" ? <Building2 /> : view === "trash" ? <Trash2 /> : <Handshake />}
                title={t("No record open")}
              />
            </div>
          )} />
        ) : desktop ? (
          <>
            <div className="min-w-0 flex-1 overflow-hidden">{main}</div>
            <SidePanel open={panelOpen} width={440}>{panel}</SidePanel>
          </>
        ) : (
          <div className="min-w-0 flex-1">
            <ListDetailLayout list={main} detail={panel} showDetail={panelOpen} split={false} wide={false} />
          </div>
        )}
      </div>
      <Sheet open={menuOpen && !desktop} onOpenChange={setMenuOpen}>
        <SheetContent side="left" showCloseButton={false} className="w-[85vw] max-w-xs gap-0 p-0 pt-[env(safe-area-inset-top)] [&>div]:!w-full [&>div]:border-r-0">
          <SheetTitle className="sr-only">{t("CRM menu")}</SheetTitle>
          {rail}
        </SheetContent>
      </Sheet>
      <NewDeal open={!!creating} stageId={creating?.stageId} stages={stages} companies={companies} currency={currency} onOpenChange={(o) => !o && setCreating(null)} onCreate={async (body) => {
        const d = await create(body)
        if (d) (setCreating(null), openDeal(d.id))
      }} />
      <NewClientDialog open={addingClient} onOpenChange={setAddingClient} templates={templates.map((x) => x.name)} people={props.people} userId={props.userId} onCreated={(c) => (mergeClient(c), setAddingClient(false), openClient(c.id))} />
      <Dialog open={addingCompany} onOpenChange={setAddingCompany}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>{t("Add company")}</DialogTitle>
            <DialogDescription>{t("People with an address at its domain join it.")}</DialogDescription>
          </DialogHeader>
          <NewCompanyForm onCancel={() => setAddingCompany(false)} onCreated={(c) => (setCompanies((l) => [...l, c].sort((a, b) => a.name.localeCompare(b.name))), setAddingCompany(false), setCompanyId(c.id))} />
        </DialogContent>
      </Dialog>
      {pipeline ? (
        <CrmSettings open={!!settings} tab={settings ?? "pipeline"} onOpenChange={(o) => !o && setSettings(null)} pipeline={pipeline} people={props.people} canManage={props.canManage} onSaved={() => void reload()} />
      ) : null}
    </AppFrame>
  )
}

function NewDeal({ open, stageId, stages, companies, currency, onOpenChange, onCreate }: {
  open: boolean
  stageId?: string
  stages: PipelineJson["stages"]
  companies: Company[]
  currency: string
  onOpenChange: (open: boolean) => void
  onCreate: (body: Record<string, unknown>) => Promise<void>
}) {
  const [title, setTitle] = React.useState("")
  const [value, setValue] = React.useState("")
  const [contact, setContact] = React.useState<{ email: string; name?: string } | null>(null)
  const [companyId, setCompanyId] = React.useState<string | null>(null)
  const [stage, setStage] = React.useState(stageId ?? "")
  const [busy, setBusy] = React.useState(false)
  React.useEffect(() => {
    if (!open) return
    setTitle("")
    setValue("")
    setContact(null)
    setCompanyId(null)
    setStage(stageId ?? stages.find((s) => s.kind === "open")?.id ?? "")
  }, [open, stageId, stages])
  const open_ = stages.filter((s) => s.kind === "open")
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t("New deal")}</DialogTitle>
          <DialogDescription>{t("Only the name is needed; the rest can wait.")}</DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-5"
          onSubmit={async (e) => {
            e.preventDefault()
            setBusy(true)
            await onCreate({ title: title.trim(), value: parseMoney(value) ?? 0, stageId: stage || undefined, contactEmail: contact?.email, contactName: contact?.name, companyId: companyId ?? undefined, source: "manual" })
            setBusy(false)
          }}
        >
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="deal-new-title">{t("Deal name")}</FieldLabel>
              <Input id="deal-new-title" autoFocus required autoComplete="off" value={title} onChange={(e) => setTitle(e.target.value)} placeholder={t("e.g. Website redesign for Acme")} />
            </Field>
            <Field>
              <FieldLabel>{t("Stage")}</FieldLabel>
              <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={t("Stage")}>
                {open_.map((s) => (
                  <button key={s.id} type="button" role="radio" aria-checked={stage === s.id} onClick={() => setStage(s.id)} className="hover:bg-foreground/[0.04] aria-checked:border-primary aria-checked:bg-primary/5 flex items-center gap-1.5 rounded-full border px-3 py-1 text-[13px]">
                    <span className="size-2 rounded-full" style={{ background: stageColor(stages, s.id) }} />
                    {s.name}
                  </button>
                ))}
              </div>
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="deal-new-value">{t("Value")}</FieldLabel>
                <InputGroup>
                  <InputGroupInput id="deal-new-value" inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} placeholder="0" className="tabular-nums" />
                  <InputGroupAddon align="inline-end"><InputGroupText>{currency}</InputGroupText></InputGroupAddon>
                </InputGroup>
              </Field>
              <Field>
                <FieldLabel htmlFor="deal-new-company">{t("Company")}</FieldLabel>
                <Select value={companyId ?? NONE} onValueChange={(v) => setCompanyId(v === NONE ? null : v)}>
                  <SelectTrigger id="deal-new-company" className="w-full"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE}><span className="text-muted-foreground">{t("From the contact's domain")}</span></SelectItem>
                    {companies.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              </Field>
            </div>
            <Field>
              <FieldLabel htmlFor="deal-new-contact">{t("Contact")}</FieldLabel>
              {contact ? (
                <div className="flex h-9 items-center gap-2 rounded-md border px-2.5 text-sm">
                  <UserAvatar seed={contact.email} size={20} />
                  <span className="min-w-0 flex-1 truncate">{contact.name || contact.email}{contact.name ? <span className="text-muted-foreground"> · {contact.email}</span> : null}</span>
                  <button type="button" onClick={() => setContact(null)} aria-label={t("Remove {name}", { name: contact.name || contact.email })} className="text-muted-foreground hover:text-foreground"><X className="size-4" /></button>
                </div>
              ) : (
                <ContactInput id="deal-new-contact" onPick={(email, name) => setContact({ email, name })} />
              )}
              <FieldDescription>{t("They become a contact if they aren't one; their company is found from the domain.")}</FieldDescription>
            </Field>
          </FieldGroup>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>{t("Cancel")}</Button>
            <Button type="submit" disabled={busy || !title.trim()}>{t("Add deal")}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
