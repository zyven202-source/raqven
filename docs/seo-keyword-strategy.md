# SAVO keyword strategy

## How this list is built

No keyword-volume tool is connected to this project, so nothing here claims a
monthly search number. The list is built from three things that can be checked:

1. **The product's real capabilities.** Every phrase maps to a screen that
   exists. A page is never written for a term SAVO cannot satisfy.
2. **The words shop owners actually use** — "duka", "till", "debtors book",
   "stock", "daily sales" — alongside the category language software buyers
   search with ("retail management software", "point of sale system").
3. **Search intent shape.** Brand, category, job-to-be-done, comparison and
   long-tail question queries are different pages, not one page stuffed with all
   of them.

## Clusters and the page that answers each

| Cluster | Example queries | Intent | Page |
| --- | --- | --- | --- |
| Brand | `SAVO`, `SAVO app`, `SAVO POS`, `savo.freebuff.page` | Navigational | `/` (title, `Organization` + `WebSite` JSON-LD, `alternateName: SAVO retail management software`) |
| Category | `retail management software`, `point of sale system`, `retail POS`, `small business POS` | Commercial | `/` (primary keyword), `/features`, `/solutions/point-of-sale` |
| Job — stock | `inventory management software`, `stock management for small shops`, `stock ledger`, `low stock alerts`, `receive stock by barcode` | Commercial / informational | `/solutions/inventory-management` |
| Job — till | `POS for small business`, `barcode scanning till`, `mobile money payment record`, `cash and card till` | Commercial | `/solutions/point-of-sale` |
| Job — sales | `sales tracking app`, `sales history for small business`, `daily takings record`, `refund tracking` | Commercial | `/solutions/sales-tracking` |
| Job — spending | `expense tracking for retail`, `shop spending log`, `profit and loss for a duka` | Commercial | `/solutions/expense-management` |
| Job — credit | `customer credit ledger`, `debtors book for small business`, `track customer debts`, `who owes me money app`, `part payment tracking` | Commercial / high intent | `/solutions/debtor-management` |
| Job — reporting | `retail reports`, `sales reports for small business`, `CSV export sales data`, `daily takings report` | Commercial | `/solutions/business-reports` |
| Trust | `is SAVO free`, `SAVO pricing`, `SAVO privacy policy` | Pre-purchase | `/pricing`, `/legal/privacy`, `/legal/terms` |
| Support | `SAVO login`, `reset SAVO password`, `SAVO help` | Navigational | `/auth/login`, `/auth/forgot-password`, `/support` |
| What's new | `SAVO release notes`, `SAVO update` | Navigational | `/release-notes` |
| Marketplace | `buy from Kenyan shops online`, `shop products online Kenya`, shop and product names | Transactional | `/market`, `/shop/<slug>`, `/shop/<slug>/p/<id>` |
| Long-tail questions | `how to keep a debtors book for a small shop`, `how to record mobile money payments in a shop`, `how to stop stock from running out` | Informational | Answered inside the relevant solution page's section headings and body copy |

## Rules the pages follow

- **One page, one job.** The six solution pages each argue a different case,
  with different examples and a different "what it does not do" paragraph. They
  are not the features page re-titled; near-duplicate pages are the doorway-page
  pattern Google penalises.
- **Keywords appear where they belong** — title, description, `<h1>`, the first
  paragraph, section headings. There is no keyword block, no hidden text, no
  repeated phrase list, and no page that exists only for a search engine.
- **The claim is bounded.** The pages say what SAVO does not do (no card
  processing, no forecasting, no automatic SMS chasing). That is both honest and
  better for bounce rate: a visitor whose need SAVO cannot meet leaves before
  signing up, rather than after.
- **International by default.** Copy uses "shop", "retail business" and generic
  payment language, not a single country's slang or currency, apart from the
  demo figures which are labelled as samples. `/market` is where geography
  legitimately appears, because those are real sellers.
- **No ranking promise.** Nothing in the copy or the metadata claims a position
  in Google. Rankings are decided by Google; what this repository controls is
  crawlability, honest content and internal links.

## Internal linking

`/features` links to all six solution pages; each solution page links to its two
related pages and back to `/solutions`; the footer links `/solutions`,
`/release-notes` and `/guest` on every public page; the sitemap lists every
public URL that is indexable. `/guest` is intentionally `noindex` and is not in
the sitemap — it is a tool, not a landing page.
