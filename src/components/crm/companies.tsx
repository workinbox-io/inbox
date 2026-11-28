/** Companies: the list (open deals and their value, people) and one company with its people, deals and mail. */
import * as React from "react"
import { Building2, Factory, Globe, Handshake, Trash2, Users } from "lucide-react"
import { toast } from "@yusufceng1z/ding-react"
import { UserAvatar } from "@/components/app/user-avatar"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { ActionMenuButton } from "@/components/workspace/action-menu"
import { DetailHeader } from "@/components/workspace/detail-header"
import { ListBody, ListEmpty, ListRow } from "@/components/workspace/list-pane"
import { WORKSPACE_COLORS } from "@/components/workspace/ui"
import { api } from "@/lib/api-client"
import { t, tp } from "@/lib/i18n/panel"
import { Timeline } from "./deal-panel"
import { CardRow, CardRows, LoadingRows, PanelBody, PanelTitle, Properties, Property, SectionCard, TextProperty } from "./ui"
import { DialogFooter } from "@/components/ui/dialog"
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field"
import { money, type Company, type Deal, type Person, type Stage, type TimelineItem } from "./shared"

type Full = Company & { contacts: { id: string; name: string; title: string; emails: { value: string }[] }[] }

export function CompanyList({ companies, query, selectedId, currency, onOpen }: { companies: Company[]; query: string; selectedId: string | null; currency: string; onOpen: (id: string) => void }) {
  const q = query.trim().toLowerCase()
  const shown = q ? companies.filter((c) => c.name.toLowerCase().includes(q) || c.domain.includes(q)) : companies
  return (
    <ListBody>
      {shown.length ? (
        shown.map((c, i) => (
          <ListRow
            key={c.id}
            rowId={c.id}
            selected={selectedId === c.id}
            color={WORKSPACE_COLORS[i % WORKSPACE_COLORS.length]!}
            title={c.name}
            meta={c.openDeals ? <span className="text-xs tabular-nums">{money(c.openValue, currency)}</span> : null}
            snippet={[c.domain, c.openDeals ? tp(c.openDeals, { one: "{n} open deal", other: "{n} open deals" }) : null, c.people ? tp(c.people, { one: "{n} person", other: "{n} people" }) : null].filter(Boolean).join(" · ")}
            onClick={() => onOpen(c.id)}
          />
        ))
      ) : (
        <ListEmpty icon={<Building2 />} title={companies.length ? t("No companies match") : t("No companies yet")} description={companies.length ? undefined : t("Companies are made from the domains of the people on your deals, or add one.")} />
      )}
    </ListBody>
  )
}

export function CompanyPanel({ id, deals, stages, people, onBack, onOpenDeal, onChanged, onDeleted }: {
  id: string
  deals: Deal[]
  stages: Stage[]
  people: Person[]
  onBack: () => void
  onOpenDeal: (d: Deal) => void
  onChanged: (c: Company) => void
  onDeleted: (id: string) => void
}) {
  const [c, setC] = React.useState<Full | null>(null)
  const [timeline, setTimeline] = React.useState<TimelineItem[] | null>(null)
  React.useEffect(() => {
    setC(null)
    setTimeline(null)
    void api<Full>("GET", `/api/app/crm/companies/${id}`).then(setC, () => toast.error(t("Company not found")))
    void api<TimelineItem[]>("GET", `/api/app/crm/companies/${id}/timeline`).then(setTimeline, () => setTimeline([]))
  }, [id])
  if (!c) return (
    <div className="flex h-full min-h-0 flex-col">
      <DetailHeader onBack={onBack} backLabel={t("Back to companies")} closeLabel={t("Close details")} heading={<span className="text-sm font-medium">{t("Company")}</span>} />
      <PanelBody><SectionCard><LoadingRows rows={4} /></SectionCard></PanelBody>
    </div>
  )
  const save = async (patch: Partial<Pick<Company, "name" | "domain" | "industry" | "note" | "website">>) => {
    try {
      const next = await api<Full>("PATCH", `/api/app/crm/companies/${id}`, patch)
      setC(next)
      onChanged(next)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t("Couldn't save the change"))
    }
  }
  const remove = async () => {
    await api("DELETE", `/api/app/crm/companies/${id}`)
    onDeleted(id)
  }
  const theirs = deals.filter((d) => d.companyId === id)
  return (
    <div className="flex h-full min-h-0 flex-col">
      <DetailHeader onBack={onBack} backLabel={t("Back to companies")} closeLabel={t("Close details")} heading={
        <PanelTitle
          leading={<UserAvatar seed={c.domain ? `x@${c.domain}` : c.name} size={32} />}
          title={<InlineText className="truncate text-lg font-semibold tracking-tight" label={t("Company name")} value={c.name} onCommit={(name) => name && void save({ name })} />}
          meta={<>{c.domain ? <a href={c.website || `https://${c.domain}`} target="_blank" rel="noreferrer" className="flex items-center gap-1 hover:underline"><Globe className="size-3" />{c.domain}</a> : null}{c.openDeals ? <span>· {tp(c.openDeals, { one: "{n} open deal", other: "{n} open deals" })}</span> : null}</>}
        />
      }>
        <div className="flex shrink-0">
          <ActionMenuButton label={t("More")} actions={[{ label: t("Delete company"), icon: Trash2, destructive: true, confirm: { title: t("Delete {name}?", { name: c.name }), description: t("Its deals and people stay, without the company."), confirmLabel: t("Delete") }, onSelect: () => void remove() }]} />
        </div>
      </DetailHeader>
      <PanelBody>
        <SectionCard>
          <Properties>
            <Property icon={Globe} label={t("Domain")} htmlFor="co-domain">
              <TextProperty id="co-domain" value={c.domain} placeholder={t("acme.com")} onCommit={(domain) => void save({ domain })} />
            </Property>
            <Property icon={Factory} label={t("Industry")} htmlFor="co-industry">
              <TextProperty id="co-industry" value={c.industry} onCommit={(industry) => void save({ industry })} />
            </Property>
          </Properties>
          <div className="mt-2"><NoteField value={c.note} onCommit={(note) => void save({ note })} /></div>
        </SectionCard>
        <SectionCard title={t("People")} icon={Users} flush>
          {c.contacts.length ? (
            <CardRows>
              {c.contacts.map((p) => (
                <CardRow key={p.id}>
                  <UserAvatar seed={p.emails[0]?.value ?? p.id} size={24} />
                  <a href={`/app/contacts/${p.id}`} className="min-w-0 flex-1 truncate hover:underline">{p.name || p.emails[0]?.value}</a>
                  {p.title ? <span className="text-muted-foreground truncate text-xs">{p.title}</span> : null}
                </CardRow>
              ))}
            </CardRows>
          ) : (
            <p className="text-muted-foreground p-4 text-sm">{t("People with an address at the domain join on their own.")}</p>
          )}
        </SectionCard>
        <SectionCard title={t("Deals")} icon={Handshake} flush>
          {theirs.length ? (
            <CardRows>
              {theirs.map((d) => (
                <li key={d.id}>
                  <button type="button" onClick={() => onOpenDeal(d)} className="hover:bg-foreground/[0.03] flex min-h-11 w-full items-center justify-between gap-2 px-4 py-2 text-left text-sm">
                    <span className="truncate">{d.title}</span>
                    <span className="text-muted-foreground shrink-0 text-xs">{stages.find((s) => s.id === d.stageId)?.name} · {money(d.value, d.currency)}</span>
                  </button>
                </li>
              ))}
            </CardRows>
          ) : (
            <p className="text-muted-foreground p-4 text-sm">{t("No deals in this pipeline.")}</p>
          )}
        </SectionCard>
        <SectionCard title={t("Timeline")}>
          <Timeline items={timeline} stages={stages} people={people} />
        </SectionCard>
      </PanelBody>
    </div>
  )
}

