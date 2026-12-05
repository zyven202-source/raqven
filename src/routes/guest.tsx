import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import {
  ArrowRight,
  Boxes,
  Clock,
  Eye,
  HandCoins,
  Lock,
  Minus,
  Plus,
  ReceiptText,
  ScanLine,
  ShieldCheck,
  ShoppingCart,
  Store,
  TrendingUp,
  Wallet,
} from "lucide-react";

import { PageContainer, PageHeader } from "@/components/app/AppChrome";
import { Logo } from "@/components/brand/Logo";
import { Button } from "@/components/ui/button";
import {
  GUEST_DEBTORS,
  GUEST_EXPENSES,
  GUEST_PRODUCTS,
  GUEST_SALES,
  GUEST_SHOP,
  GUEST_TOTALS,
  GUEST_WEEK,
} from "@/lib/guest-demo";
import { formatMoney } from "@/lib/format";
import { pageMeta } from "@/lib/seo";
import { cn } from "@/lib/utils";

/**
 * The guest preview.
 *
 * **What it is.** A working walk through the shop workspace with a small sample
 * shop: today's numbers, a till you can ring up, the stock ledger, the day's
 * sales, customer balances and a week of takings. Every screen is the product's
 * real layout and the same components the signed-in app uses, so a visitor
 * learns what SAVO does by using it rather than by reading a list of features.
 *
 * **What it is not.** It is not a session. There is no Supabase call on this
 * page — not one — so a guest cannot read a shop's records, and nothing a guest
 * does is written anywhere. The preview's state is React state: a reload starts
 * from the same sample figures, which is exactly what "temporary" should mean.
 * Privileged controls are visibly disabled and say why, because a button that
 * fails after you press it is worse than one that explains itself.
 *
 * The page is `noindex`: it is a tool, not a landing page, and a crawler has no
 * reason to index a demo shop as if it were a business.
 */

export const Route = createFileRoute("/guest")({
  head: () =>
    pageMeta({
      title: "SAVO guest preview — try the shop workspace",
      description:
        "Walk through SAVO with a sample shop: ring up a sale, read the stock ledger, see customer balances and a week of takings. No account needed, nothing saved.",
      path: "/guest",
      noindex: true,
    }),
  component: GuestPreviewPage,
});

type TabKey = "overview" | "pos" | "inventory" | "sales" | "debtors" | "reports";

const TABS: { key: TabKey; label: string; icon: typeof Eye }[] = [
  { key: "overview", label: "Overview", icon: Eye },
  { key: "pos", label: "Till", icon: ScanLine },
  { key: "inventory", label: "Inventory", icon: Boxes },
  { key: "sales", label: "Sales", icon: ReceiptText },
  { key: "debtors", label: "Customers", icon: HandCoins },
  { key: "reports", label: "Reports", icon: TrendingUp },
];

