/** Open CRM tasks (the viewer's or everyone's), one card per bucket: overdue, today, next 7 days, later, no date. */
import * as React from "react"
import { CheckSquare } from "lucide-react"
import { toast } from "@yusufceng1z/ding-react"
import { shortDate } from "@/components/mailbox/message-view"
import { ListEmpty } from "@/components/workspace/list-pane"
import { api } from "@/lib/api-client"
import { taskBucket } from "@/lib/crm/rules"
import { t } from "@/lib/i18n/panel"
import { cn } from "@/lib/utils"
import { personName, type Person, type Task } from "./shared"
import { CardRow, CardRows, CrmPage, LoadingRows, SectionCard } from "./ui"

const BUCKETS = [
  { id: "overdue", label: "Overdue" },
  { id: "today", label: "Today" },
  { id: "week", label: "Next 7 days" },
  { id: "later", label: "Later" },
  { id: "none", label: "No date" },
] as const

export function TasksView({ scope, people, onOpenDeal }: { scope: "mine" | "all"; people: Person[]; onOpenDeal: (dealId: string) => void }) {
  const [tasks, setTasks] = React.useState<Task[] | null>(null)
  React.useEffect(() => {
    setTasks(null)
    void api<Task[]>("GET", `/api/app/crm/tasks?done=0${scope === "mine" ? "&mine=1" : ""}`).then(setTasks, () => setTasks([]))
  }, [scope])
  const done = async (task: Task) => {
    setTasks((l) => l?.filter((x) => x.id !== task.id) ?? null)
    await api("PATCH", `/api/app/crm/tasks/${task.id}`, { done: true }).catch(() => toast.error(t("Couldn't save the change")))
  }
  const now = Date.now()
  const offset = new Date().getTimezoneOffset()
  if (tasks && !tasks.length) return <ListEmpty icon={<CheckSquare />} title={t("Nothing to do")} description={t("Add tasks on a deal: calls to make, offers to send.")} />
  return (
    <CrmPage narrow>
      {!tasks ? (
        <SectionCard><LoadingRows /></SectionCard>
      ) : (
        BUCKETS.map((b) => {
          const list = tasks.filter((x) => taskBucket(x.dueAt, now, offset) === b.id)
          if (!list.length) return null
          return (
            <SectionCard key={b.id} title={<span className={cn(b.id === "overdue" && "text-destructive")}>{t(b.label)}</span>} action={<span className="text-muted-foreground text-xs tabular-nums">{list.length}</span>} flush>
              <CardRows>
                {list.map((task) => (
                  <CardRow key={task.id}>
                    <input type="checkbox" onChange={() => void done(task)} aria-label={t("Done: {task}", { task: task.title })} className="size-4" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate">{task.title}</span>
                      {task.dealId ? (
                        <button type="button" onClick={() => onOpenDeal(task.dealId!)} className="text-muted-foreground block truncate text-xs hover:underline">
                          {task.dealTitle}
                        </button>
                      ) : null}
                    </span>
                    <span className="text-muted-foreground shrink-0 text-xs">
                      {task.dueAt ? shortDate(new Date(task.dueAt).toISOString()) : ""}
                      {scope === "all" && task.assigneeId ? ` · ${personName(people, task.assigneeId)}` : ""}
                    </span>
                  </CardRow>
                ))}
              </CardRows>
            </SectionCard>
          )
        })
      )}
    </CrmPage>
  )
}
