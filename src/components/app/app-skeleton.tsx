import { Bell, Search } from "lucide-react"
import { Skeleton } from "@/components/ui/skeleton"
import { RAIL_DEFAULT } from "@/components/workspace/rail"
import { WORKSPACE_NAV } from "@/config/nav"
import { withoutDisabled } from "@/config/modules"
import { siteConfig } from "@/config/site"
import { t } from "@/lib/i18n/panel"
import { cn } from "@/lib/utils"

/** Loading placeholders shaped like each app (design/app-loading): the first document shows the frame and this
 *  skeleton before any JS, and the same skeleton is the Suspense fallback, so the app fills in without a jump. */
const VARIANTS = { mail: "split", "external-mail": "split", contacts: "split", knowledge: "split", chat: "chat", calendar: "calendar", notes: "doc", drive: "table", collections: "table", crm: "table" } as const
type Variant = (typeof VARIANTS)[keyof typeof VARIANTS]

export const hasSkeleton = (screen: string): screen is keyof typeof VARIANTS => screen in VARIANTS

const Bar = ({ className }: { className?: string }) => <Skeleton className={cn("h-3 rounded", className)} />
const RAIL_ROWS = ["w-24", "w-16", "w-20", "w-14", "w-20", "w-12", "w-28", "w-24", "w-16"]
const ROW_WIDTHS = ["w-4/5", "w-3/5", "w-2/3", "w-1/2", "w-3/4", "w-2/5", "w-3/5", "w-4/5"]

function Panel({ variant }: { variant: Variant }) {
  if (variant === "split") return <div className="flex min-w-0 flex-1">
    <div className="flex w-full flex-col gap-2.5 overflow-hidden p-3 md:w-[28%] md:min-w-[260px] md:border-r">
      <div className="flex h-8 items-center gap-2 px-1"><Bar className="h-5 w-20" /><Bar className="w-28" /></div>
      <Skeleton className="h-9 w-full rounded-lg" />
      {ROW_WIDTHS.map((w, i) => <div key={i} className="grid gap-2 border-b px-1 py-2.5 last:border-0">
        <div className="flex items-center gap-2"><Skeleton className="size-5 rounded-full" /><Bar className="w-28" /><Bar className="ml-auto w-10" /></div>
        <Bar className={w} /><Bar className="w-1/2 opacity-60" />
      </div>)}
    </div>
    <div className="hidden flex-1 md:block" />
  </div>
  const header = <div className="flex h-12 shrink-0 items-center gap-3 border-b px-4"><Bar className="h-4 w-36" /><Skeleton className="ml-auto h-6 w-16 rounded-full" /><Skeleton className="h-6 w-14 rounded-full" /></div>
  if (variant === "chat") return <div className="flex min-w-0 flex-1 flex-col">
    {header}
    <div className="mt-auto grid gap-4 overflow-hidden p-4 pb-0">
      {ROW_WIDTHS.slice(0, 6).map((w, i) => <div key={i} className="flex gap-3"><Skeleton className="size-8 shrink-0 rounded-full" /><div className="grid flex-1 gap-2 pt-1"><Bar className="w-32" /><Bar className={w} /></div></div>)}
    </div>
    <Skeleton className="m-4 h-20 shrink-0 rounded-xl opacity-60" />
  </div>
  if (variant === "calendar") return <div className="flex min-w-0 flex-1 flex-col">
    {header}
    <div className="grid flex-1 grid-cols-7 grid-rows-[44px_1fr]">
      {Array.from({ length: 7 }, (_, i) => <div key={i} className="grid place-items-center border-b"><Bar className="w-10" /></div>)}
      {Array.from({ length: 7 }, (_, i) => <div key={i} className="border-l bg-[repeating-linear-gradient(to_bottom,transparent_0_55px,var(--border)_55px_56px)] first:border-l-0" />)}
    </div>
  </div>
  if (variant === "doc") return <div className="flex min-w-0 flex-1 flex-col">
    {header}
    <div className="grid w-full max-w-3xl content-start gap-4 overflow-hidden px-6 py-10 md:px-16">
      <Bar className="h-8 w-2/3" /><Bar className="mb-4 w-48 opacity-60" />
      {ROW_WIDTHS.map((w, i) => <Bar key={i} className={i % 3 === 2 ? "w-1/3" : "w-full"} />)}
    </div>
  </div>
  return <div className="flex min-w-0 flex-1 flex-col">
    {header}
    <div className="grid content-start overflow-hidden">
      {ROW_WIDTHS.map((w, i) => <div key={i} className="flex h-11 items-center gap-3 border-b px-4"><Skeleton className="size-6 rounded" /><Bar className={cn("max-w-64", w)} /><Bar className="ml-auto hidden w-24 sm:block" /><Bar className="hidden w-16 sm:block" /></div>)}
    </div>
  </div>
}

