import { Link, createFileRoute, useNavigate } from "@tanstack/react-router";
import { ArrowRight, Plus, ShoppingBag, Store } from "lucide-react";
import { toast } from "sonner";

import { CreateShopDialog } from "@/components/app/CreateShopDialog";
import { NotificationBell } from "@/components/app/NotificationBell";
import { JoinShopSheet } from "@/components/app/JoinShopSheet";
import { BecomeSellerDialog } from "@/components/marketlink/BecomeSellerDialog";
import { ErrorState, LoadingState, PageContainer } from "@/components/app/AppChrome";
import { StorageImage } from "@/components/app/StorageImage";
import { StatusBadge } from "@/components/app/primitives";
import { Logo } from "@/components/brand/Logo";
import { Button } from "@/components/ui/button";
import { useSession } from "@/hooks/useSession";
import { useMyShops } from "@/hooks/useShops";
import { PHOTOGRAPHY, creditLine } from "@/lib/photography";
import { signOut } from "@/services/auth.service";
import { businessTypeLabel } from "@/services/shops.service";
import { STORAGE_BUCKETS } from "@/types/savo";

export const Route = createFileRoute("/_authenticated/dashboard")({
  head: () => ({
    meta: [
      { title: "SAVO — Your workspace" },
      { name: "description", content: "Choose where you want to work." },
    ],
  }),
  component: DashboardPage,
});

/**
 * The hub between accounts and shops.
 *
 * It lists only shops the signed-in user genuinely belongs to — whatever is in
 * their database, nothing else — and offers the real ways forward: run a shop,
 * join one with a code, or sell on SAVO Market without a shop.
 *
 * The design is deliberately quiet: a working account is not a marketing page.
 * The greeting is the only large type, the shops are rows divided by hairlines,
 * and the ways to add one are one line of secondary actions.
 */