function GuestPreviewPage() {
  const [tab, setTab] = useState<TabKey>("overview");

  return (
    <div className="min-h-dvh bg-background/40">
      {/* ------------------------------------------------------------ header */}
      <header className="glass-header sticky top-0 z-30 pt-[env(safe-area-inset-top)]">
        <div className="mx-auto flex h-14 w-full max-w-3xl items-center gap-2 px-3">
          <Link to="/" aria-label="SAVO home" className="grid size-10 shrink-0 place-items-center">
            <Logo compact />
          </Link>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold leading-tight">{GUEST_SHOP.name}</p>
            <p className="truncate text-xs text-muted-foreground">Guest preview</p>
          </div>
          <Link
            to="/auth/login"
            className="inline-flex h-9 items-center gap-1.5 rounded-full bg-ink px-3.5 text-xs font-semibold text-background"
          >
            Sign in
            <ArrowRight className="size-3.5" aria-hidden />
          </Link>
        </div>
      </header>

      <PageContainer className="max-w-3xl">
        {/* ------------------------------------------------------------- notice */}
        <div className="mb-5 rounded-2xl border border-caution/40 bg-caution-soft/50 p-4">
          <p className="flex items-center gap-2 text-sm font-semibold text-ink">
            <Eye className="size-4 shrink-0" aria-hidden />
            You are previewing SAVO with sample data
          </p>
          <p className="mt-1.5 text-[13px] leading-relaxed text-ink-soft">
            This demo shop is not a real business, nothing you type or tap is saved, and reloading
            the page starts the sample again. The preview reads no shop&rsquo;s records and writes
            none; only the site&rsquo;s anonymous page analytics run here, as on every public page.
            Sign in to work on your own shop.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Link
              to="/auth/signup"
              className="inline-flex h-9 items-center gap-1.5 rounded-full bg-ink px-4 text-xs font-semibold text-background"
            >
              Create an account
              <ArrowRight className="size-3.5" aria-hidden />
            </Link>
            <Link
              to="/auth/login"
              className="inline-flex h-9 items-center rounded-full border border-border bg-card px-4 text-xs font-medium text-ink"
            >
              I already have one
            </Link>
          </div>
        </div>

        {/* --------------------------------------------------------------- tabs */}
        <div
          role="tablist"
          aria-label="Guest preview screens"
          className="-mx-1 mb-5 flex gap-1.5 overflow-x-auto px-1 pb-1 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {TABS.map((entry) => (
            <button
              key={entry.key}
              type="button"
              role="tab"
              aria-selected={tab === entry.key}
              onClick={() => setTab(entry.key)}
              className={cn(
                "press inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-xs font-medium",
                tab === entry.key
                  ? "border-ink bg-ink text-background"
                  : "border-border bg-card text-ink-soft",
              )}
            >
              <entry.icon className="size-3.5" aria-hidden />
              {entry.label}
            </button>
          ))}
        </div>

        {tab === "overview" ? <Overview /> : null}
        {tab === "pos" ? <Till /> : null}
        {tab === "inventory" ? <Inventory /> : null}
        {tab === "sales" ? <Sales /> : null}
        {tab === "debtors" ? <Debtors /> : null}
        {tab === "reports" ? <Reports /> : null}

        <GuestBoundaryNote />
      </PageContainer>
    </div>
  );
}

/* ------------------------------------------------------------------ panels */

function Overview() {
  const stats = [
    { label: "Sales today", value: formatMoney(GUEST_TOTALS.today) },
    { label: "Transactions", value: String(GUEST_TOTALS.transactions) },
    { label: "Low on stock", value: String(GUEST_TOTALS.lowStock) },
    { label: "Owed by customers", value: formatMoney(GUEST_TOTALS.debtors) },
  ];

  return (
    <section aria-label="Overview">
      <PageHeader
        eyebrow="Home"
        title="Today, at a glance"
        subtitle="The four numbers a shop checks first: what came in, how many sales it took, what is running low, and who owes money."
      />

      <div className="grid grid-cols-2 gap-3">
        {stats.map((stat) => (
          <div key={stat.label} className="rounded-2xl border border-border bg-card p-4">
            <p className="text-xs font-medium text-muted-foreground">{stat.label}</p>
            <p className="tnum mt-1.5 font-display text-xl font-semibold text-ink">{stat.value}</p>
          </div>
        ))}
      </div>

      <div className="mt-6 grid gap-4 lg:grid-cols-2">
        <div className="rounded-2xl border border-border bg-card p-4">
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">
            Latest sales
          </p>
          <ul className="mt-3 divide-y divide-border">
            {GUEST_SALES.slice(-4)
              .reverse()
              .map((sale) => (
                <li
                  key={sale.id}
                  className="flex items-center justify-between gap-3 py-2.5 text-sm"
                >
                  <span className="flex items-center gap-2 text-ink-soft">
                    <Clock className="size-3.5 text-muted-foreground" aria-hidden />
                    {sale.time} · {sale.method}
                  </span>
                  <span className="tnum font-medium text-ink">{formatMoney(sale.total)}</span>
                </li>
              ))}
          </ul>
        </div>

        <div className="rounded-2xl border border-border bg-card p-4">
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">
            Running low
          </p>
          <ul className="mt-3 divide-y divide-border">
            {GUEST_PRODUCTS.filter((product) => product.stock <= 10).map((product) => (
              <li
                key={product.id}
                className="flex items-center justify-between gap-3 py-2.5 text-sm"
              >
                <span className="min-w-0 truncate text-ink-soft">{product.name}</span>
                <StockChip stock={product.stock} />
              </li>
            ))}
          </ul>
          <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
            Stock is a ledger, not a number you overwrite — every unit that moved has a reason.
          </p>
        </div>
      </div>
    </section>
  );
}

