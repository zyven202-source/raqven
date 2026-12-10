import { useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  BookOpen,
  Check,
  CheckCircle2,
  ClipboardPaste,
  Copy,
  Download,
  FileSpreadsheet,
  FileUp,
  Loader2,
  Plus,
  Trash2,
  XCircle,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useCategories, useProducts } from "@/hooks/useProducts";
import { useBulkImport } from "@/hooks/useBulkImport";
import {
  BULK_CHATGPT_PROMPT,
  BULK_COLUMNS,
  BULK_MAX_ROWS,
  BULK_REQUIRED_COLUMNS,
  blankBulkRow,
  bulkTemplateCsv,
  countBulkRows,
  newBulkId,
  parseBulkText,
  toBulkPayload,
  validateBulkRows,
  type BulkRow,
  type BulkRowIssues,
} from "@/lib/bulk-products";
import { STOCK_UNITS, normalizeUnit, type ImportSummary } from "@/lib/stock-import";
import { cn } from "@/lib/utils";

type Stage = "input" | "grid" | "done";

function Banner({
  tone,
  children,
}: {
  tone: "caution" | "negative" | "positive" | "neutral";
  children: React.ReactNode;
}) {
  return (
    <div
      className={cn(
        "flex items-start gap-2 rounded-lg border px-3 py-2.5 text-sm leading-relaxed",
        tone === "negative" && "border-negative/30 bg-negative-soft/60 text-negative",
        tone === "caution" && "border-caution/30 bg-caution-soft/50 text-foreground",
        tone === "positive" && "border-positive/30 bg-positive-soft/50 text-foreground",
        tone === "neutral" && "border-border bg-sunken text-muted-foreground",
      )}
      role={tone === "negative" ? "alert" : "status"}
    >
      {tone === "negative" ? (
        <XCircle className="mt-0.5 size-4 shrink-0" aria-hidden />
      ) : tone === "positive" ? (
        <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-positive" aria-hidden />
      ) : (
        <AlertTriangle className="mt-0.5 size-4 shrink-0 text-caution" aria-hidden />
      )}
      <div className="min-w-0">{children}</div>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block min-w-0 text-[11px] font-medium text-muted-foreground">
      <span className="mb-1 block">{label}</span>
      {children}
    </label>
  );
}

/**
 * Bulk Add Products.
 *
 * Two ways in — paste from a spreadsheet, or upload a CSV — then the same
 * editable grid and one explicit "Validate" step. Nothing is written until the
 * rows pass the check and the user confirms, and a replayed batch id means a
 * lost response cannot add the same products twice.
 */