function DashboardPage() {
  const shopsQuery = useMyShops();
  const { user } = useSession();
  const navigate = useNavigate();

  const shops = shopsQuery.data ?? [];
  const firstName = user?.user_metadata?.["full_name"]?.toString().split(" ")[0];

  async function handleSignOut() {
    try {
      await signOut();
      await navigate({ to: "/auth/login", replace: true });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not sign out.");
    }
  }

  return (
    <div className="min-h-screen bg-background">
      <header className="sticky top-0 z-30 border-b border-border bg-background pt-[env(safe-area-inset-top)]">
        <div className="mx-auto flex h-14 w-full max-w-2xl items-center justify-between px-4">
          <Link to="/dashboard" aria-label="SAVO home">
            <Logo />
          </Link>
          <div className="flex items-center gap-1">
            <NotificationBell enabled={Boolean(user)} />
            <Button variant="ghost" size="sm" onClick={() => void handleSignOut()}>
              Sign out
            </Button>
          </div>
        </div>
      </header>

      <PageContainer className="pb-16 pt-8">
        <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-[var(--brand-accent)]">
          Your workspace
        </p>
        <h1 className="mt-3 font-display text-[2rem] leading-[1.05] tracking-[-0.025em] text-foreground sm:text-[2.5rem]">
          {firstName ? `Hello, ${firstName}.` : "Choose where you want to work."}
        </h1>
        <p className="mt-3 max-w-md text-sm leading-relaxed text-muted-foreground">
          {shops.length === 0
            ? "Set up a shop to start recording sales and stock."
            : "Your data stays with the shop you open. Pick one to continue where you left off."}
        </p>

        {shopsQuery.isLoading ? (
          <LoadingState label="Loading your shops…" />
        ) : shopsQuery.isError ? (
          <div className="mt-8">
            <ErrorState
              message={shopsQuery.error.message}
              onRetry={() => void shopsQuery.refetch()}
            />
          </div>
        ) : shops.length === 0 ? (
          <div className="mt-8 overflow-hidden rounded-xl border border-border bg-card">
            <div className="relative">
              <img
                src={PHOTOGRAPHY.empty.src}
                alt={PHOTOGRAPHY.empty.alt}
                aria-hidden
                width={PHOTOGRAPHY.empty.width}
                height={PHOTOGRAPHY.empty.height}
                loading="lazy"
                decoding="async"
                className="h-36 w-full object-cover sm:h-44"
              />
            </div>
            <div className="p-6">
              <h2 className="font-display text-xl text-foreground">No shop yet</h2>
              <p className="mt-2 max-w-sm text-sm leading-relaxed text-muted-foreground">
                Create a shop, join one with an access code, or open a stall on SAVO Market and
                start selling today.
              </p>
              <div className="mt-6 flex flex-col gap-2 sm:flex-row">
                <CreateShopDialog>
                  <Button className="h-12 w-full sm:w-auto sm:px-6">
                    <Plus className="size-4" /> Create shop
                  </Button>
                </CreateShopDialog>
                <JoinShopSheet>
                  <Button variant="outline" className="h-12 w-full sm:w-auto">
                    <Store className="size-4" /> I have an access code
                  </Button>
                </JoinShopSheet>
                <BecomeSellerDialog>
                  <Button variant="outline" className="h-12 w-full sm:w-auto">
                    <ShoppingBag className="size-4" /> Sell without a shop
                  </Button>
                </BecomeSellerDialog>
              </div>
              <p className="mt-4 text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
                {creditLine(PHOTOGRAPHY.empty)}
              </p>
            </div>
          </div>
        ) : (
          <>
            <section className="mt-8">
              <h2 className="eyebrow">Your shops</h2>
              <ul className="mt-3 overflow-hidden rounded-xl border border-border bg-card">
                {shops.map((shop) => (
                  <li key={shop.id} className="border-t border-border first:border-t-0">
                    <Link
                      to="/app"
                      search={{ shop: shop.id }}
                      className="press group flex min-h-16 items-center gap-3 px-4 py-3 transition-colors hover:bg-secondary/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
                    >
                      <StorageImage
                        bucket={STORAGE_BUCKETS.shopLogos}
                        path={shop.logo_url}
                        alt={`${shop.name} logo`}
                        className="size-11 shrink-0 rounded-lg"
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[0.95rem] font-semibold text-foreground">
                          {shop.name}
                        </span>
                        <span className="mt-0.5 block truncate text-xs text-muted-foreground">
                          {[businessTypeLabel(shop.business_type), shop.location]
                            .filter((part) => part && part !== "—")
                            .join(" · ") || "No details yet"}
                        </span>
                      </span>
                      <StatusBadge tone={shop.role === "owner" ? "info" : "neutral"}>
                        {shop.role === "owner" ? "Owner" : "Staff"}
                      </StatusBadge>
                      <ArrowRight
                        className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5"
                        aria-hidden
                      />
                    </Link>
                  </li>
                ))}
              </ul>

              <div className="mt-4 flex flex-wrap gap-2">
                <CreateShopDialog>
                  <Button variant="outline" className="h-11">
                    <Plus className="size-4" /> Add another shop
                  </Button>
                </CreateShopDialog>
                <JoinShopSheet>
                  <Button variant="ghost" className="h-11">
                    <Store className="size-4" /> Join with a code
                  </Button>
                </JoinShopSheet>
              </div>
            </section>
          </>
        )}

        {/* Marketlink sits outside the shop list on purpose: it is public, it
            needs no shop membership, and a customer who came to browse should
            not have to open somebody's till first. */}
        <Link
          to="/market"
          className="press mt-6 flex items-center gap-3 rounded-xl border border-border bg-[var(--surface-warm)] px-4 py-4 transition-colors hover:border-[var(--brand-accent)]/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
        >
          <span className="grid size-11 shrink-0 place-items-center rounded-lg bg-primary text-primary-foreground">
            <ShoppingBag className="size-5" aria-hidden />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold text-foreground">SAVO Market</span>
            <span className="mt-0.5 block text-xs leading-relaxed text-muted-foreground">
              Browse real products from every shop — no shop of your own needed.
            </span>
          </span>
          <ArrowRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
        </Link>
      </PageContainer>
    </div>
  );
}