function Till() {
  // Cart lives in this component's state only. A reload is a fresh page, which
  // is the whole contract of a guest preview: nothing persists.
  const [cart, setCart] = useState<Record<string, number>>({});

  const lines = GUEST_PRODUCTS.filter((product) => (cart[product.id] ?? 0) > 0).map((product) => ({
    product,
    quantity: cart[product.id] ?? 0,
  }));
  const total = lines.reduce((sum, line) => sum + line.product.price * line.quantity, 0);

  function add(id: string, delta: number) {
    setCart((current) => {
      const next = { ...current };
      const quantity = Math.max(0, (next[id] ?? 0) + delta);
      if (quantity === 0) delete next[id];
      else next[id] = quantity;
      return next;
    });
  }

  return (
    <section aria-label="Till">
      <PageHeader
        eyebrow="Point of sale"
        title="Ring up a sale"
        subtitle="Tap a product to add it. This is the real till layout — the only thing missing is the account that would record the sale."
      />

      <div className="grid gap-4 lg:grid-cols-[1.1fr_0.9fr]">
        <ul className="space-y-2">
          {GUEST_PRODUCTS.map((product) => (
            <li
              key={product.id}
              className="flex items-center gap-3 rounded-xl border border-border bg-card p-3"
            >
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-ink">{product.name}</p>
                <p className="text-xs text-muted-foreground">
                  {formatMoney(product.price)} · {product.sku}
                </p>
              </div>
              <StockChip stock={product.stock} />
              <button
                type="button"
                onClick={() => add(product.id, 1)}
                disabled={product.stock === 0}
                className="press grid size-9 shrink-0 place-items-center rounded-full border border-border text-ink disabled:opacity-40"
                aria-label={`Add ${product.name}`}
              >
                <Plus className="size-4" aria-hidden />
              </button>
            </li>
          ))}
        </ul>

        <div className="h-fit rounded-2xl border border-border bg-card p-4 lg:sticky lg:top-20">
          <p className="flex items-center gap-2 text-sm font-semibold text-ink">
            <ShoppingCart className="size-4" aria-hidden />
            Current sale
          </p>
          {lines.length === 0 ? (
            <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
              Nothing added yet. Tap the plus beside a product to build a sale.
            </p>
          ) : (
            <ul className="mt-3 space-y-2">
              {lines.map((line) => (
                <li key={line.product.id} className="flex items-center gap-2 text-sm">
                  <span className="min-w-0 flex-1 truncate text-ink-soft">{line.product.name}</span>
                  <button
                    type="button"
                    onClick={() => add(line.product.id, -1)}
                    className="grid size-6 place-items-center rounded-full border border-border text-ink"
                    aria-label={`Remove one ${line.product.name}`}
                  >
                    <Minus className="size-3" aria-hidden />
                  </button>
                  <span className="tnum w-5 text-center">{line.quantity}</span>
                  <button
                    type="button"
                    onClick={() => add(line.product.id, 1)}
                    className="grid size-6 place-items-center rounded-full border border-border text-ink"
                    aria-label={`Add another ${line.product.name}`}
                  >
                    <Plus className="size-3" aria-hidden />
                  </button>
                  <span className="tnum w-16 text-right font-medium">
                    {formatMoney(line.product.price * line.quantity)}
                  </span>
                </li>
              ))}
            </ul>
          )}

          <div className="mt-3 flex items-center justify-between border-t border-border pt-3 text-sm">
            <span className="font-medium text-ink-soft">Total</span>
            <span className="tnum text-base font-semibold text-ink">{formatMoney(total)}</span>
          </div>

          <Button className="mt-3 h-11 w-full" disabled>
            <Lock className="size-4" aria-hidden />
            Sign in to record the sale
          </Button>
          <p className="mt-2 text-[11px] leading-relaxed text-muted-foreground">
            Taking payment writes to the shop&rsquo;s books, so it needs a real account. Nothing in
            this preview is sent anywhere.
          </p>
        </div>
      </div>
    </section>
  );
}

