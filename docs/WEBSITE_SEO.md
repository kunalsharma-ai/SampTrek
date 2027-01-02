# Website SEO framework and report

Kunal's rule (2027-01-02): SEO is part of building the website, not an afterthought. Every new page, section, feature page or content change follows this framework automatically. No keyword stuffing, misleading metadata, fake reviews, invented claims, hidden text, spam or duplicate pages, no doorway pages per city, and no promise of rankings or traffic.

## How it works

- `lib/site-seo.ts` → `pageMetadata(key, defaults)` gives every page: unique title and description, keywords, canonical address, robots rules, Open Graph and X cards, Search Console and Bing verification. Add a page → call it from `generateMetadata` with its own defaults in `lib/site-pages.ts`.
- Structured data (JSON-LD `@graph`): Organization + ContactPoint, WebSite, WebPage/CollectionPage/AboutPage, SoftwareApplication (feature list, screenshots), Service (each feature page), BreadcrumbList, FAQPage (only where the page shows those questions), HowTo (`/how-it-works`). No Review or AggregateRating: there are no genuine public reviews to mark up.
- `app/sitemap.ts` → `/sitemap.xml` with image entries; feature pages are added automatically; noindex or excluded pages are left out.
- `app/robots.ts` → `/robots.txt`: website and sign-in pages allowed, the application, portals, survey and live links kept out.
- The application itself is `noindex` by default (root layout); `/forgot-password` and `/set-password` are `noindex`.
- `app/not-found.tsx`: a real 404 status, `noindex`, links back.
- `middleware.ts`: 301 redirects managed by the Super Admin.
- Pages are server-rendered HTML; search engines do not need JavaScript to read them.
- Headings: one H1 per page with the primary keyword, H2 per section, H3 inside; breadcrumbs on every inner page; every picture has alt text.
- hreflang: not added, because the website is in English only. Add `alternates.languages` in `pageMetadata` when translated pages exist.

## Super Admin → Website & SEO

Without code changes: website address, GA4 id, Tag Manager id, Google and Bing verification codes, company details for structured data, X account and default share picture, per page title / description / keywords / canonical / share picture / noindex (with a search result preview and character counts), structured data switches, screenshot alt text, sitemap exclusions, extra robots.txt exclusions and 301 redirects. Stored on the server-owner organisation (`platformSettings.website`, API `GET/PUT /super-admin/website`, public read `GET /public/website`). The website reads it every five minutes.

## Keyword clusters (one primary per page, no two pages targeting the same one)

| Page | Primary | Secondary / long-tail |
|---|---|---|
| /home | market research project management software | fieldwork management software, survey project management, research operations platform |
| /platform | project management platform for research | task management for research teams, kanban project board, project tracking software |
| /how-it-works | how to create a survey project | research project workflow, survey fieldwork process |
| /security | survey data security | respondent fraud prevention, role based access control, survey bot protection |
| /why-samptrek | why samptrek | alternative to spreadsheets for research projects |
| /pricing | samptrek pricing | market research software pricing |
| /about | about samptrek | market research software use cases, survey software for panel companies |
| /features/research-project-management | market research project management software (feature intent) | multi-country survey projects, project management for research agencies |
| /features/fieldwork-management | fieldwork management software | survey fieldwork monitoring, survey pace tracking |
| /features/survey-fraud-detection | survey fraud detection | respondent security, survey bot detection, duplicate respondent check |
| /features/survey-links-redirects | survey link management | unique survey links, survey redirect links, vendor redirects |
| /features/survey-quota-management | survey quota management | nested quotas, over quota redirect |
| /features/sample-vendor-management | sample vendor management | panel vendor management, vendor scoring |
| /features/survey-reconciliation-invoicing | survey reconciliation | market research invoicing, vendor payables |
| /features/client-vendor-portals | client portal market research | vendor portal, live client dashboard |
| /features/reports-analytics | market research reporting software | survey analytics dashboard, crosstab tool |
| /features/audience-marketplace | diy sample marketplace | audience builder, automatic cpi |
| /features/team-collaboration | research team collaboration | project chat, project handover |
| /features/ai-copilot | ai for market research operations | research ai assistant |

## Core Web Vitals

- LCP: hero screen is the only eager picture (`fetchpriority="high"`, WebP, width/height set); three fonts preloaded.
- CLS: every picture has width and height; fonts swap with close fallbacks; reveal motion uses transform only.
- INP: small client parts (header, tabs, steps); no animation library; home page 132 kB JS.
- Images: all WebP (~80–120 kB at 1920×1200), lazy below the fold.

## Launch checklist (Search Console, GA4, Bing)

1. Super Admin → Website & SEO: set the website address (https://samptrek.sampledge.com), company details and profiles.
2. Google Search Console → add the domain property, choose "HTML tag", paste only the content value in Google Search Console code, Save, then Verify. Submit `https://samptrek.sampledge.com/sitemap.xml`.
3. Bing Webmaster Tools → add the site (or import from Search Console), paste the msvalidate.01 value, submit the sitemap.
4. GA4 → create a web data stream for the website, paste the G- id (or a GTM- id if you use Tag Manager). Analytics load only on the public website, never in the application.
5. Check `/home` in the Rich Results Test and PageSpeed Insights (links on the Super Admin page).

## Audit (2027-01-02, production build, local)

- 23 pages × 1440 / 820 / 390 px: no sideways scrolling, no console errors, no broken pictures.
- Every indexable page: one H1, unique title (49–69 characters), unique description (≤ 158 characters), canonical, index/follow, Open Graph + X card, valid JSON-LD. No duplicate titles or descriptions.
- `/forgot-password`, `/set-password`, the application and unknown addresses: noindex; unknown addresses return 404.
- robots.txt and sitemap.xml (with images) served; a saved redirect answered 301.
- Not possible locally: real Search Console, PageSpeed field data and Rich Results Test need the live address.
