/** Mail's sender panel: the sender's deals (by any of their contact's addresses) and "Add deal" from the thread. */
import * as React from "react"
import { Handshake, Plus, UserRound } from "lucide-react"
import { toast } from "@yusufceng1z/ding-react"
import { api } from "@/lib/api-client"
import { t } from "@/lib/i18n/panel"
import { navigatePanel } from "@/lib/panel-history"
import { money, type Deal } from "./shared"

export function SenderDeals({ email, name, subject, heading = true }: { email: string; name: string | null; subject: string; heading?: boolean }) {
  const [deals, setDeals] = React.useState<Deal[] | null>(null)
  const [client, setClient] = React.useState<{ id: string; due: boolean } | null | undefined>(undefined)
  React.useEffect(() => {
    void api<{ id: string; email: string; due: boolean }[]>("GET", `/api/app/crm/clients?status=all&q=${encodeURIComponent(email)}`).then(
      (r) => setClient(Array.isArray(r) ? (r.find((c) => c.email === email.toLowerCase()) ?? null) : null),
      () => setClient(null),
    )
    setDeals(null)
    void api<Deal[]>("GET", `/api/app/crm/deals?email=${encodeURIComponent(email)}&limit=20`).then((r) => setDeals(Array.isArray(r) ? r : []), () => setDeals([]))
  }, [email])
  const add = async () => {
    try {
      const d = await api<Deal>("POST", "/api/app/crm/deals", { title: subject.replace(/^((re|fwd?|odp|pd):\s*)+/i, "").trim() || name || email, contactEmail: email, contactName: name ?? undefined, source: "mail" })
      navigatePanel(`/app/crm?deal=${d.id}`)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t("Couldn't add the deal"))
    }
  }
  const addClient = async () => {
    try {
      const c = await api<{ id: string }>("POST", "/api/app/crm/clients", { email, name: name ?? undefined })
      navigatePanel(`/app/crm?view=clients&client=${c.id}`)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t("Couldn't add the client"))
    }
  }
  if (!deals) return null
  return (
    <div className="grid gap-1">
      {heading ? <h2 className="text-muted-foreground px-2 text-xs font-medium">{t("CRM")}</h2> : null}
      <ul className="grid gap-px text-[13px]">
        {client === undefined ? null : client ? (
          <li>
            <a href={`/app/crm?view=clients&client=${client.id}`} className="hover:bg-foreground/[0.035] flex h-8 items-center gap-2.5 rounded-md px-2">
              <UserRound className="text-muted-foreground size-4 shrink-0" />
              <span className="min-w-0 flex-1 truncate">{t("Client card")}</span>
              {client.due ? <span className="text-destructive text-xs">{t("Due")}</span> : null}
            </a>
          </li>
        ) : (
          <li>
            <button type="button" onClick={() => void addClient()} className="hover:bg-foreground/[0.035] flex h-8 w-full items-center gap-2.5 rounded-md px-2 text-left font-medium">
              <UserRound className="text-muted-foreground size-4" /> {t("Add as client")}
            </button>
          </li>
        )}
        {deals.map((d) => (
          <li key={d.id}>
            <a href={`/app/crm?deal=${d.id}`} className="hover:bg-foreground/[0.035] flex h-8 items-center gap-2.5 rounded-md px-2">
              <Handshake className="text-muted-foreground size-4 shrink-0" />
              <span className="min-w-0 flex-1 truncate">{d.title}</span>
              <span className="text-muted-foreground shrink-0 text-xs tabular-nums">{d.value ? money(d.value, d.currency) : ""}</span>
            </a>
          </li>
        ))}
        <li>
          <button type="button" onClick={() => void add()} className="hover:bg-foreground/[0.035] flex h-8 w-full items-center gap-2.5 rounded-md px-2 text-left font-medium">
            <Plus className="text-muted-foreground size-4" /> {t("Add deal")}
          </button>
        </li>
      </ul>
    </div>
  )
}
