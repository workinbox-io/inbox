/** The pipeline's reports (lib/server/crm/reports.ts): KPIs, the funnel, the forecast by month, owners, lost reasons. */
import * as React from "react"
import { BarList } from "@/components/ui/bar-list"
import { KpiCard } from "@/components/ui/kpi-card"
import { api } from "@/lib/api-client"
import { appLocale, t } from "@/lib/i18n/panel"
import type { pipelineReport } from "@/lib/server/crm/reports"
import { money, personName, type Person } from "./shared"
import { CrmPage, LoadingRows, SectionCard } from "./ui"

type Report = Awaited<ReturnType<typeof pipelineReport>>

const monthLabel = (m: string) => (m ? new Date(`${m}-01T00:00:00Z`).toLocaleDateString(appLocale(), { month: "long", year: "numeric", timeZone: "UTC" }) : t("No close date"))

export function Reports({ pipelineId, days, people }: { pipelineId: string; days: number; people: Person[] }) {
  const [r, setR] = React.useState<Report | null>(null)
  React.useEffect(() => {
    setR(null)
    void api<Report>("GET", `/api/app/crm/reports?pipelineId=${pipelineId}&days=${days}`).then(setR, () => {})
  }, [pipelineId, days])
  if (!r) return <CrmPage><SectionCard><LoadingRows rows={5} /></SectionCard></CrmPage>
  const fmt = (v: number) => money(v, r.currency)
  const open = r.funnel.filter((s) => s.kind === "open")
  const openTotal = open.reduce((s, x) => s + x.total, 0)
  const weighted = open.reduce((s, x) => s + x.weighted, 0)
  return (
    <CrmPage>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <KpiCard label={t("Open pipeline")} value={fmt(openTotal)} />
          <KpiCard label={t("Weighted")} value={fmt(weighted)} />
          <KpiCard label={t("Won")} value={fmt(r.win.wonValue)} deltaLabel={t("{n} deals", { n: r.win.won })} />
          <KpiCard label={t("Win rate")} value={r.win.rate === null ? "—" : `${Math.round(r.win.rate * 100)}%`} deltaLabel={t("{won} won, {lost} lost", { won: r.win.won, lost: r.win.lost })} />
        </div>
        <Card title={t("Pipeline by stage")}>
          <BarList
            data={r.funnel.map((s) => ({ key: s.stageId, name: s.name, value: s.total, extra: [String(s.count), s.avgDays === null ? "—" : t("{n} d", { n: Math.round(s.avgDays) })], muted: s.kind === "lost" }))}
            valueFormatter={fmt}
            sortOrder="none"
            columns={[{ label: t("Deals") }, { label: t("Avg. time in stage") }]}
          />
        </Card>
        <Card title={t("Forecast by expected close")}>
          {r.forecast.length ? (
            <BarList data={r.forecast.map((m) => ({ key: m.month || "none", name: monthLabel(m.month), value: m.weighted, extra: [fmt(m.total)] }))} valueFormatter={fmt} sortOrder="none" columns={[{ label: t("Unweighted") }]} />
          ) : (
            <p className="text-muted-foreground text-sm">{t("No open deals.")}</p>
          )}
        </Card>
        <div className="grid gap-4 lg:grid-cols-2">
          <Card title={t("By owner")}>
            <BarList data={r.owners.map((o) => ({ key: o.ownerId ?? "none", name: personName(people, o.ownerId) || t("Nobody"), value: o.wonValue, extra: [fmt(o.openValue)] }))} valueFormatter={fmt} columns={[{ label: t("Open") }]} />
          </Card>
          <Card title={t("Why deals were lost")}>
            {r.lostReasons.length ? (
              <BarList data={r.lostReasons.map((l) => ({ key: l.reason || "none", name: l.reason || t("No reason given"), value: l.count }))} />
            ) : (
              <p className="text-muted-foreground text-sm">{t("No lost deals in this period.")}</p>
            )}
          </Card>
        </div>
    </CrmPage>
  )
}

function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return <SectionCard title={title}>{children}</SectionCard>
}