function Inventory() {
  return (
    <section aria-label="Inventory">
      <PageHeader
        eyebrow="Stock"
        title="The stock ledger"
        subtitle="Products, what is on the shelf, and the value represented by it. A movement is added when stock is received, sold, returned or counted."
      />
      <div className="overflow-hidden rounded-2xl border border-border bg-card">
        <table className="w-full text-left text-sm">
          <thead className="bg-sunken text-xs uppercase tracking-wider text-muted-foreground">
            <tr>
              <th scope="col" className="px-3 py-2.5 font-semibold">
                Product
              </th>
              <th scope="col" className="px-3 py-2.5 font-semibold">
                Category
              </th>
              <th scope="col" className="px-3 py-2.5 text-right font-semibold">
                Price
              </th>
              <th scope="col" className="px-3 py-2.5 text-right font-semibold">
                On hand
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {GUEST_PRODUCTS.map((product) => (
              <tr key={product.id}>
                <td className="px-3 py-2.5">
                  <span className="block font-medium text-ink">{product.name}</span>
                  <span className="text-xs text-muted-foreground">{product.sku}</span>
                </td>
                <td className="px-3 py-2.5 text-muted-foreground">{product.category}</td>
                <td className="tnum px-3 py-2.5 text-right text-ink-soft">
                  {formatMoney(product.price)}
                </td>
                <td className="px-3 py-2.5 text-right">
                  <StockChip stock={product.stock} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function Sales() {
  return (
    <section aria-label="Sales">
      <PageHeader
        eyebrow="Money"
        title="Today's sales"
        subtitle="Every transaction keeps its own record: the items, the amount, the payment method and who took it."
      />
      <ul className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card">
        {GUEST_SALES.map((sale) => (
          <li key={sale.id} className="flex items-center gap-3 px-4 py-3">
            <span className="grid size-9 shrink-0 place-items-center rounded-full bg-sunken text-ink-soft">
              <ReceiptText className="size-4" aria-hidden />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium text-ink">
                {sale.items} {sale.items === 1 ? "item" : "items"}
                {sale.customer ? ` · ${sale.customer}` : ""}
              </p>
              <p className="text-xs text-muted-foreground">
                {sale.time} · {sale.method}
              </p>
            </div>
            <span className="tnum text-sm font-semibold text-ink">{formatMoney(sale.total)}</span>
          </li>
        ))}
      </ul>
      <p className="mt-3 flex items-center gap-2 text-xs text-muted-foreground">
        <Lock className="size-3.5" aria-hidden />
        Sales history for a real shop, with refunds and receipts, is available after signing in.
      </p>
    </section>
  );
}

function Debtors() {
  return (
    <section aria-label="Customer accounts">
      <PageHeader
        eyebrow="Money"
        title="Customer accounts"
        subtitle="Who owes what, when they last paid, and how long the oldest balance has been open."
      />
      <ul className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card">
        {GUEST_DEBTORS.map((debtor) => (
          <li key={debtor.id} className="flex items-center gap-3 px-4 py-3">
            <span className="grid size-9 shrink-0 place-items-center rounded-full bg-sunken text-ink-soft">
              <HandCoins className="size-4" aria-hidden />
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium text-ink">{debtor.name}</p>
              <p className="text-xs text-muted-foreground">
                Last payment {debtor.lastPayment} · oldest {debtor.oldestSale}
              </p>
            </div>
            <span className="tnum text-sm font-semibold text-ink">{formatMoney(debtor.owed)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Reports() {
  const max = Math.max(...GUEST_WEEK.map((day) => day.total));
  const weekTotal = GUEST_WEEK.reduce((sum, day) => sum + day.total, 0);

  return (
    <section aria-label="Reports">
      <PageHeader
        eyebrow="The business"
        title="This week"
        subtitle="Takings over seven days, beside the expenses recorded in the same period. An empty day is shown as empty."
      />

      <div className="rounded-2xl border border-border bg-card p-4">
        <div className="flex items-baseline justify-between">
          <p className="text-sm font-medium text-ink-soft">Takings</p>
          <p className="tnum text-lg font-semibold text-ink">{formatMoney(weekTotal)}</p>
        </div>
        <div
          className="mt-4 flex h-40 items-end gap-2"
          role="img"
          aria-label="Sample weekly takings"
        >
          {GUEST_WEEK.map((day) => (
            <div key={day.day} className="flex min-w-0 flex-1 flex-col items-center gap-1.5">
              <span className="tnum text-[10px] text-muted-foreground">
                {Math.round(day.total / 1000)}k
              </span>
              <div
                className="w-full rounded-t-md bg-positive/80"
                style={{ height: `${Math.max(6, (day.total / max) * 100)}%` }}
              />
              <span className="text-[11px] text-muted-foreground">{day.day}</span>
            </div>
          ))}
        </div>
      </div>

      <div className="mt-4 grid grid-cols-2 gap-3">
        <div className="rounded-2xl border border-border bg-card p-4">
          <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
            <Wallet className="size-3.5" aria-hidden /> Expenses
          </p>
          <ul className="mt-2 space-y-1.5 text-sm">
            {GUEST_EXPENSES.map((expense) => (
              <li key={expense.id} className="flex justify-between gap-2">
                <span className="truncate text-ink-soft">{expense.label}</span>
                <span className="tnum text-ink">{formatMoney(expense.amount)}</span>
              </li>
            ))}
          </ul>
        </div>
        <div className="rounded-2xl border border-border bg-card p-4">
          <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
            <Store className="size-3.5" aria-hidden /> This shop
          </p>
          <p className="mt-2 text-sm leading-relaxed text-ink-soft">
            {GUEST_SHOP.name}
            <br />
            <span className="text-xs text-muted-foreground">{GUEST_SHOP.location}</span>
          </p>
          <p className="mt-3 text-[11px] leading-relaxed text-muted-foreground">
            Reports over any period, with CSV export, are part of a real account.
          </p>
        </div>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------- pieces */

function StockChip({ stock }: { stock: number }) {
  const tone =
    stock === 0
      ? "border-negative/40 bg-negative-soft/60 text-negative"
      : stock <= 10
        ? "border-caution/40 bg-caution-soft/60 text-caution"
        : "border-border bg-sunken text-ink-soft";
  return (
    <span
      className={cn(
        "tnum inline-flex h-6 items-center rounded-full border px-2 text-[11px] font-medium",
        tone,
      )}
    >
      {stock === 0 ? "Out" : `${stock} left`}
    </span>
  );
}

/** Says, once, where the boundary is — and what signing in unlocks. */
function GuestBoundaryNote() {
  return (
    <div className="mt-8 rounded-2xl border border-border bg-card p-4">
      <p className="flex items-center gap-2 text-sm font-semibold text-ink">
        <ShieldCheck className="size-4 text-positive" aria-hidden />
        What a guest can and cannot do
      </p>
      <ul className="mt-2 space-y-1.5 text-[13px] leading-relaxed text-muted-foreground">
        <li>• Look through the workspace with this sample shop — no account needed.</li>
        <li>• Nothing is saved, and no shop&rsquo;s records are read or written by the preview.</li>
        <li>
          • Recording a sale, changing stock, opening a real shop or reading a business&rsquo;s
          records all require signing in.
        </li>
      </ul>
    </div>
  );
}
