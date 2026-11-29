import type { AppPage } from "@/lib/server/app-page"
import { appLocale, t } from "@/lib/i18n/panel"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { PageHeader } from "./page-header"

type Props = Extract<AppPage, { screen: "staff-accounts" }>["props"]

export function StaffAccounts({ accounts, page, hasMore }: Props) {
  const date = new Intl.DateTimeFormat(appLocale(), { dateStyle: "medium", timeZone: "UTC" })
  return (
    <div className="grid gap-6">
      <PageHeader title={t("Accounts")} description={t("User accounts across all organizations.")} />
      <Table aria-label={t("Accounts")}>
        <TableHeader>
          <TableRow>
            <TableHead>{t("Display name")}</TableHead>
            <TableHead>{t("Email")}</TableHead>
            <TableHead>{t("Email verification")}</TableHead>
            <TableHead>{t("Joined")}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {accounts.map((account) => (
            <TableRow key={account.id}>
              <TableCell>{account.name}</TableCell>
              <TableCell>{account.email}</TableCell>
              <TableCell>
                <Badge variant={account.emailVerified ? "secondary" : "outline"}>
                  {account.emailVerified ? t("Verified") : t("Unverified")}
                </Badge>
              </TableCell>
              <TableCell><time dateTime={account.createdAt}>{date.format(new Date(account.createdAt))}</time></TableCell>
            </TableRow>
          ))}
          {!accounts.length && <TableRow><TableCell colSpan={4}>{t("No accounts on this page.")}</TableCell></TableRow>}
        </TableBody>
      </Table>
      {(page > 1 || hasMore) && (
        <nav aria-label={t("Account pages")} className="flex justify-end gap-2">
          {page > 1 && <Button asChild variant="outline"><a href={page === 2 ? "/staff/accounts" : `/staff/accounts?page=${page - 1}`}>{t("Previous page")}</a></Button>}
          {hasMore && <Button asChild variant="outline"><a href={`/staff/accounts?page=${page + 1}`}>{t("Next page")}</a></Button>}
        </nav>
      )}
    </div>
  )
}