/** The app's own frame (rail + raised panel), inside <main>: the Suspense fallback while an app's code loads. */
export function ScreenSkeleton({ screen }: { screen: keyof typeof VARIANTS }) {
  return <div className="workspace-frame bg-background flex h-full min-h-0 overflow-hidden" aria-busy="true">
    <div data-slot="rail" className="hidden h-full shrink-0 flex-col gap-0.5 border-r p-3 md:flex" style={{ width: `var(--rail-w, ${RAIL_DEFAULT}px)` }}>
      <Skeleton className="mb-4 h-9 w-full rounded-lg" />
      {RAIL_ROWS.map((w, i) => <div key={i} className="flex h-7 items-center gap-2.5 px-2"><Skeleton className="size-4 rounded" /><Bar className={w} /></div>)}
    </div>
    <Panel variant={VARIANTS[screen]} />
    <span role="status" className="sr-only">{t("Loading…")}</span>
  </div>
}

/** The first document's fallback (PanelPage.astro, no JS yet): PanelLayout's frame with a static AppRail. */
export function AppSkeleton({ screen, pathname, disabled }: { screen: keyof typeof VARIANTS; pathname: string; disabled: string[] }) {
  return <div className="bg-background md:bg-(--frame) flex h-svh overflow-hidden">
    <nav aria-label={t("Applications")} className="hidden w-16 shrink-0 flex-col items-center gap-1 border-r py-3 sm:flex">
      <a href="/app/mail" aria-label={siteConfig.name} className="relative mb-2 flex size-9 items-center justify-center"><img src="/logo.svg" alt="" width="32" height="32" className="size-8" /></a>
      <span className="text-muted-foreground grid size-9 place-items-center"><Search className="size-4" /></span>
      {withoutDisabled(WORKSPACE_NAV, disabled).map((app) => {
        const current = pathname === app.href || pathname.startsWith(`${app.href}/`)
        return <a key={app.href} href={app.href} aria-current={current ? "page" : undefined} className={cn("text-muted-foreground aria-[current=page]:text-foreground group relative flex w-14 flex-col items-center justify-center gap-1 rounded-md px-0.5 pt-1.5 pb-1", current && "before:bg-primary before:absolute before:inset-y-2.5 before:-left-1 before:w-[3px] before:rounded-r-full")}>
          <app.icon className="size-5" aria-hidden />
          <span className="max-w-full truncate text-[10px] leading-3 font-medium group-aria-[current=page]:font-semibold">{t(app.label)}</span>
        </a>
      })}
      <span className="text-muted-foreground mt-auto grid size-9 place-items-center"><Bell className="size-[18px]" strokeWidth={1.75} /></span>
    </nav>
    <div className="flex min-w-0 flex-1 flex-col">
      <div className="bg-background h-[45px] shrink-0 border-b sm:hidden" />
      <main data-workspace-main className="relative flex min-h-0 flex-1 flex-col"><ScreenSkeleton screen={screen} /></main>
    </div>
  </div>
}
