/**
 * /app/knowledge on the workspace kit: the org's knowledge base (lib/server/knowledge.ts). Rail with categories, the
 * list of files (owners and admins upload, by button or drop), and the right pane: questions answered only from the
 * files with their sources, or one file's details.
 */
import * as React from "react"
import { ArrowLeft, ArrowUp, BookOpenText, Boxes, FileSignature, FileText, Folder, Landmark, Library, ListChecks, Loader2, MessageCircleQuestion, Scale, RotateCw, Trash2, TriangleAlert, Upload, Users, type LucideIcon } from "lucide-react"
import { EmptyState } from "@/components/app/empty-state"
import { FileBadge, FileViewer, type ViewerFile } from "@/components/workspace/file-viewer"
import { toast } from "@yusufceng1z/ding-react"
import { AccountMenu, type MailUser } from "@/components/mailbox/account-menu"
import { shortDate } from "@/components/mailbox/message-view"
import { Button } from "@/components/ui/button"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Bubble, BubbleContent } from "@/components/ui/bubble"
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupTextarea } from "@/components/ui/input-group"
import { Message, MessageContent } from "@/components/ui/message"
import { MessageScroller, MessageScrollerButton, MessageScrollerContent, MessageScrollerItem, MessageScrollerProvider, MessageScrollerViewport } from "@/components/ui/message-scroller"
import { Spinner } from "@/components/ui/spinner"
import { ActionMenuButton, cleanActions, type MenuAction } from "@/components/workspace/action-menu"
import { AppFrame } from "@/components/workspace/app-frame"
import { DetailHeader, IconAction } from "@/components/workspace/detail-header"
import { ListBody, ListEmpty, ListHeader, ListPane, ListRow, ListSearch } from "@/components/workspace/list-pane"
import { Rail, RailAction, RailItem, RailList, RailSection } from "@/components/workspace/rail"
import { SplitView } from "@/components/workspace/split-view"
import { Kbd, shortcutsPaused, tint, useAppLayout, WORKSPACE_COLORS } from "@/components/workspace/ui"
import { api } from "@/lib/api-client"
import { KB_CATEGORIES, KB_MAX_BYTES } from "@/lib/knowledge/rules"
import { t } from "@/lib/i18n/panel"
import type { KbDocument, KbSource } from "@/lib/server/knowledge"

export interface KnowledgeAppProps {
  documents: Doc[]
  /** Questions offered while no question is asked yet (the demo's). */
  examples?: string[]
  canManage: boolean
  account: MailUser
}

type Doc = Omit<KbDocument, "createdAt"> & { createdAt: string | Date }
/** A source opened from an answer: which answer, and the fragment it quoted. */
type Cited = { turn: number; source: KbSource }
type Turn = { question: string; answer: string | null; sources: KbSource[] } | { question: string; pending: true }

const ACCEPT = ".pdf,.docx,.xlsx,.xls,.ods,.odt,.csv,.txt,.md,.html,.htm,.xml,.json,.jpg,.jpeg,.png,.webp"
const CATEGORY_ICONS: Record<string, LucideIcon> = { contracts: FileSignature, procedures: ListChecks, hr: Users, finance: Landmark, product: Boxes, legal: Scale, other: Folder }
const categoryLabel = (id: string) => t(KB_CATEGORIES.find((c) => c.id === id)?.label ?? id)
const viewerFile = (d: Doc, highlight?: string): ViewerFile => ({ id: d.id, name: d.fileName, mediaType: d.mediaType, size: d.size, url: `/api/app/knowledge/${d.id}/file`, highlight })
const categoryColor = (id: string) => WORKSPACE_COLORS[Math.max(0, KB_CATEGORIES.findIndex((c) => c.id === id)) % WORKSPACE_COLORS.length]!

