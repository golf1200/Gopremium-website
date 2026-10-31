# GO PREMIUM — Analytics Events (GA4)

All events fire through `track(event, params)` in `src/utils/analytics.js`,
which calls `window.gtag('event', …)` only when GA is loaded. GA loads only
when `gaId` is set in `src/config.js` (single source of truth) — while empty,
events safely no-op and the page never errors.

> **To activate:** paste your GA4 Measurement ID (`G-XXXXXXXXXX`) into
> `gaId` in `src/config.js`. No other change needed.

## Event catalogue

| Event | Fires when | Params | Source file |
|---|---|---|---|
| `generate_lead` | RFQ form submitted successfully (home) | `{ source: 'home_rfq', occasion, budget? }` | `src/components/RFQ.jsx` |
| `generate_lead` | Quote form submitted successfully | `{ source: 'quote_page', items }` | `src/pages/QuotePage.jsx` |
| `line_click_attempt` | Every outbound LINE CTA/QR click attempt | `{ source, placement, measurement_stage: 'outbound_click', event_id }` | `public/contact-line-tracking.js` (shared by SPA/static pages) |
| `contact_line` | First outbound LINE click in the browser-tab session (temporary compatibility event) | `{ source, measurement_stage: 'outbound_click', dedupe_scope: 'browser_tab_session', dedupe_version: 'contact-line-v1-transition', event_id }` | `public/contact-line-tracking.js` (shared by SPA/static pages) |
| `phone_click` | Every outbound telephone link click | `{ source, placement, measurement_stage: 'outbound_click', event_id }` | `public/contact-line-tracking.js` |
| `add_to_quote` | Product added to the quote cart | `{ sku }` | `src/hooks/useQuote.js` |
| `view_item` | Product detail page loaded / changed | `{ sku, category }` | `src/pages/ProductDetail.jsx` |
| `view_quote` | `/quote` opened with ≥1 item in the cart | `{ items }` | `src/pages/QuotePage.jsx` |
| `ai_concierge_run` | "ให้ AI ช่วยคิด" run (incl. example chips) | `{ brief }` | `src/components/AIConcierge.jsx` |
| `select_occasion` | `/occasion/:slug` landing viewed | `{ slug }` | `src/pages/OccasionPage.jsx` |
| `select_category` | `/category/:slug` landing viewed | `{ slug }` | `src/pages/CategoryPage.jsx` |
| `select_budget` | `/budget/:slug` landing viewed | `{ slug }` | `src/pages/BudgetPage.jsx` |

## Suggested funnel (for Looker Studio)

A reasonable lead funnel to chart once data accrues (~2–3 days):

1. **Discovery** — `select_occasion` / `select_category` / `select_budget` (which landing pages pull traffic)
2. **Interest** — `view_item` (product views), `ai_concierge_run` (AI engagement)
3. **Intent** — `add_to_quote`, `view_quote`
4. **Website lead** — `generate_lead` (split by `source`)
5. **Outbound contact attempt** — `line_click_attempt` / `phone_click` (diagnostic only)
6. **Verified LINE inbound** — first valid LINE webhook message reconciled by the Platform and Pipedrive (not a GA4 click event)

Key metrics to build cards for:
- Leads per day (`generate_lead` count), split by `source` (home_rfq vs quote_page)
- LINE CTA attempts per day (`line_click_attempt`), split by `source` and `placement`
- Top occasions/categories/budgets by landing views
- Add-to-quote → generate_lead conversion rate
- AI Concierge runs → lead correlation

> `generate_lead` maps naturally to a GA4 **Key Event**. Both `line_click_attempt`
> and the temporary `contact_line` event are outbound-click proxies, not verified
> LINE conversations or sales-qualified leads. Keep both diagnostic/secondary in
> Google Ads. Only the signed LINE webhook can establish a verified inbound message.

## LINE attribution deployment contract

The two Vercel functions require server-only environment variables. Never expose
these values to browser code or commit their values:

- Website: `LINE_ATTRIBUTION_SECRET`, `LINE_OA_CHANNEL_SECRET`
- Optional website upstream overrides: `LINE_ATTRIBUTION_START_URL`, `LINE_ATTRIBUTION_WEBHOOK_URL`
- Platform and website must share the same `LINE_ATTRIBUTION_SECRET`

The customer flow is: CTA click → first-party `/api/line-start` → service-only
attempt ledger → official LINE OA message deep link. The user must still press Send;
only a correctly signed webhook is treated as verified inbound contact.
