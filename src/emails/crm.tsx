/** A CRM automation's e-mail (lib/server/crm/automations.ts): what happened to a deal, its details, a button to it. */
import * as React from "react";
import { Section, render, toPlainText } from "react-email";
import { siteConfig } from "@/config/site";
import { t } from "@/lib/i18n/panel";
import { DetailRows, EmailButton, EmailHeading, EmailLayout } from "./components";
import { appUrl } from "./urls";

export async function crmAutomationEmail(p: { title: string; event: string; rows: { label: string; value: string }[]; dealId: string }) {
  const subject = `${p.event}: ${p.title}`;
  const html = await render(
    <EmailLayout preview={subject} footer={t("A CRM automation in {app} sent this.", { app: siteConfig.name })}>
      <EmailHeading muted={p.event}>{p.title}</EmailHeading>
      <DetailRows items={p.rows} />
      <Section>
        <EmailButton href={appUrl(`/app/crm?deal=${p.dealId}`)}>{t("Open the deal")}</EmailButton>
      </Section>
    </EmailLayout>,
  );
  return { subject, html, text: toPlainText(html) };
}

/** The owner's reminders of one sweep: who to get back to and why, each with a link to the client's card. */
export async function crmReminderEmail(p: { name: string; items: { title: string; detail: string; href: string }[] }) {
  const subject = p.items.length === 1 ? t("Reminder: {client}", { client: p.items[0]!.title }) : t("{n} clients to get back to", { n: p.items.length });
  const html = await render(
    <EmailLayout preview={subject} footer={t("Your CRM reminders in {app}. Change them in CRM → Stages and settings → Reminders.", { app: siteConfig.name })}>
      <EmailHeading muted={t("Time to get in touch")}>{subject}</EmailHeading>
      <DetailRows items={p.items.map((i) => ({ label: i.title, value: i.detail }))} />
      <Section>
        <EmailButton href={appUrl(p.items.length === 1 ? p.items[0]!.href : "/app/crm?view=clients")}>{t("Open in the CRM")}</EmailButton>
      </Section>
    </EmailLayout>,
  );
  return { subject, html, text: toPlainText(html) };
}
