/**
 * A person by name or e-mail with suggestions from the address book and our own people (`/api/app/contacts/suggest`):
 * ↑/↓ moves, Enter picks the highlighted one or takes what's typed when it's an address, Esc cancels.
 */
import * as React from "react"
import { UserAvatar } from "@/components/app/user-avatar"
import { Input } from "@/components/ui/input"
import { api } from "@/lib/api-client"
import { t } from "@/lib/i18n/panel"
import { cn } from "@/lib/utils"

type Suggestion = { email: string; name: string }
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export function ContactInput({ onPick, onCancel, placeholder, autoFocus, id }: { onPick: (email: string, name?: string) => void; onCancel?: () => void; placeholder?: string; autoFocus?: boolean; id?: string }) {
  const [q, setQ] = React.useState("")
  const [hints, setHints] = React.useState<Suggestion[]>([])
  const [active, setActive] = React.useState(0)
  React.useEffect(() => {
    const text = q.trim()
    if (text.length < 2) return setHints([])
    const timer = setTimeout(() => void api<{ suggestions: Suggestion[] }>("GET", `/api/app/contacts/suggest?q=${encodeURIComponent(text)}`).then((r) => (setHints(r.suggestions.filter((s) => s.email).slice(0, 6)), setActive(0)), () => {}), 150)
    return () => clearTimeout(timer)
  }, [q])
  const typed = q.trim()
  const options = [...hints, ...(EMAIL.test(typed) && !hints.some((h) => h.email === typed.toLowerCase()) ? [{ email: typed, name: "" }] : [])]
  const pick = (s: Suggestion) => (onPick(s.email, s.name || undefined), setQ(""))
  const listId = React.useId()
  return (
    <div className="relative">
      <Input
        id={id}
        autoFocus={autoFocus}
        value={q}
        role="combobox"
        aria-expanded={options.length > 0}
        aria-controls={listId}
        aria-activedescendant={options[active] ? `${listId}-${active}` : undefined}
        placeholder={placeholder ?? t("Name or e-mail")}
        onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") (e.preventDefault(), setActive((a) => Math.min(a + 1, options.length - 1)))
          else if (e.key === "ArrowUp") (e.preventDefault(), setActive((a) => Math.max(a - 1, 0)))
          else if (e.key === "Enter") (e.preventDefault(), options[active] && pick(options[active]!))
          else if (e.key === "Escape" && onCancel) (e.stopPropagation(), onCancel())
        }}
      />
      {options.length ? (
        <ul id={listId} role="listbox" className="bg-popover text-popover-foreground absolute inset-x-0 top-full z-50 mt-1 grid gap-px rounded-lg border p-1 shadow-md">
          {options.map((s, i) => (
            <li
              key={s.email}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              onMouseDown={(e) => (e.preventDefault(), pick(s))}
              onMouseEnter={() => setActive(i)}
              className={cn("flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-[13px]", i === active && "bg-accent")}
            >
              <UserAvatar seed={s.email} size={20} />
              <span className="min-w-0 flex-1 truncate">{s.name || s.email}</span>
              {s.name ? <span className="text-muted-foreground truncate text-xs">{s.email}</span> : <span className="text-muted-foreground text-xs">{t("New contact")}</span>}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  )
}