function InlineText({ value, onCommit, label, className, input }: { value: string; onCommit: (v: string) => void; label: string; className?: string; input?: boolean }) {
  const [draft, setDraft] = React.useState(value)
  React.useEffect(() => setDraft(value), [value])
  const props = { "aria-label": label, value: draft, onChange: (e: React.ChangeEvent<HTMLInputElement>) => setDraft(e.target.value), onBlur: () => draft.trim() !== value && onCommit(draft.trim()), onKeyDown: (e: React.KeyboardEvent<HTMLInputElement>) => e.key === "Enter" && e.currentTarget.blur() }
  return input ? <Input {...props} className="h-8" /> : <input {...props} className={`w-full bg-transparent outline-none ${className ?? ""}`} />
}

function NoteField({ value, onCommit }: { value: string; onCommit: (v: string) => void }) {
  const [draft, setDraft] = React.useState(value)
  React.useEffect(() => setDraft(value), [value])
  return <Textarea aria-label={t("Notes")} placeholder={t("Notes about the company")} rows={3} className="resize-none border-transparent bg-transparent shadow-none hover:bg-foreground/[0.03] focus-visible:bg-background dark:bg-transparent" value={draft} onChange={(e) => setDraft(e.target.value)} onBlur={() => draft !== value && onCommit(draft)} />
}

export function NewCompanyForm({ onCreated, onCancel }: { onCreated: (c: Company) => void; onCancel: () => void }) {
  const [name, setName] = React.useState("")
  const [domain, setDomain] = React.useState("")
  return (
    <form
      className="grid gap-5"
      onSubmit={async (e) => {
        e.preventDefault()
        try {
          onCreated(await api<Company>("POST", "/api/app/crm/companies", { name: name.trim(), domain: domain.trim() || undefined }))
        } catch (err) {
          toast.error(err instanceof Error ? err.message : t("Couldn't add the company"))
        }
      }}
    >
      <FieldGroup>
        <Field>
          <FieldLabel htmlFor="co-new-name">{t("Company name")}</FieldLabel>
          <Input id="co-new-name" autoFocus required autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} placeholder={t("e.g. Acme")} />
        </Field>
        <Field>
          <FieldLabel htmlFor="co-new-domain">{t("Domain")}</FieldLabel>
          <Input id="co-new-domain" autoComplete="off" value={domain} onChange={(e) => setDomain(e.target.value)} placeholder="acme.com" />
          <FieldDescription>{t("People with an address at it join the company.")}</FieldDescription>
        </Field>
      </FieldGroup>
      <DialogFooter>
        <Button type="button" variant="ghost" onClick={onCancel}>{t("Cancel")}</Button>
        <Button type="submit" disabled={!name.trim()}>{t("Add company")}</Button>
      </DialogFooter>
    </form>
  )
}