async function upload(file: File): Promise<Doc> {
  const res = await fetch("/api/app/knowledge", {
    method: "PUT",
    body: file,
    headers: { "Content-Type": file.type || "application/octet-stream", "X-Filename": encodeURIComponent(file.name) },
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error((data as { error?: string }).error ?? t("Upload failed"))
  return data as Doc
}

export function KnowledgeApp(props: KnowledgeAppProps) {
  const [docs, setDocs] = React.useState<Doc[]>(props.documents)
  const [category, setCategory] = React.useState<string | null>(null)
  const [query, setQuery] = React.useState("")
  /** null = the questions pane. */
  const [openId, setOpenId] = React.useState<string | null>(null)
  const [cited, setCited] = React.useState<Cited | null>(null)
  /** The file shown in the full-screen viewer. */
  const [viewing, setViewing] = React.useState<Doc | null>(null)
  const [paneOnPhone, setPaneOnPhone] = React.useState(false)
  const [turns, setTurns] = React.useState<Turn[]>([])
  const [dragging, setDragging] = React.useState(false)
  const fileRef = React.useRef<HTMLInputElement>(null)
  const askRef = React.useRef<HTMLTextAreaElement>(null)
  const searchRef = React.useRef<HTMLInputElement>(null)
  const { ref: frameRef, desktop } = useAppLayout()

  const refresh = React.useCallback(async () => {
    try {
      setDocs((await api<{ documents: Doc[] }>("GET", "/api/app/knowledge")).documents)
    } catch (e) {
      toast.error((e as Error).message)
    }
  }, [])

  // Files are read and classified in the background: check back while any is still processing.
  const processing = docs.some((d) => d.status === "processing")
  React.useEffect(() => {
    if (!processing) return
    const timer = setInterval(() => void refresh(), 4000)
    return () => clearInterval(timer)
  }, [processing, refresh])

  async function addFiles(files: File[]) {
    if (!props.canManage || !files.length) return
    for (const file of files) {
      if (file.size > KB_MAX_BYTES) {
        toast.error(t("{name} is too big (10 MB at most).", { name: file.name }))
        continue
      }
      try {
        const doc = await upload(file)
        setDocs((list) => [doc, ...list])
      } catch (e) {
        toast.error(`${file.name}: ${(e as Error).message}`)
      }
    }
  }

  async function patch(doc: Doc, body: { category?: string; title?: string }) {
    try {
      const next = await api<Doc>("PATCH", `/api/app/knowledge/${doc.id}`, body)
      setDocs((list) => list.map((d) => (d.id === doc.id ? next : d)))
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  async function retry(doc: Doc) {
    try {
      const next = await api<Doc>("POST", `/api/app/knowledge/${doc.id}`)
      setDocs((list) => list.map((d) => (d.id === doc.id ? next : d)))
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  async function remove(doc: Doc) {
    if (!confirm(t("Remove “{name}” from the knowledge base?", { name: doc.title }))) return
    try {
      await api("DELETE", `/api/app/knowledge/${doc.id}`)
      setDocs((list) => list.filter((d) => d.id !== doc.id))
      if (openId === doc.id) setOpenId(null)
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  async function ask(question: string) {
    setTurns((list) => [...list, { question, pending: true }])
    try {
      const res = await api<{ answer: string | null; sources: KbSource[] }>("POST", "/api/app/knowledge/ask", { question })
      setTurns((list) => list.map((turn) => ("pending" in turn && turn.question === question ? { question, ...res } : turn)))
    } catch (e) {
      setTurns((list) => list.filter((turn) => !("pending" in turn && turn.question === question)))
      toast.error((e as Error).message)
    }
  }

  const openPane = (id: string | null, from: Cited | null = null) => {
    setOpenId(id)
    setCited(from)
    setPaneOnPhone(true)
    if (!id) requestAnimationFrame(() => askRef.current?.focus())
  }

  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (shortcutsPaused(e)) return
      if (e.key === "c") {
        e.preventDefault()
        openPane(null)
      } else if (e.key === "/") {
        e.preventDefault()
        searchRef.current?.focus()
      } else if (e.key === "Escape" && openId) setOpenId(null)
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [openId])

  React.useEffect(() => {
    if (!props.canManage) return
    const hasFiles = (e: DragEvent) => !!e.dataTransfer?.types.includes("Files")
    const over = (e: DragEvent) => {
      if (!hasFiles(e)) return
      e.preventDefault()
      setDragging(true)
    }
    const leave = (e: DragEvent) => !e.relatedTarget && setDragging(false)
    const drop = (e: DragEvent) => {
      if (!hasFiles(e)) return
      e.preventDefault()
      setDragging(false)
      void addFiles([...(e.dataTransfer?.files ?? [])])
    }
    document.addEventListener("dragover", over)
    document.addEventListener("dragleave", leave)
    document.addEventListener("drop", drop)
    return () => {
      document.removeEventListener("dragover", over)
      document.removeEventListener("dragleave", leave)
      document.removeEventListener("drop", drop)
    }
  })

  const counts = new Map<string, number>()
  for (const d of docs) counts.set(d.category, (counts.get(d.category) ?? 0) + 1)
  const q = query.trim().toLowerCase()
  const shown = docs.filter(
    (d) => (!category || d.category === category) && (!q || [d.title, d.fileName, d.summary, ...d.tags].some((s) => s.toLowerCase().includes(q))),
  )
  const open = docs.find((d) => d.id === openId) ?? null

  const docActions = (d: Doc): MenuAction[] =>
    cleanActions([
      { label: t("Open file"), icon: FileText, onSelect: () => setViewing(d) },
      props.canManage && d.status === "failed" && { label: t("Try again"), icon: RotateCw, onSelect: () => void retry(d) },
      props.canManage && { label: t("Delete"), icon: Trash2, destructive: true, onSelect: () => void remove(d) },
    ])

  const rail = (
    <Rail
      label={t("Knowledge")}
      hint={
        <>
          <Kbd>C</Kbd> {t("Ask a question")} <Kbd>/</Kbd> {t("Search")}
        </>
      }
      footer={<AccountMenu user={props.account} canManage={props.canManage} />}
    >
      <RailAction icon={MessageCircleQuestion} label={t("Ask a question")} shortcut="C" onClick={() => openPane(null)} />
      <RailList>
        <RailItem icon={Library} label={t("All files")} count={docs.length || undefined} active={!category} onClick={() => setCategory(null)} />
      </RailList>
      <RailSection title={t("Categories")}>
        <RailList>
          {KB_CATEGORIES.map((c) => (
            <RailItem
              key={c.id}
              icon={CATEGORY_ICONS[c.id]}
              label={t(c.label)}
              count={counts.get(c.id)}
              active={category === c.id}
              onClick={() => setCategory(c.id)}
            />
          ))}
        </RailList>
      </RailSection>
    </Rail>
  )

  const list = (
    <ListPane label={t("Knowledge")}>
      <ListHeader
        title={category ? categoryLabel(category) : t("All files")}
        loading={processing}
        actions={
          <>
            {desktop ? null : (
              <>
                <Select value={category ?? "all"} onValueChange={(v) => setCategory(v === "all" ? null : v)}>
                  <SelectTrigger size="sm" className="max-w-36" aria-label={t("Categories")}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">{t("All files")}</SelectItem>
                    {KB_CATEGORIES.map((c) => (
                      <SelectItem key={c.id} value={c.id}>
                        {t(c.label)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Button size="sm" onClick={() => openPane(null)}>
                  <MessageCircleQuestion /> {t("Ask")}
                </Button>
                <AccountMenu user={props.account} canManage={props.canManage} compact />
              </>
            )}
            {props.canManage ? <ActionMenuButton actions={[{ label: t("Add files"), icon: Upload, onSelect: () => fileRef.current?.click() }]} label={t("Add files")} /> : null}
          </>
        }
      >
        <ListSearch ref={searchRef} value={query} onChange={setQuery} placeholder={t("Search files")} />
      </ListHeader>
      <ListBody>
        {shown.length ? (
          <ul>
            {shown.map((d) => (
              <ListRow
                key={d.id}
                rowId={d.id}
                color={categoryColor(d.category)}
                selected={openId === d.id}
                title={d.title}
                time={shortDate(String(d.createdAt))}
                meta={d.status === "processing" ? <Loader2 className="text-muted-foreground size-3.5 animate-spin" aria-label={t("Processing")} /> : d.status === "failed" ? <TriangleAlert className="size-3.5 text-amber-600" aria-label={t("Failed")} /> : null}
                snippet={d.status === "processing" ? t("Reading and classifying…") : d.status === "failed" ? t(d.error ?? "") : d.summary || categoryLabel(d.category)}
                onClick={() => openPane(d.id)}
                actions={() => docActions(d)}
              />
            ))}
          </ul>
        ) : (
          <ListEmpty
            icon={<BookOpenText />}
            title={docs.length ? t("No files match") : t("The knowledge base is empty")}
            description={docs.length ? undefined : props.canManage ? t("Add PDFs, Word or Excel files, or text. AI reads and sorts them, then answers questions from them.") : t("Owners and admins add the files.")}
            action={
              !docs.length && props.canManage ? (
                <Button size="sm" onClick={() => fileRef.current?.click()}>
                  <Upload /> {t("Add files")}
                </Button>
              ) : undefined
            }
          />
        )}
      </ListBody>
    </ListPane>
  )

  // The last source opened stays marked in its answer. The file slides over the questions, which stay mounted: closing it returns to the same answer, scroll and draft.
  const detail = (
    <div className="relative h-full min-h-0 overflow-hidden">
      <div className="h-full" inert={!!open || undefined}>
        <AskPane inputRef={askRef} turns={turns} examples={props.examples ?? []} empty={!docs.some((d) => d.status === "ready")} cited={cited} onAsk={(q) => void ask(q)} onBack={() => setPaneOnPhone(false)} onSource={(from) => openPane(from.source.documentId, from)} />
      </div>
      {open ? (
        <div key={open.id} className="bg-background motion-safe:animate-in motion-safe:fade-in-0 motion-safe:slide-in-from-right-6 absolute inset-0 z-10 duration-200 ease-out">
          <DocumentPane
            doc={open}
            cited={cited?.source.documentId === open.id ? cited.source : null}
            canManage={props.canManage}
            actions={docActions(open)}
            onOpenFile={() => setViewing(open)}
            onRetry={() => void retry(open)}
            onBack={() => (cited ? setOpenId(null) : (setOpenId(null), setPaneOnPhone(false)))}
            onPatch={(body) => void patch(open, body)}
          />
        </div>
      ) : null}
    </div>
  )

  return (
    <AppFrame ref={frameRef}>
      {desktop ? rail : null}
      <SplitView list={list} detail={detail} showDetail={paneOnPhone} />
      <FileViewer files={viewing ? [viewerFile(viewing, cited?.source.documentId === viewing.id ? cited.source.text : undefined)] : []} index={viewing ? 0 : null} onIndexChange={() => {}} onClose={() => setViewing(null)} subtitle={() => (viewing ? categoryLabel(viewing.category) : null)} />
      {dragging ? (
        <div aria-hidden="true" className="bg-primary/5 border-primary pointer-events-none fixed inset-3 z-50 grid place-items-center rounded-2xl border-2 border-dashed">
          <span className="bg-background rounded-full px-4 py-2 text-sm font-medium shadow-sm">{t("Drop files to add them to the knowledge base")}</span>
        </div>
      ) : null}
      <input
        ref={fileRef}
        type="file"
        multiple
        accept={ACCEPT}
        className="hidden"
        onChange={(e) => {
          const files = [...(e.target.files ?? [])]
          e.target.value = ""
          void addFiles(files)
        }}
      />
    </AppFrame>
  )
}

/** "[2]" in an answer → opens that source, like its row under the answer. */
function AnswerText({ text, sources, onCite }: { text: string; sources: KbSource[]; onCite: (source: KbSource) => void }) {
  return (
    <p className="text-foreground/90 text-sm leading-6 whitespace-pre-wrap">
      {text.split(/(\[\d+\])/g).map((part, i) => {
        const source = /^\[\d+\]$/.test(part) ? sources.find((s) => s.n === Number(part.slice(1, -1))) : undefined
        return source ? (
          <button key={i} type="button" title={source.title} onClick={() => onCite(source)} className="text-primary hover:bg-primary/10 focus-visible:ring-ring/50 mx-px rounded px-0.5 align-super text-[10px] font-semibold outline-none focus-visible:ring-2">
            {part}
          </button>
        ) : (
          part
        )
      })}
    </p>
  )
}

/** A titled card like Contacts' details. */
function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="bg-card overflow-hidden rounded-xl border">
      <header className="px-4 pt-3 pb-1">
        <h2 className="text-muted-foreground text-xs font-medium">{title}</h2>
      </header>
      {children}
    </section>
  )
}

function AskPane({ inputRef, turns, examples, empty, cited, onAsk, onBack, onSource }: { inputRef: React.Ref<HTMLTextAreaElement>; turns: Turn[]; examples: string[]; empty: boolean; cited: Cited | null; onAsk: (q: string) => void; onBack: () => void; onSource: (from: Cited) => void }) {
  const [question, setQuestion] = React.useState("")
  const busy = turns.some((turn) => "pending" in turn)
  const submit = () => {
    const q = question.trim()
    if (q.length < 2 || busy) return
    onAsk(q)
    setQuestion("")
  }
  return (
    <div className="flex h-full min-h-0 flex-col">
      <DetailHeader onBack={onBack}>
        <span className="text-muted-foreground px-1 text-sm font-medium">{t("Ask the knowledge base")}</span>
      </DetailHeader>
      {turns.length ? (
        <MessageScrollerProvider autoScroll defaultScrollPosition="end" scrollPreviousItemPeek={64}>
          <MessageScroller className="min-h-0 flex-1">
            <MessageScrollerViewport>
              <MessageScrollerContent aria-busy={busy} className="mx-auto w-full max-w-2xl px-4 py-6 md:px-8">
                {turns.map((turn, i) => (
                  <React.Fragment key={i}>
                    <MessageScrollerItem messageId={`q${i}`} scrollAnchor>
                      <Message align="end">
                        <MessageContent>
                          <Bubble align="end" variant="muted">
                            <BubbleContent className="whitespace-pre-wrap">{turn.question}</BubbleContent>
                          </Bubble>
                        </MessageContent>
                      </Message>
                    </MessageScrollerItem>
                    <MessageScrollerItem messageId={`a${i}`}>
                      <Message>
                        <MessageContent>
                          {"pending" in turn ? (
                            <p className="text-muted-foreground flex items-center gap-2 text-sm">
                              <Spinner /> {t("Searching the files…")}
                            </p>
                          ) : turn.answer ? (
                            <>
                              <Bubble variant="ghost">
                                <BubbleContent>
                                  <AnswerText text={turn.answer} sources={turn.sources} onCite={(source) => onSource({ turn: i, source })} />
                                </BubbleContent>
                              </Bubble>
                              <Card title={t("Sources")}>
                                <ul className="divide-y">
                                  {turn.sources.map((s) => (
                                    <li key={s.n}>
                                      <button type="button" aria-current={cited?.turn === i && cited.source.n === s.n ? "true" : undefined} onClick={() => onSource({ turn: i, source: s })} className="hover:bg-foreground/[0.035] aria-[current=true]:bg-foreground/[0.05] flex w-full items-start gap-3 px-4 py-2.5 text-left transition-colors">
                                        <span className="flex size-6 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold" style={{ background: tint(categoryColor(s.category), 14), color: categoryColor(s.category) }}>
                                          {s.n}
                                        </span>
                                        <span className="grid min-w-0 flex-1 gap-0.5">
                                          <span className="flex items-center gap-2">
                                            <span className="truncate text-sm font-medium">{s.title}</span>
                                            <span className="text-muted-foreground ml-auto shrink-0 text-xs">{categoryLabel(s.category)}</span>
                                          </span>
                                          <span className="text-muted-foreground line-clamp-2 text-xs">{s.text}</span>
                                        </span>
                                      </button>
                                    </li>
                                  ))}
                                </ul>
                              </Card>
                            </>
                          ) : (
                            <Bubble variant="outline">
                              <BubbleContent className="text-muted-foreground flex items-start gap-2">
                                <TriangleAlert className="mt-0.5 size-4 shrink-0 text-amber-600" />
                                {t("I don't know: the knowledge base files don't answer this.")}
                              </BubbleContent>
                            </Bubble>
                          )}
                        </MessageContent>
                      </Message>
                    </MessageScrollerItem>
                  </React.Fragment>
                ))}
              </MessageScrollerContent>
            </MessageScrollerViewport>
            <MessageScrollerButton aria-label={t("Scroll to the latest answer")} />
          </MessageScroller>
        </MessageScrollerProvider>
      ) : (
        <div className="grid min-h-0 flex-1 place-items-center p-6">
          <div className="grid justify-items-center gap-4">
            <EmptyState
              variant="plain"
              density="dense"
              icon={<MessageCircleQuestion />}
              title={t("Ask about your files")}
              description={empty ? t("Answers come only from the knowledge base. Add files first.") : t("Answers come only from the knowledge base, with the files they're from. If the files don't say, you'll be told.")}
            />
            {examples.length ? (
              <div className="flex max-w-md flex-wrap justify-center gap-2">
                {examples.map((q) => (
                  <Button key={q} type="button" variant="outline" size="sm" className="h-auto rounded-full py-1.5 whitespace-normal" onClick={() => onAsk(q)}>
                    {q}
                  </Button>
                ))}
              </div>
            ) : null}
          </div>
        </div>
      )}
      <form
        className="px-3 pb-3 md:px-8 md:pb-4"
        onSubmit={(e) => {
          e.preventDefault()
          submit()
        }}
      >
        <InputGroup className="mx-auto max-w-2xl">
          <InputGroupTextarea
            ref={inputRef}
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault()
                submit()
              }
            }}
            rows={1}
            maxLength={1000}
            placeholder={t("Ask a question…")}
            aria-label={t("Question")}
            className="max-h-32 min-h-0 py-2"
          />
          <InputGroupAddon align="inline-end" className="self-end pb-1">
            <InputGroupButton type="submit" variant="default" size="icon-xs" className="rounded-md" disabled={busy || question.trim().length < 2} aria-label={t("Ask")}>
              {busy ? <Spinner /> : <ArrowUp />}
            </InputGroupButton>
          </InputGroupAddon>
        </InputGroup>
      </form>
    </div>
  )
}

function DocumentPane({ doc, cited, canManage, actions, onOpenFile, onRetry, onBack, onPatch }: { doc: Doc; cited: KbSource | null; canManage: boolean; actions: MenuAction[]; onOpenFile: () => void; onRetry: () => void; onBack: () => void; onPatch: (body: { category?: string }) => void }) {
  const Icon = CATEGORY_ICONS[doc.category] ?? Folder
  const color = categoryColor(doc.category)
  return (
    <div className="flex h-full min-h-0 flex-col">
      <DetailHeader onBack={onBack} backLabel={cited ? t("Back to the answer") : undefined}>
        {cited ? (
          <Button variant="ghost" size="sm" className="text-muted-foreground hidden md:inline-flex" onClick={onBack}>
            <ArrowLeft /> {t("Back to the answer")}
          </Button>
        ) : null}
        <div className="ml-auto flex items-center gap-1">
          <IconAction label={t("Open file")} onClick={onOpenFile}>
            <FileText />
          </IconAction>
          <ActionMenuButton actions={actions} label={t("File actions")} />
        </div>
      </DetailHeader>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto grid max-w-2xl gap-5 px-4 py-6 md:px-8 md:pb-12">
          <section className="flex items-start gap-4">
            <button type="button" onClick={onOpenFile} aria-label={t("Open file")} className="focus-visible:ring-ring/50 shrink-0 rounded-xl outline-none transition-transform hover:scale-[1.04] focus-visible:ring-[3px] motion-reduce:transition-none">
              <FileBadge file={{ name: doc.fileName, mediaType: doc.mediaType }} className="size-14 rounded-xl" />
            </button>
            <div className="grid min-w-0 gap-1.5 pt-1">
              <h1 className="truncate text-2xl font-semibold tracking-tight">{doc.title}</h1>
              <p className="text-muted-foreground flex items-center gap-1.5 text-sm">
                <Icon className="size-3.5 shrink-0" style={{ color: categoryColor(doc.category) }} />
                {categoryLabel(doc.category)}
              </p>
            </div>
          </section>

          {cited ? (
            <Card title={t("Quoted in the answer")}>
              <figure className="grid gap-3 px-4 pt-1 pb-4">
                <blockquote className="text-foreground/85 border-l-2 pl-3 text-sm leading-6 whitespace-pre-wrap" style={{ borderColor: color }}>
                  <span className="mr-1.5 inline-flex size-5 items-center justify-center rounded-full align-[1px] text-[10px] font-semibold" style={{ background: tint(color, 14), color }}>
                    {cited.n}
                  </span>
                  {cited.text}
                </blockquote>
                <Button size="sm" variant="outline" className="justify-self-start" onClick={onOpenFile}>
                  <FileText /> {t("Open file")}
                </Button>
              </figure>
            </Card>
          ) : null}

          {doc.status === "failed" ? (
            <p className="flex items-start gap-2 rounded-xl border px-4 py-3 text-sm">
              <TriangleAlert className="mt-0.5 size-4 shrink-0 text-amber-600" />
              <span>
                {t("This file couldn't be read, so answers don't use it.")} <span className="text-muted-foreground">{t(doc.error ?? "")}</span>
              </span>
              {canManage ? (
                <Button size="sm" variant="outline" className="ml-auto shrink-0" onClick={onRetry}>
                  <RotateCw /> {t("Try again")}
                </Button>
              ) : null}
            </p>
          ) : doc.status === "processing" ? (
            <p className="text-muted-foreground flex items-center gap-2 rounded-xl border px-4 py-3 text-sm">
              <Loader2 className="size-4 animate-spin" /> {t("Reading and classifying…")}
            </p>
          ) : null}

          {doc.summary || doc.tags.length ? (
            <Card title={t("Summary")}>
              <div className="grid gap-3 px-4 pt-1 pb-4">
                {doc.summary ? <p className="text-foreground/85 text-sm leading-6">{doc.summary}</p> : null}
                {doc.tags.length ? (
                  <span className="flex flex-wrap gap-1">
                    {doc.tags.map((tag) => (
                      <span key={tag} className="rounded-md border px-1.5 py-0.5 text-xs">
                        {tag}
                      </span>
                    ))}
                  </span>
                ) : null}
              </div>
            </Card>
          ) : null}

          <Card title={t("Details")}>
            <ul className="divide-y">
              <li className="flex items-center gap-3 px-4 py-2.5">
                <span className="text-muted-foreground w-28 shrink-0 text-xs">{t("Category")}</span>
                {canManage ? (
                  <Select value={doc.category} onValueChange={(category) => onPatch({ category })}>
                    <SelectTrigger size="sm" className="w-44" aria-label={t("Category")}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {KB_CATEGORIES.map((c) => (
                        <SelectItem key={c.id} value={c.id}>
                          {t(c.label)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                ) : (
                  <span className="text-sm">{categoryLabel(doc.category)}</span>
                )}
              </li>
              <li className="flex items-center gap-3 px-4 py-2.5">
                <span className="text-muted-foreground w-28 shrink-0 text-xs">{t("File")}</span>
                <span className="min-w-0 truncate text-sm">
                  {doc.fileName} · {Math.max(1, Math.round(doc.size / 1024))} KB
                </span>
              </li>
              <li className="flex items-center gap-3 px-4 py-2.5">
                <span className="text-muted-foreground w-28 shrink-0 text-xs">{t("Added")}</span>
                <span className="text-sm" suppressHydrationWarning>{shortDate(String(doc.createdAt))}</span>
              </li>
              {doc.status === "ready" ? (
                <li className="flex items-center gap-3 px-4 py-2.5">
                  <span className="text-muted-foreground w-28 shrink-0 text-xs">{t("Search")}</span>
                  <span className="text-sm">{t("Searchable in {n} fragments.", { n: doc.chunkCount })}</span>
                </li>
              ) : null}
            </ul>
          </Card>
        </div>
      </div>
    </div>
  )
}
