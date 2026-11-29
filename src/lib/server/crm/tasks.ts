/** CRM tasks (follow-ups): on a deal or a company, assigned to someone, due at a time; reminded once through the bell. */
import { and, asc, crmDeals, crmTasks, db, eq, isNotNull, isNull, lte, sql } from "@/db";
import { HttpError } from "@/lib/server/api";
import { notify } from "@/lib/server/notifications";
import { t } from "@/lib/i18n/panel";
import { reminderKey } from "@/lib/crm/reminders";
import { getSettings } from "./clients";
import { deliverReminders } from "./reminders";

type Row = typeof crmTasks.$inferSelect;
export type Task = Omit<Row, "dueAt" | "doneAt" | "remindedAt" | "createdAt"> & { dueAt: number | null; doneAt: number | null; createdAt: number; dealTitle: string | null };

const out = ({ remindedAt: _r, ...r }: Row, dealTitle: string | null = null): Task => ({
  ...r,
  dueAt: r.dueAt?.getTime() ?? null,
  doneAt: r.doneAt?.getTime() ?? null,
  createdAt: r.createdAt.getTime(),
  dealTitle,
});

export async function listTasks(orgId: string, q: { assigneeId?: string; dealId?: string; companyId?: string; contactId?: string; done?: boolean }) {
  const rows = await db
    .select({ t: crmTasks, deal: crmDeals.title })
    .from(crmTasks)
    .leftJoin(crmDeals, eq(crmDeals.id, crmTasks.dealId))
    .where(
      and(
        eq(crmTasks.orgId, orgId),
        q.assigneeId ? eq(crmTasks.assigneeId, q.assigneeId) : undefined,
        q.dealId ? eq(crmTasks.dealId, q.dealId) : undefined,
        q.companyId ? eq(crmTasks.companyId, q.companyId) : undefined,
        q.contactId ? eq(crmTasks.contactId, q.contactId) : undefined,
        q.done === undefined ? undefined : q.done ? isNotNull(crmTasks.doneAt) : isNull(crmTasks.doneAt),
        isNull(crmDeals.deletedAt),
      ),
    )
    .orderBy(sql`${crmTasks.doneAt} is not null`, sql`${crmTasks.dueAt} is null`, asc(crmTasks.dueAt))
    .limit(500);
  return rows.map((r) => out(r.t, r.deal));
}

async function requireTask(orgId: string, id: string) {
  const [row] = await db.select().from(crmTasks).where(and(eq(crmTasks.id, id), eq(crmTasks.orgId, orgId)));
  if (!row) throw new HttpError(404, "Task not found");
  return row;
}

async function assertDeal(orgId: string, dealId?: string | null) {
  if (!dealId) return;
  const [d] = await db.select({ id: crmDeals.id }).from(crmDeals).where(and(eq(crmDeals.id, dealId), eq(crmDeals.orgId, orgId)));
  if (!d) throw new HttpError(422, "Deal not found");
}

export async function createTask(orgId: string, input: { title: string; dealId?: string | null; companyId?: string | null; contactId?: string | null; assigneeId?: string | null; dueAt?: number | null }, userId: string | null) {
  await assertDeal(orgId, input.dealId);
  const id = crypto.randomUUID();
  const assigneeId = input.assigneeId === undefined ? userId : input.assigneeId;
  await db.insert(crmTasks).values({ id, orgId, title: input.title, dealId: input.dealId ?? null, companyId: input.companyId ?? null, contactId: input.contactId ?? null, assigneeId, dueAt: input.dueAt ? new Date(input.dueAt) : null, createdBy: userId });
  if (assigneeId && assigneeId !== userId)
    await notify(orgId, [assigneeId], { kind: "assign", app: "crm", actorId: userId, title: input.title, body: t("New task for you"), href: taskHref(input.dealId, input.contactId), groupKey: `crm:task:${id}` });
  return out(await requireTask(orgId, id));
}

export async function updateTask(orgId: string, id: string, patch: { title?: string; assigneeId?: string | null; dueAt?: number | null; done?: boolean; dealId?: string | null }) {
  await requireTask(orgId, id);
  await assertDeal(orgId, patch.dealId);
  const set: Partial<Row> = {};
  if (patch.title !== undefined) set.title = patch.title;
  if (patch.assigneeId !== undefined) set.assigneeId = patch.assigneeId;
  if (patch.dealId !== undefined) set.dealId = patch.dealId;
  if (patch.dueAt !== undefined) (set.dueAt = patch.dueAt ? new Date(patch.dueAt) : null), (set.remindedAt = null);
  if (patch.done !== undefined) set.doneAt = patch.done ? new Date() : null;
  await db.update(crmTasks).set(set).where(eq(crmTasks.id, id));
  return out(await requireTask(orgId, id));
}

export async function deleteTask(orgId: string, id: string) {
  await requireTask(orgId, id);
  await db.delete(crmTasks).where(eq(crmTasks.id, id));
}

const taskHref = (dealId?: string | null, contactId?: string | null) => (dealId ? `/app/crm?deal=${dealId}` : contactId ? `/app/crm?view=clients&client=${contactId}` : "/app/crm?view=tasks");

/** Every minute: tasks now due go to their assignee once, through the org's reminder channels (reminders.ts). */
export async function remindDueTasks(now = Date.now()) {
  const due = await db
    .select({ t: crmTasks, deal: crmDeals.title })
    .from(crmTasks)
    .leftJoin(crmDeals, eq(crmDeals.id, crmTasks.dealId))
    .where(and(isNull(crmTasks.doneAt), isNull(crmTasks.remindedAt), isNotNull(crmTasks.assigneeId), lte(crmTasks.dueAt, new Date(now))))
    .limit(200);
  for (const { t: task, deal } of due) {
    await db.update(crmTasks).set({ remindedAt: new Date(now) }).where(eq(crmTasks.id, task.id));
    const settings = await getSettings(task.orgId);
    await deliverReminders(task.orgId, task.assigneeId!, [{ key: reminderKey.task(task.id, task.dueAt!.getTime()), reason: "task", contactId: task.contactId, title: task.title, detail: deal ? t("Task due · {deal}", { deal }) : t("Task due"), href: taskHref(task.dealId, task.contactId) }], settings.channels);
  }
  return due.length;
}