export function BulkAddSheet({
  shopId,
  currency = "KES",
  open,
  onOpenChange,
}: {
  shopId: string;
  currency?: string | undefined;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const productsQuery = useProducts({ shopId, limit: 200 });
  const categoriesQuery = useCategories(shopId);
  const { importRows } = useBulkImport(shopId);

  const [stage, setStage] = useState<Stage>("input");
  const [rows, setRows] = useState<BulkRow[]>([]);
  const [validated, setValidated] = useState(false);
  const [pasteText, setPasteText] = useState("");
  const [pasting, setPasting] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [notes, setNotes] = useState<string[]>([]);
  const [summary, setSummary] = useState<ImportSummary | null>(null);
  const [pending, setPending] = useState(false);
  const [promptCopied, setPromptCopied] = useState(false);

  const fileRef = useRef<HTMLInputElement>(null);
  const batchIdRef = useRef<string | null>(null);
  const sentRowsRef = useRef<BulkRow[]>([]);

  const existing = useMemo(
    () => (productsQuery.data ?? []).map((product) => ({ id: product.id, name: product.name })),
    [productsQuery.data],
  );

  // Only the shop's own categories are offered, so an imported row never
  // invents a new category from a spelling in a photo-to-text reply.
  const categoryNames = useMemo(
    () => (categoriesQuery.data ?? []).map((category) => category.name),
    [categoriesQuery.data],
  );

  const issues = useMemo<Record<string, BulkRowIssues>>(
    () => validateBulkRows(rows, existing, categoryNames),
    [rows, existing, categoryNames],
  );
  const counts = useMemo(() => countBulkRows(rows, issues), [rows, issues]);

  function reset() {
    setStage("input");
    setRows([]);
    setValidated(false);
    setPasteText("");
    setPasting(false);
    setMessage(null);
    setNotes([]);
    setSummary(null);
    setPending(false);
    batchIdRef.current = null;
    sentRowsRef.current = [];
  }

  function handleOpenChange(next: boolean) {
    onOpenChange(next);
    if (!next) reset();
  }

  /** Any change to the draft invalidates the check and the batch identity. */
  function changeRows(next: BulkRow[]) {
    setRows(next);
    setValidated(false);
    batchIdRef.current = null;
  }

  function loadText(text: string, options: { append?: boolean; requireHeader?: boolean }) {
    const result = parseBulkText(text, { requireHeader: options.requireHeader ?? false });
    setNotes(result.errors);
    setMessage(null);

    if (result.rows.length === 0) {
      if (result.errors.length === 0) setMessage("There were no product rows to read.");
      return;
    }

    const next = options.append ? [...rows, ...result.rows].slice(0, BULK_MAX_ROWS) : result.rows;
    changeRows(next);
    setSummary(null);
    setPasteText("");
    setPasting(false);
    setStage("grid");
  }

  async function handleFile(file: File | null | undefined) {
    if (!file) return;
    setNotes([]);
    setMessage(null);
    if (!/\.csv$/i.test(file.name)) {
      setMessage("Choose a .csv file. If you saved a spreadsheet, export it as CSV first.");
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setMessage("That file is larger than 5 MB. Split it into smaller lists.");
      return;
    }
    const text = await file.text();
    loadText(text, { requireHeader: true });
  }

  async function copyChatGptPrompt() {
    try {
      await navigator.clipboard.writeText(BULK_CHATGPT_PROMPT);
      setPromptCopied(true);
      window.setTimeout(() => setPromptCopied(false), 2500);
    } catch {
      setMessage(
        "The browser would not copy the prompt. Select the guide text and copy it by hand.",
      );
    }
  }

  function downloadTemplate() {
    const blob = new Blob([bulkTemplateCsv()], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "savo-bulk-products-template.csv";
    link.click();
    URL.revokeObjectURL(url);
  }

  function patchRow(id: string, patch: Partial<BulkRow>) {
    changeRows(rows.map((row) => (row.id === id ? { ...row, ...patch } : row)));
  }

  function removeRow(id: string) {
    changeRows(rows.filter((row) => row.id !== id));
  }

  function addRow() {
    const highest = rows.reduce((value, row) => Math.max(value, row.sourceRow), 0);
    changeRows([...rows, blankBulkRow(highest + 1)]);
    setStage("grid");
  }

  async function confirm() {
    const payload = toBulkPayload(rows, issues);
    if (payload.length === 0) {
      setMessage("No row passed the check. Fix the fields marked in red.");
      return;
    }

    batchIdRef.current ??= newBulkId();
    sentRowsRef.current = rows.filter((row) => (issues[row.id]?.blocking.length ?? 0) === 0);
    setMessage(null);
    setPending(true);
    try {
      const result = await importRows.mutateAsync({
        batchId: batchIdRef.current,
        rows: payload,
      });
      setSummary(result);
      setStage("done");
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : "The products could not be saved.");
    } finally {
      setPending(false);
    }
  }

  function keepFailedRows() {
    const failed = new Set(
      sentRowsRef.current
        .filter((_, index) => summary?.results[index]?.status === "failed")
        .map((row) => row.id),
    );
    setRows((current) => current.filter((row) => failed.has(row.id)));
    setSummary(null);
    setStage("grid");
    setValidated(true);
    batchIdRef.current = null;
  }

  const serverFailed = summary?.failed ?? 0;
  const canImport = validated && counts.errors === 0 && counts.ready > 0 && !pending;

  return (
    <Sheet open={open} onOpenChange={handleOpenChange}>
      <SheetContent
        side="bottom"
        className="max-h-[94vh] overflow-y-auto px-5 pb-6 pt-5"
        onPointerDownOutside={(event) => {
          if (pending) event.preventDefault();
        }}
      >
        <SheetHeader className="text-left">
          <p className="eyebrow flex items-center gap-1.5">
            <FileSpreadsheet className="size-3.5" aria-hidden /> Bulk add products
          </p>
          <SheetTitle className="text-base">
            {stage === "done" ? "Import finished" : "Add many products at once"}
          </SheetTitle>
          <SheetDescription className="text-sm">
            {stage === "done"
              ? "These results come from the database, not from this screen."
              : `Required: ${BULK_REQUIRED_COLUMNS.join(", ")}. Optional: Unit and Category. Quantity and prices must be numbers.`}
          </SheetDescription>
        </SheetHeader>

        {message ? (
          <div className="mt-4">
            <Banner tone="negative">{message}</Banner>
          </div>
        ) : null}
        {notes.length > 0 ? (
          <div className="mt-3 space-y-2">
            {notes.map((note) => (
              <Banner key={note} tone="caution">
                {note}
              </Banner>
            ))}
          </div>
        ) : null}

        {/* -------------------------------------------------------------- input */}
        {stage === "input" ? (
          <div className="mt-5 space-y-4">
            <div>
              <p className="mb-1.5 text-xs font-medium text-muted-foreground">
                Paste rows copied from Google Sheets, Excel or plain text
              </p>
              <Textarea
                value={pasteText}
                onChange={(event) => setPasteText(event.target.value)}
                rows={7}
                spellCheck={false}
                placeholder={`${BULK_COLUMNS.join("\t")}\nSugar 2kg\t24\t180\t210\tpc\tGroceries\nMilk 500ml\t12\t50\t65\tltr\tDrinks`}
                aria-label="Paste product rows"
                className="min-h-32 font-mono text-xs"
              />
              <Button
                className="mt-2 h-11 w-full"
                disabled={pasteText.trim() === ""}
                onClick={() => loadText(pasteText, { append: false })}
              >
                <ClipboardPaste className="size-4" /> Read pasted rows
              </Button>
            </div>

            <div className="flex items-center gap-3">
              <span className="h-px flex-1 bg-border" />
              <span className="text-[11px] uppercase tracking-wide text-muted-foreground">or</span>
              <span className="h-px flex-1 bg-border" />
            </div>

            <input
              ref={fileRef}
              type="file"
              accept=".csv,text/csv"
              className="sr-only"
              aria-label="Choose a CSV file of products"
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = "";
                void handleFile(file);
              }}
            />
            <Button
              variant="outline"
              className="h-12 w-full"
              onClick={() => fileRef.current?.click()}
            >
              <FileUp className="size-5" /> Upload a CSV file
            </Button>

            <Button variant="ghost" className="h-10 w-full" onClick={downloadTemplate}>
              <Download className="size-4" /> Download the CSV template
            </Button>

            <details className="rounded-xl border border-border bg-card px-3.5 py-3">
              <summary className="flex cursor-pointer list-none items-center gap-1.5 text-sm font-medium text-ink">
                <BookOpen className="size-4 shrink-0" aria-hidden /> From paper photo to SAVO rows
              </summary>
              <ol className="mt-3 space-y-2 text-xs leading-relaxed text-muted-foreground">
                <li>
                  1. Photograph the handwritten stock list with your phone. Good light, flat page.
                </li>
                <li>2. Open ChatGPT and attach the photo. Give it the prompt below and send it.</li>
                <li>
                  3. Copy the answer and paste it in the box above. Do not save it as a picture.
                </li>
                <li>4. Check the rows SAVO reads, then confirm. Nothing is saved before that.</li>
              </ol>
              <Button
                variant="outline"
                className="mt-3 h-10 w-full"
                onClick={() => void copyChatGptPrompt()}
              >
                {promptCopied ? <Check className="size-4" /> : <Copy className="size-4" />}
                {promptCopied ? "Prompt copied" : "Copy ChatGPT prompt"}
              </Button>
              <p className="mt-2 text-[11px] leading-relaxed text-muted-foreground">
                The prompt asks ChatGPT for tab-separated rows. Handwriting is often misread, so
                check every name and price before you confirm.
              </p>
            </details>

            <p className="text-xs leading-relaxed text-muted-foreground">
              The file or paste needs a header row unless you paste bare rows. A row without a Unit
              is added as one piece (pc); with a Unit, it uses SAVO's own units such as kg, ltr or
              pack. Category must be one of your shop's existing categories. Four-column files still
              work. Add {BULK_MAX_ROWS} rows at a time. Nothing is saved until you check the rows
              and confirm.
            </p>
          </div>
        ) : null}

        {/* --------------------------------------------------------------- grid */}
        {stage === "grid" ? (
          <div className="mt-5 space-y-4">
            <div className="grid grid-cols-3 gap-2" aria-live="polite">
              <div className="rounded-lg border border-border bg-card px-3 py-2.5">
                <p className="eyebrow">Rows</p>
                <p className="tnum mt-1 font-display text-xl font-semibold">{counts.total}</p>
              </div>
              <div className="rounded-lg border border-border bg-card px-3 py-2.5">
                <p className="eyebrow">Ready</p>
                <p className="tnum mt-1 font-display text-xl font-semibold">{counts.ready}</p>
              </div>
              <div className="rounded-lg border border-border bg-card px-3 py-2.5">
                <p className="eyebrow">Errors</p>
                <p
                  className={cn(
                    "tnum mt-1 font-display text-xl font-semibold",
                    counts.errors > 0 && "text-negative",
                  )}
                >
                  {counts.errors}
                </p>
              </div>
            </div>

            {counts.duplicates > 0 ? (
              <Banner tone="caution">
                <span className="font-medium">
                  {counts.duplicates} duplicate{counts.duplicates === 1 ? "" : "s"} found
                </span>
                <span className="mt-0.5 block text-xs">
                  They match a product you already have, or another row in this batch. SAVO never
                  overwrites an existing product from this screen — remove the row, or edit the
                  product on the inventory list.
                </span>
              </Banner>
            ) : null}

            {validated && counts.errors === 0 ? (
              <Banner tone="positive">
                Every row passed the check. {counts.ready} product
                {counts.ready === 1 ? " will be" : "s will be"} added when you confirm.
              </Banner>
            ) : null}

            {validated && counts.errors > 0 ? (
              <Banner tone="caution">
                <span className="font-medium">{counts.errors} row needs fixing</span>
                <span className="mt-0.5 block text-xs">
                  The problems are listed in red under each row. Only rows with no problem can be
                  saved, so nothing is half-imported.
                </span>
              </Banner>
            ) : null}

            <div className="flex flex-wrap gap-2">
              <Button variant="outline" className="h-10 flex-1" onClick={addRow}>
                <Plus className="size-4" /> Add row
              </Button>
              <Button
                variant="outline"
                className="h-10 flex-1"
                onClick={() => setPasting((value) => !value)}
              >
                <ClipboardPaste className="size-4" /> Paste data
              </Button>
            </div>

            {pasting ? (
              <div className="rounded-xl border border-border bg-card p-3">
                <p className="text-xs font-medium">
                  Paste more rows — they are added to this draft.
                </p>
                <Textarea
                  value={pasteText}
                  onChange={(event) => setPasteText(event.target.value)}
                  rows={4}
                  spellCheck={false}
                  aria-label="Paste more product rows"
                  className="mt-2 font-mono text-xs"
                />
                <div className="mt-2 flex gap-2">
                  <Button
                    className="h-10 flex-1"
                    disabled={pasteText.trim() === ""}
                    onClick={() => loadText(pasteText, { append: true })}
                  >
                    Add pasted rows
                  </Button>
                  <Button
                    variant="ghost"
                    className="h-10"
                    onClick={() => {
                      setPasting(false);
                      setPasteText("");
                    }}
                  >
                    Close
                  </Button>
                </div>
              </div>
            ) : null}

            <ul className="space-y-2">
              {rows.map((row) => {
                const rowIssues = issues[row.id] ?? {
                  blocking: [],
                  warnings: [],
                  duplicate: false,
                };
                // The parsed name may differ only by case from the shop's own
                // spelling; the select always shows the shop's version.
                const rowCategory =
                  categoryNames.find(
                    (name) => name.toLowerCase() === row.category.trim().toLowerCase(),
                  ) ?? "";
                return (
                  <li
                    key={row.id}
                    className={cn(
                      "rounded-xl border bg-card p-3",
                      rowIssues.blocking.length > 0 ? "border-negative/40" : "border-border",
                    )}
                  >
                    <div className="flex items-start gap-2">
                      <span className="tnum mt-3 w-6 shrink-0 text-xs text-muted-foreground">
                        {row.sourceRow}
                      </span>
                      <div className="min-w-0 flex-1">
                        <Input
                          value={row.name}
                          onChange={(event) => patchRow(row.id, { name: event.target.value })}
                          placeholder="Product name"
                          className="h-11 font-medium"
                          aria-label={`Product name, row ${row.sourceRow}`}
                          autoComplete="off"
                        />
                      </div>
                      <Button
                        size="icon"
                        variant="ghost"
                        className="size-10 shrink-0"
                        aria-label={`Remove row ${row.sourceRow}`}
                        onClick={() => removeRow(row.id)}
                      >
                        <Trash2 className="size-4" />
                      </Button>
                    </div>

                    <div className="mt-2 grid grid-cols-2 gap-2 pl-8">
                      <Field label="Quantity">
                        <Input
                          value={row.quantity}
                          onChange={(event) => patchRow(row.id, { quantity: event.target.value })}
                          inputMode="decimal"
                          placeholder="0"
                          className="tnum h-10"
                          aria-label={`Quantity, row ${row.sourceRow}`}
                        />
                      </Field>
                      <Field label="Unit">
                        <Select
                          value={normalizeUnit(row.unit) || ""}
                          onValueChange={(value) => patchRow(row.id, { unit: value })}
                        >
                          <SelectTrigger className="h-10" aria-label={`Unit, row ${row.sourceRow}`}>
                            <SelectValue placeholder={row.unit || "pc"} />
                          </SelectTrigger>
                          <SelectContent>
                            {STOCK_UNITS.map((unit) => (
                              <SelectItem key={unit} value={unit}>
                                {unit}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </Field>
                      <Field label="Category">
                        <Select
                          value={
                            rowCategory || (row.category.trim() ? row.category.trim() : "none")
                          }
                          onValueChange={(value) =>
                            patchRow(row.id, { category: value === "none" ? "" : value })
                          }
                        >
                          <SelectTrigger
                            className="h-10"
                            aria-label={`Category, row ${row.sourceRow}`}
                          >
                            <SelectValue placeholder={row.category || "No category"} />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="none">No category</SelectItem>
                            {row.category && !rowCategory ? (
                              <SelectItem value={row.category}>
                                {row.category} — not in your shop
                              </SelectItem>
                            ) : null}
                            {categoryNames.map((name) => (
                              <SelectItem key={name} value={name}>
                                {name}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        {categoryNames.length === 0 ? (
                          <span className="mt-1 block text-[10px] font-normal">
                            No categories yet. Add one on a product first.
                          </span>
                        ) : null}
                      </Field>
                      <Field label={`Buying (${currency})`}>
                        <Input
                          value={row.buyingPrice}
                          onChange={(event) =>
                            patchRow(row.id, { buyingPrice: event.target.value })
                          }
                          inputMode="decimal"
                          placeholder="0"
                          className="tnum h-10"
                          aria-label={`Buying price, row ${row.sourceRow}`}
                        />
                      </Field>
                      <Field label={`Selling (${currency})`}>
                        <Input
                          value={row.sellingPrice}
                          onChange={(event) =>
                            patchRow(row.id, { sellingPrice: event.target.value })
                          }
                          inputMode="decimal"
                          placeholder="0"
                          className="tnum h-10"
                          aria-label={`Selling price, row ${row.sourceRow}`}
                        />
                      </Field>
                    </div>

                    {validated && rowIssues.blocking.length > 0 ? (
                      <ul className="mt-2 space-y-1">
                        {rowIssues.blocking.map((problem) => (
                          <li
                            key={problem}
                            className="flex items-start gap-1.5 text-xs text-negative"
                          >
                            <XCircle className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                            {problem}
                          </li>
                        ))}
                      </ul>
                    ) : null}
                    {rowIssues.warnings.length > 0 ? (
                      <ul className="mt-2 space-y-1">
                        {rowIssues.warnings.map((warning) => (
                          <li
                            key={warning}
                            className="flex items-start gap-1.5 text-xs text-muted-foreground"
                          >
                            <AlertTriangle
                              className="mt-0.5 size-3.5 shrink-0 text-caution"
                              aria-hidden
                            />
                            {warning}
                          </li>
                        ))}
                      </ul>
                    ) : null}
                  </li>
                );
              })}
            </ul>

            <Button
              variant="outline"
              className="h-11 w-full"
              onClick={() => {
                changeRows([]);
                setPasteText("");
                setStage("input");
              }}
            >
              <Trash2 className="size-4" /> Clear draft
            </Button>

            <div className="sticky bottom-0 -mx-5 border-t border-border bg-background/95 px-5 pb-1 pt-3 backdrop-blur">
              <Button
                className="h-12 w-full"
                variant={validated ? "default" : "outline"}
                onClick={() => {
                  setValidated(true);
                  setNotes([]);
                }}
                disabled={rows.length === 0 || pending}
              >
                <CheckCircle2 className="size-4" /> Validate products
              </Button>
              <Button
                className="mt-1 h-12 w-full"
                disabled={!canImport}
                onClick={() => void confirm()}
              >
                {pending ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <FileSpreadsheet className="size-4" />
                )}
                {pending
                  ? "Saving…"
                  : `Add ${counts.ready} product${counts.ready === 1 ? "" : "s"}`}
              </Button>
              {!validated ? (
                <p className="mt-1.5 text-center text-[11px] text-muted-foreground">
                  Check the rows first. Nothing is saved before that.
                </p>
              ) : null}
              <Button
                variant="ghost"
                className="mt-1 h-10 w-full"
                onClick={() => handleOpenChange(false)}
                disabled={pending}
              >
                Cancel — change nothing
              </Button>
            </div>
          </div>
        ) : null}

        {/* --------------------------------------------------------------- done */}
        {stage === "done" && summary ? (
          <div className="mt-5 space-y-4">
            <div className="grid grid-cols-3 gap-2">
              <div className="rounded-lg border border-border bg-card px-3 py-2.5">
                <p className="eyebrow">Added</p>
                <p className="tnum mt-1 font-display text-xl font-semibold">{summary.imported}</p>
              </div>
              <div className="rounded-lg border border-border bg-card px-3 py-2.5">
                <p className="eyebrow">Skipped</p>
                <p className="tnum mt-1 font-display text-xl font-semibold">{summary.skipped}</p>
              </div>
              <div className="rounded-lg border border-border bg-card px-3 py-2.5">
                <p className="eyebrow">Failed</p>
                <p
                  className={cn(
                    "tnum mt-1 font-display text-xl font-semibold",
                    serverFailed > 0 && "text-negative",
                  )}
                >
                  {serverFailed}
                </p>
              </div>
            </div>

            {summary.replayed ? (
              <Banner tone="positive">
                This batch was already saved earlier. Nothing was added twice.
              </Banner>
            ) : serverFailed === 0 ? (
              <Banner tone="positive">
                The database confirmed {summary.imported} new product
                {summary.imported === 1 ? "" : "s"}. Your catalogue and stock totals are refreshing.
              </Banner>
            ) : (
              <Banner tone="caution">
                {summary.imported} saved, {serverFailed} not saved. Each reason is listed below —
                the saved rows stay saved.
              </Banner>
            )}

            <ul className="divide-y divide-border rounded-lg border border-border bg-card">
              {summary.results.map((result) => (
                <li
                  key={`${result.index}-${result.name}`}
                  className="flex items-start gap-2 px-3 py-2.5"
                >
                  {result.status === "failed" ? (
                    <XCircle className="mt-0.5 size-4 shrink-0 text-negative" aria-hidden />
                  ) : result.status === "skipped" ? (
                    <AlertTriangle className="mt-0.5 size-4 shrink-0 text-caution" aria-hidden />
                  ) : (
                    <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-positive" aria-hidden />
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{result.name || "Untitled row"}</p>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {result.status === "imported"
                        ? "Added to the catalogue"
                        : result.status === "skipped"
                          ? "Skipped"
                          : result.error || "Could not be saved"}
                    </p>
                  </div>
                </li>
              ))}
            </ul>

            {serverFailed > 0 ? (
              <Button variant="outline" className="h-11 w-full" onClick={keepFailedRows}>
                Fix the {serverFailed} row{serverFailed === 1 ? "" : "s"} that failed
              </Button>
            ) : null}

            <Button className="h-12 w-full" onClick={() => handleOpenChange(false)}>
              Done
            </Button>
            <Button
              variant="outline"
              className="h-11 w-full"
              onClick={() => {
                setStage("input");
                setRows([]);
                setSummary(null);
                setValidated(false);
                setNotes([]);
                setMessage(null);
                batchIdRef.current = null;
              }}
            >
              <Plus className="size-4" /> Add another batch
            </Button>
          </div>
        ) : null}
      </SheetContent>
    </Sheet>
  );
}
