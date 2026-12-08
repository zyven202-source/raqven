import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  ImagePlus,
  Loader2,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
  XCircle,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { useProducts } from "@/hooks/useProducts";
import { useStockImport } from "@/hooks/useStockImport";
import {
  STOCK_UNITS,
  blankDraft,
  draftFromExtracted,
  normalizeExtractedItem,
  summarizeSummary,
  toImportPayload,
  validRowCount,
  validateRows,
  type DraftRow,
  type ExistingProduct,
  type ExtractedItem,
  type ImportMode,
  type ImportSummary,
  type RowIssues,
} from "@/lib/stock-import";
import { cn } from "@/lib/utils";

type Stage = "capture" | "processing" | "review" | "importing" | "done";

const MODE_LABEL: Record<ImportMode, string> = {
  create: "New product",
  update: "Update details",
  increase: "Add stock",
  skip: "Skip",
};

function newBatchId(): string {
  const source = globalThis.crypto as
    { randomUUID?: () => string; getRandomValues: (values: Uint8Array) => Uint8Array } | undefined;
  if (source && typeof source.randomUUID === "function") return source.randomUUID();
  if (!source) return `${Date.now()}-local`;
  const bytes = source.getRandomValues(new Uint8Array(16));
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x40;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function Notice({
  tone,
  children,
}: {
  tone: "caution" | "negative" | "neutral" | "positive";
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

function RowField({
  label,
  children,
  className,
}: {
  label: string;
  children: React.ReactNode;
  className?: string | undefined;
}) {
  return (
    <label className={cn("block min-w-0 text-[11px] font-medium text-muted-foreground", className)}>
      <span className="mb-1 block">{label}</span>
      {children}
    </label>
  );
}

/**
 * AI Stock Import.
 *
 * The flow is deliberately four explicit steps: choose a photograph, wait for
 * the model, correct the rows, then confirm. Nothing is written until the last
 * button — closing the sheet, cancelling a slow read, or walking away leaves
 * inventory untouched.
 */
export function StockImportSheet({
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
  const { extract, importRows } = useStockImport(shopId);

  const [stage, setStage] = useState<Stage>("capture");
  const [rows, setRows] = useState<DraftRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [batchId, setBatchId] = useState<string | null>(null);
  const [model, setModel] = useState<string | null>(null);
  const [truncated, setTruncated] = useState(false);
  const [summary, setSummary] = useState<ImportSummary | null>(null);

  const cameraRef = useRef<HTMLInputElement>(null);
  const galleryRef = useRef<HTMLInputElement>(null);
  const lastFileRef = useRef<File | null>(null);
  const runRef = useRef(0);

  const existing = useMemo<ExistingProduct[]>(
    () =>
      (productsQuery.data ?? []).map((product) => ({
        id: product.id,
        name: product.name,
        barcode: product.barcode,
        selling_price: Number(product.selling_price),
        buying_price: Number(product.buying_price),
        unit: product.unit,
      })),
    [productsQuery.data],
  );

  const issues = useMemo<Record<string, RowIssues>>(
    () => validateRows(rows, existing),
    [rows, existing],
  );
  const ready = useMemo(() => validRowCount(rows, issues), [rows, issues]);
  const attention = useMemo(
    () => rows.filter((row) => (issues[row.id]?.blocking.length ?? 0) > 0).length,
    [rows, issues],
  );

  // An object URL is a resource, so it is released when it is replaced or the
  // sheet unmounts — not left behind for the tab's lifetime.
  useEffect(() => {
    if (!previewUrl) return;
    return () => URL.revokeObjectURL(previewUrl);
  }, [previewUrl]);

  function reset() {
    runRef.current += 1;
    setStage("capture");
    setRows([]);
    setError(null);
    setSummary(null);
    setBatchId(null);
    setModel(null);
    setTruncated(false);
    setPreviewUrl(null);
    lastFileRef.current = null;
  }

  function handleOpenChange(next: boolean) {
    onOpenChange(next);
    if (!next) reset();
  }

  async function handleFile(file: File | null | undefined) {
    if (!file) return;
    const run = runRef.current + 1;
    runRef.current = run;
    lastFileRef.current = file;
    setError(null);
    setSummary(null);
    setRows([]);
    setBatchId(null);
    setStage("processing");
    setPreviewUrl(URL.createObjectURL(file));

    try {
      const result = await extract.mutateAsync(file);
      if (run !== runRef.current) return;
      const items = result.items
        .map(normalizeExtractedItem)
        .filter((item): item is ExtractedItem => item !== null);
      setBatchId(newBatchId());
      setModel(result.model);
      setTruncated(result.truncated);
      setRows(items.map((item) => draftFromExtracted(item, existing)));
      setStage("review");
    } catch (cause) {
      if (run !== runRef.current) return;
      setError(cause instanceof Error ? cause.message : "The list could not be read.");
      setStage("capture");
    }
  }

  function patchRow(id: string, patch: Partial<DraftRow>) {
    setRows((current) => current.map((row) => (row.id === id ? { ...row, ...patch } : row)));
  }

  function removeRow(id: string) {
    setRows((current) => current.filter((row) => row.id !== id));
  }

  function cancelProcessing() {
    runRef.current += 1;
    setStage("capture");
  }

  async function confirmImport() {
    if (!batchId || ready === 0) return;
    const payload = toImportPayload(rows, issues);
    if (payload.length === 0) {
      setError("No rows are ready yet. Check the highlighted fields.");
      return;
    }

    setError(null);
    setStage("importing");
    try {
      // The same batch id is reused if this request is retried, so a lost
      // response cannot add the stock a second time.
      const result = await importRows.mutateAsync({ batchId, rows: payload });
      setSummary(result);
      setStage("done");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The import could not be saved.");
      setStage("review");
    }
  }

  const busy = stage === "processing" || stage === "importing";

  return (
    <Sheet open={open} onOpenChange={handleOpenChange}>
      <SheetContent
        side="bottom"
        className="max-h-[94vh] overflow-y-auto px-5 pb-6 pt-5"
        onPointerDownOutside={(event) => {
          // A slow request must be cancelled explicitly; a stray tap should not
          // silently throw away a reviewed list.
          if (busy) event.preventDefault();
        }}
      >
        <SheetHeader className="text-left">
          <p className="eyebrow flex items-center gap-1.5">
            <Sparkles className="size-3.5" aria-hidden /> AI Stock Import
          </p>
          <SheetTitle className="text-base">
            {stage === "capture"
              ? "Photograph your stock list"
              : stage === "processing"
                ? "Reading the list"
                : stage === "done"
                  ? "Import finished"
                  : "Check what was read"}
          </SheetTitle>
          <SheetDescription className="text-sm">
            {stage === "capture"
              ? "One photo of a handwritten list. SAVO reads the products, prices and quantities — you check them before anything is saved."
              : stage === "processing"
                ? "Keep this screen open. Nothing is saved until you confirm."
                : stage === "done"
                  ? "These results come from the database, not from the model."
                  : "Correct anything the model misread. Nothing is written until you confirm at the bottom."}
          </SheetDescription>
        </SheetHeader>

        {error ? (
          <div className="mt-4">
            <Notice tone="negative">{error}</Notice>
          </div>
        ) : null}

        {/* ------------------------------------------------------------ capture */}
        {stage === "capture" ? (
          <div className="mt-5 space-y-4">
            {previewUrl ? (
              <img
                src={previewUrl}
                alt="The stock list you tried to read"
                className="max-h-44 w-full rounded-lg border border-border object-cover"
              />
            ) : (
              <div className="rounded-lg border border-dashed border-line-strong bg-sunken px-4 py-6 text-center">
                <Camera className="mx-auto size-7 text-muted-foreground" aria-hidden />
                <p className="mt-2 text-sm font-medium">A whole page in one frame</p>
                <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                  Ruled paper, a notebook or a price sheet all work. Good light and a flat page
                  matter more than a new phone.
                </p>
              </div>
            )}

            <input
              ref={cameraRef}
              type="file"
              accept="image/*"
              capture="environment"
              className="sr-only"
              aria-label="Take a photo of the stock list"
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = "";
                void handleFile(file);
              }}
            />
            <input
              ref={galleryRef}
              type="file"
              accept="image/*"
              className="sr-only"
              aria-label="Choose a stock list photo from the gallery"
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = "";
                void handleFile(file);
              }}
            />

            <Button className="h-12 w-full" onClick={() => cameraRef.current?.click()}>
              <Camera className="size-5" /> Take a photo
            </Button>
            <Button
              variant="outline"
              className="h-12 w-full"
              onClick={() => galleryRef.current?.click()}
            >
              <ImagePlus className="size-5" /> Choose from gallery
            </Button>

            {lastFileRef.current && error ? (
              <Button
                variant="ghost"
                className="h-10 w-full"
                onClick={() => void handleFile(lastFileRef.current)}
              >
                <RefreshCw className="size-4" /> Try that photo again
              </Button>
            ) : null}

            <p className="text-xs leading-relaxed text-muted-foreground">
              The photo is sent securely to read the list and is not kept after the import.
            </p>
          </div>
        ) : null}

        {/* --------------------------------------------------------- processing */}
        {stage === "processing" ? (
          <div className="mt-6 space-y-4" role="status" aria-live="polite">
            {previewUrl ? (
              <img
                src={previewUrl}
                alt="The stock list being read"
                className="max-h-52 w-full rounded-lg border border-border object-cover"
              />
            ) : null}
            <div className="flex items-center justify-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" aria-hidden />
              Reading names, prices and quantities…
            </div>
            <Button variant="outline" className="h-11 w-full" onClick={cancelProcessing}>
              Cancel
            </Button>
          </div>
        ) : null}

        {/* ------------------------------------------------------------- review */}
        {stage === "review" || stage === "importing" ? (
          <div className="mt-5 space-y-4">
            <div className="grid grid-cols-2 gap-2">
              <div className="rounded-lg border border-border bg-card px-3.5 py-2.5">
                <p className="eyebrow">Detected</p>
                <p className="tnum mt-1 font-display text-xl font-semibold">{rows.length}</p>
              </div>
              <div className="rounded-lg border border-border bg-card px-3.5 py-2.5">
                <p className="eyebrow">Ready</p>
                <p className="tnum mt-1 font-display text-xl font-semibold">{ready}</p>
              </div>
            </div>

            {truncated ? (
              <Notice tone="caution">
                This list was long, so only the first rows were read. Import these, then photograph
                the rest.
              </Notice>
            ) : null}

            {attention > 0 ? (
              <Notice tone="caution">
                <span className="font-medium">
                  {attention} row{attention === 1 ? "" : "s"} need attention
                </span>
                <span className="mt-0.5 block text-xs">
                  Fix the highlighted fields, or remove the row. Only ready rows are imported.
                </span>
              </Notice>
            ) : null}

            {model ? (
              <p className="text-[11px] text-muted-foreground">
                Read with <span className="font-medium text-foreground">{model}</span> · prices in{" "}
                {currency}
              </p>
            ) : null}

            <ul className="space-y-3">
              {rows.map((row, index) => {
                const rowIssues = issues[row.id] ?? { blocking: [], warnings: [] };
                const skipped = row.mode === "skip";
                return (
                  <li
                    key={row.id}
                    className={cn(
                      "rounded-xl border border-border bg-card p-3",
                      skipped && "opacity-65",
                    )}
                  >
                    <div className="flex items-start gap-2">
                      <span className="tnum mt-2.5 w-5 shrink-0 text-xs text-muted-foreground">
                        {index + 1}
                      </span>
                      <div className="min-w-0 flex-1">
                        <Input
                          value={row.name}
                          onChange={(event) => patchRow(row.id, { name: event.target.value })}
                          aria-label={`Product ${index + 1} name`}
                          placeholder="Product name"
                          className="h-11 font-medium"
                          autoComplete="off"
                        />
                      </div>
                      <Button
                        size="icon"
                        variant="ghost"
                        className="size-10 shrink-0"
                        aria-label={`Remove ${row.name || `row ${index + 1}`}`}
                        onClick={() => removeRow(row.id)}
                      >
                        <Trash2 className="size-4" />
                      </Button>
                    </div>

                    <div className="mt-2 flex flex-wrap items-center gap-2 pl-7">
                      {row.existingName ? (
                        <>
                          <span className="rounded-full bg-secondary px-2 py-0.5 text-[11px] font-semibold">
                            In stock: {row.existingName}
                          </span>
                          <Select
                            value={row.mode}
                            onValueChange={(value) =>
                              patchRow(row.id, { mode: value as ImportMode })
                            }
                          >
                            <SelectTrigger
                              className="h-9 w-[9.5rem]"
                              aria-label={`What to do with ${row.name}`}
                            >
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="increase">Add stock</SelectItem>
                              <SelectItem value="update">Update details</SelectItem>
                              <SelectItem value="skip">Skip this row</SelectItem>
                            </SelectContent>
                          </Select>
                        </>
                      ) : (
                        <span className="rounded-full bg-sunken px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                          {MODE_LABEL[row.mode]}
                        </span>
                      )}
                      {row.crossedOut ? (
                        <span className="rounded-full bg-negative-soft px-2 py-0.5 text-[11px] font-semibold text-negative">
                          Crossed out
                        </span>
                      ) : null}
                      {row.confidence < 0.6 ? (
                        <span className="rounded-full bg-caution-soft px-2 py-0.5 text-[11px] font-semibold text-caution">
                          Unsure
                        </span>
                      ) : null}
                    </div>

                    <div className="mt-2.5 grid grid-cols-2 gap-2">
                      <RowField label={`Selling (${currency})`}>
                        <Input
                          value={row.sellingPrice}
                          onChange={(event) =>
                            patchRow(row.id, { sellingPrice: event.target.value })
                          }
                          inputMode="decimal"
                          placeholder="0"
                          className="tnum h-10"
                          aria-label={`Selling price for ${row.name || `row ${index + 1}`}`}
                        />
                      </RowField>
                      <RowField label={`Buying (${currency})`}>
                        <Input
                          value={row.buyingPrice}
                          onChange={(event) =>
                            patchRow(row.id, { buyingPrice: event.target.value })
                          }
                          inputMode="decimal"
                          placeholder="0"
                          className="tnum h-10"
                          aria-label={`Buying price for ${row.name || `row ${index + 1}`}`}
                        />
                      </RowField>
                      <RowField label="Quantity">
                        <Input
                          value={row.quantity}
                          onChange={(event) => patchRow(row.id, { quantity: event.target.value })}
                          inputMode="decimal"
                          placeholder="0"
                          className="tnum h-10"
                          aria-label={`Quantity for ${row.name || `row ${index + 1}`}`}
                        />
                      </RowField>
                      <RowField label="Sold by">
                        <Select
                          value={row.unit || "pc"}
                          onValueChange={(value) => patchRow(row.id, { unit: value })}
                        >
                          <SelectTrigger
                            className="h-10"
                            aria-label={`Unit for ${row.name || `row ${index + 1}`}`}
                          >
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {STOCK_UNITS.map((unit) => (
                              <SelectItem key={unit} value={unit}>
                                {unit}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </RowField>
                      <RowField label="Category">
                        <Input
                          value={row.category}
                          onChange={(event) => patchRow(row.id, { category: event.target.value })}
                          placeholder="Optional"
                          className="h-10"
                          aria-label={`Category for ${row.name || `row ${index + 1}`}`}
                        />
                      </RowField>
                      <RowField label="Barcode">
                        <Input
                          value={row.barcode}
                          onChange={(event) => patchRow(row.id, { barcode: event.target.value })}
                          inputMode="numeric"
                          placeholder="Optional"
                          className="tnum h-10"
                          aria-label={`Barcode for ${row.name || `row ${index + 1}`}`}
                        />
                      </RowField>
                    </div>

                    {rowIssues.blocking.length > 0 ? (
                      <ul className="mt-2 space-y-1">
                        {rowIssues.blocking.map((message) => (
                          <li
                            key={message}
                            className="flex items-start gap-1.5 text-xs text-negative"
                          >
                            <XCircle className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                            {message}
                          </li>
                        ))}
                      </ul>
                    ) : null}
                    {rowIssues.warnings.length > 0 ? (
                      <ul className="mt-2 space-y-1">
                        {rowIssues.warnings.map((message) => (
                          <li
                            key={message}
                            className="flex items-start gap-1.5 text-xs text-muted-foreground"
                          >
                            <AlertTriangle
                              className="mt-0.5 size-3.5 shrink-0 text-caution"
                              aria-hidden
                            />
                            {message}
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
              onClick={() => setRows((current) => [...current, blankDraft()])}
            >
              <Plus className="size-4" /> Add a missing row
            </Button>

            <div className="sticky bottom-0 -mx-5 mt-2 border-t border-border bg-background/95 px-5 pb-1 pt-3 backdrop-blur">
              <Button
                className="h-12 w-full"
                disabled={ready === 0 || stage === "importing"}
                onClick={() => void confirmImport()}
              >
                {stage === "importing" ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <CheckCircle2 className="size-4" />
                )}
                {stage === "importing"
                  ? "Saving…"
                  : `Import ${ready} product${ready === 1 ? "" : "s"}`}
              </Button>
              <Button
                variant="ghost"
                className="mt-1 h-10 w-full"
                onClick={() => handleOpenChange(false)}
                disabled={stage === "importing"}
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
                <p className="eyebrow">Restocked</p>
                <p className="tnum mt-1 font-display text-xl font-semibold">{summary.restocked}</p>
              </div>
              <div className="rounded-lg border border-border bg-card px-3 py-2.5">
                <p className="eyebrow">Updated</p>
                <p className="tnum mt-1 font-display text-xl font-semibold">{summary.updated}</p>
              </div>
            </div>

            {summary.replayed ? (
              <Notice tone="positive">
                This batch was already saved earlier. Nothing was added twice.
              </Notice>
            ) : (
              <Notice tone="positive">{summarizeSummary(summary) || "The import finished."}</Notice>
            )}

            {summary.failed > 0 ? (
              <Notice tone="caution">
                {summary.failed} row{summary.failed === 1 ? "" : "s"} could not be saved. The reason
                is listed below; nothing was half-written for those rows.
              </Notice>
            ) : null}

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
                        : result.status === "restocked"
                          ? "Stock added"
                          : result.status === "updated"
                            ? "Details updated"
                            : result.status === "skipped"
                              ? "Skipped"
                              : result.error || "Could not be saved"}
                    </p>
                  </div>
                </li>
              ))}
            </ul>

            <Button className="h-12 w-full" onClick={() => handleOpenChange(false)}>
              Done
            </Button>
            <Button
              variant="outline"
              className="h-11 w-full"
              onClick={() => {
                reset();
                window.setTimeout(() => cameraRef.current?.click(), 0);
              }}
            >
              <Camera className="size-4" /> Import another list
            </Button>
          </div>
        ) : null}
      </SheetContent>
    </Sheet>
  );
}
