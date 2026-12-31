/**
 * Everything the public SampTrek website (/home) says, in one place (docs/WEBSITE.md).
 * Only features that are live in SampTrek are listed. The screens are real SampTrek pages filled with an
 * invented company; the small cards on the pictures are examples and say so to screen readers.
 * To change the website, change this file; the layout lives in components/site/.
 */
import type { ArtName } from '@/components/art';

export type IconName =
  | 'trophy' | 'globe' | 'link' | 'shield' | 'flask' | 'activity' | 'pie' | 'users' | 'chart' | 'receipt' | 'folder' | 'route'
  | 'bell' | 'lock' | 'sparkles' | 'messages' | 'bot' | 'store' | 'key' | 'palette' | 'database' | 'phone' | 'languages' | 'layers' | 'briefcase'
  | 'gauge' | 'wallet' | 'building' | 'truck' | 'library';

export const SITE_NAV = [
  { href: '#product', label: 'Product' },
  { href: '#dashboards', label: 'Dashboards' },
  { href: '#features', label: 'Features' },
  { href: '#security', label: 'Security' },
  { href: '#plans', label: 'Plans' },
  { href: '#faq', label: 'Questions' },
];

export const HERO = {
  eyebrow: 'Research project and fieldwork management',
  lines: ['Every Project.', 'Every Respondent.', 'One Workspace on Track.'],
  text: 'Run multi-country surveys from the won bid to the paid invoice. SampTrek sets up the project, checks every respondent at the gate, routes vendor traffic, fills the quotas and keeps the numbers ready for your client and your finance team.',
  facts: ['Web, Android and iOS', 'English, Hindi and Spanish', 'Client and vendor portals'],
};

/** The project's road, shown under the hero with a light that travels along it. */
export const ROAD = ['Won bid', 'Set up', 'Links', 'Gate', 'Field', 'Quotas', 'Report', 'Invoice'];
export const ROAD_FACTS = [
  { title: 'One record per project', text: 'from the won bid to the paid invoice' },
  { title: 'Every country', text: 'markets of country, language and target group' },
  { title: '8 respondent outcomes', text: 'each with its own redirect, per vendor' },
  { title: '15 themes', text: 'light, dark and multicolour, for every person' },
];

export interface Screen { key: string; tab: string; title: string; text: string; points: string[]; who: string; image: string }
/** Real SampTrek pages, captured from the application with an invented company. */
export const SCREENS: Screen[] = [
  { key: 'dashboard', tab: 'Dashboard', title: 'Dashboard', text: 'Projects by status, clients, vendors and today’s traffic in one picture, with quick ways into the daily work.', points: ['Live, test, on hold and closed at a glance', 'Completes per day and against the period before', 'Every number opens the list behind it'], who: 'Project managers and admins', image: '/site/screens/dashboard.webp' },
  { key: 'projects', tab: 'Projects', title: 'Projects', text: 'Every project with its status, client, markets, links and completes against target.', points: ['Filter by status, client, category or work order', 'Put many projects live or on hold at once', 'Clone a project with its vendors, links and quotas'], who: 'Project managers', image: '/site/screens/projects.webp' },
  { key: 'project', tab: 'One project', title: 'One project', text: 'Markets, vendors, links, quotas, security, team notes and money of one project on one page.', points: ['Markets as country, language and target group', 'Vendor links with a redirect for every outcome', 'Forecast of finish date, cost and margin'], who: 'Project managers', image: '/site/screens/project.webp' },
  { key: 'monitor', tab: 'Fieldwork monitor', title: 'Fieldwork monitor', text: 'Live clicks, completes, conversion and pace of every running project and vendor.', points: ['Alerts when pace or conversion falls', 'Autopilot can hold vendors that stop delivering', 'Test traffic is never counted'], who: 'Fieldwork and operations', image: '/site/screens/monitor.webp' },
  { key: 'vendors', tab: 'Vendors', title: 'Vendors', text: 'Your panel and sample partners with their links, redirects, security settings and payouts.', points: ['Bulk add from CSV or Excel', 'Per-vendor security and redirects', 'Vendor portal for their own links and payouts'], who: 'Fieldwork and operations', image: '/site/screens/vendors.webp' },
  { key: 'reports', tab: 'Reports', title: 'Reports', text: 'Overall, client, vendor and conversion reports with clicks, completes, revenue, cost and margin.', points: ['Any date range, in your reporting currency', 'Export to Excel or CSV', 'Live dashboards you can share with a client'], who: 'Managers and finance', image: '/site/screens/reports.webp' },
  { key: 'invoices', tab: 'Invoices', title: 'Invoices and payables', text: 'Reconcile completes, raise the client invoice and track what each vendor is owed.', points: ['Invoice from the approved completes', 'Vendor payables: unbilled, due and paid', 'Accounting exports'], who: 'Finance teams', image: '/site/screens/invoices.webp' },
  { key: 'appearance', tab: 'Appearance', title: 'Appearance & themes', text: 'Fifteen themes in five families, light and dark mode, backgrounds and motion, saved to each person.', points: ['Preview a theme across the app before applying it', 'Your own accent colours, checked for contrast', 'Animations follow the device’s reduced-motion choice'], who: 'Everybody', image: '/site/screens/appearance.webp' },
];

export interface Problem { title: string; was: string; now: string; art: ArtName }
export const PROBLEMS: Problem[] = [
  { title: 'The whole project in one place', was: 'The brief is in a mail, the links in a sheet and the quotas in somebody’s head.', now: 'One project record holds the markets, vendors, links, quotas, team notes and money.', art: 'projects' },
  { title: 'Bad respondents stopped at the door', was: 'Bots, duplicates and speeders reach the survey, and the client finds them later.', now: 'The gate checks every respondent first: captcha, fraud and proxy checks, duplicates, same-IP blocks and screeners.', art: 'gate' },
  { title: 'Quotas that close themselves', was: 'One market overfills while another one starves.', now: 'Quotas and nested quotas count live and close the moment they are full. Extra traffic goes to its redirect, not into the survey.', art: 'quota' },
  { title: 'Vendors sent where they convert', was: 'Traffic goes to whoever was set up first.', now: 'Unique links, a redirect for every outcome and vendor auto-routing send traffic to the partners that deliver.', art: 'vendors' },
  { title: 'Know before it goes wrong', was: 'Somebody notices the margin dropped after the field closed.', now: 'Profit forecast and margin alerts for every live project, and alerts when pace or conversion falls.', art: 'bell' },
  { title: 'Everyone sees only their part', was: 'Reports go out by mail, and the wrong file reaches the wrong person.', now: 'Client and vendor portals and live client dashboards. Clients never see vendor costs; vendors never see client prices.', art: 'account' },
  { title: 'Money closed with the field', was: 'Reconciliation, invoices and vendor payouts become a month-end scramble.', now: 'Approve completes, raise the invoice and track vendor payables from the same record.', art: 'finance' },
  { title: 'Ready for every country', was: 'Each market needs its own sheet, currency and language.', now: 'Every country with its language and target group, one CPI currency per project, screens in English, Hindi and Spanish.', art: 'fieldwork' },
];

export interface Step { key: string; title: string; text: string; points: string[]; who: string; icon: IconName; image: string }
export const STEPS: Step[] = [
  { key: 'won', title: 'Receive the won bid', icon: 'trophy', text: 'A bid won in SampBidx arrives as a draft project with the client, markets, CPI and quotas filled in.', points: ['Or create a project yourself in a few steps', 'Clone an earlier project with its vendors and quotas'], who: 'Project manager', image: '/site/screens/projects.webp' },
  { key: 'markets', title: 'Set up the markets', icon: 'globe', text: 'Each market is a country, a language and a target group, with its own target, CPI and dates.', points: ['Searchable country picker with flags', 'Apply one setting to every market at once'], who: 'Project manager', image: '/site/screens/project.webp' },
  { key: 'links', title: 'Add vendors and links', icon: 'link', text: 'Every vendor gets its own entry link, optional single-use unique links and a redirect for every outcome.', points: ['Complete, terminate, quota full, security and more', 'Vendor redirects copied to every market'], who: 'Project manager', image: '/site/screens/vendors.webp' },
  { key: 'gate', title: 'Protect the gate', icon: 'shield', text: 'Before the survey opens, each respondent passes the checks you switch on for the project.', points: ['Free captcha: built-in, Turnstile or hCaptcha', 'Fraud, proxy, duplicate and same-IP checks, screeners'], who: 'Project manager', image: '/site/screens/project.webp' },
  { key: 'live', title: 'Test, then go live', icon: 'flask', text: 'Test links never count. Going live opens only the markets that are ready.', points: ['Live and Hold for many projects at once', 'Paused links never use up a unique link'], who: 'Project manager', image: '/site/screens/projects.webp' },
  { key: 'field', title: 'Watch the field', icon: 'activity', text: 'Clicks, completes, conversion and pace by project, market and vendor, live.', points: ['Alerts before things go wrong', 'Autopilot and vendor auto-routing'], who: 'Fieldwork team', image: '/site/screens/monitor.webp' },
  { key: 'quotas', title: 'Fill the quotas', icon: 'pie', text: 'Quotas and nested quotas close by themselves when they are full.', points: ['Over-quota traffic is redirected', 'Counts visible to the team and the client'], who: 'Fieldwork team', image: '/site/screens/project.webp' },
  { key: 'client', title: 'Keep the client informed', icon: 'users', text: 'The client follows the project in the client portal or on a live dashboard link.', points: ['Approve or reject completes in the portal', 'Never any vendor data'], who: 'Client', image: '/site/screens/dashboard.webp' },
  { key: 'report', title: 'Report', icon: 'chart', text: 'Overall, client, vendor and conversion reports for any period, in your reporting currency.', points: ['Excel and CSV exports', 'Margins next to every number'], who: 'Manager', image: '/site/screens/reports.webp' },
  { key: 'invoice', title: 'Invoice and pay', icon: 'receipt', text: 'Reconcile, invoice the client and pay vendors from the same record.', points: ['Vendor payables: unbilled, due and paid', 'Accounting exports'], who: 'Finance', image: '/site/screens/invoices.webp' },
];

export interface Feature { title: string; text: string; icon: IconName }
export const FEATURES: Feature[] = [
  { title: 'One record per project', text: 'Client, markets, vendors, links, quotas, team notes and money stay together under one project ID.', icon: 'folder' },
  { title: 'Multi-country markets', text: 'Country, language and target group per market, one CPI currency, Apply to all.', icon: 'globe' },
  { title: 'Entry and unique links', text: 'An entry link per vendor and market, or up to 50,000 single-use links in one batch.', icon: 'link' },
  { title: 'Redirects for every outcome', text: 'Complete, terminate, quota full, security and more, per vendor, with versions and rollback.', icon: 'route' },
  { title: 'Respondent gate', text: 'Free captcha, fraud and proxy checks, duplicates, same-IP blocks and screener questions.', icon: 'shield' },
  { title: 'Quotas and nested quotas', text: 'Counted live and closed the moment they are full.', icon: 'pie' },
  { title: 'Fieldwork monitor and autopilot', text: 'Live pace and conversion with alerts, and rules that act for you.', icon: 'activity' },
  { title: 'Profit forecast', text: 'Finish date, cost and margin for every live project, with margin alerts.', icon: 'gauge' },
  { title: 'Client and vendor portals', text: 'Each sees only their own projects, links, completes and money.', icon: 'users' },
  { title: 'Reports and exports', text: 'Overall, client, vendor and conversion reports, Excel and CSV.', icon: 'chart' },
  { title: 'Invoices and payables', text: 'Reconcile, invoice and track vendor payouts in the same place.', icon: 'wallet' },
  { title: 'Marketplace audiences', text: 'Build a ready-made audience, get an automatic CPI, and launch it to Supply360.', icon: 'store' },
  { title: 'Team chat and SampConnect', text: 'Announcements, project rooms and direct messages next to the work.', icon: 'messages' },
  { title: 'AI copilot', text: 'Ask about your projects in plain words, with the AI provider your company chooses.', icon: 'bot' },
  { title: 'Single sign-on and two-step sign-in', text: 'Google, Microsoft and Zoho sign-in, authenticator codes and recovery codes.', icon: 'key' },
  { title: 'Roles, plans and permissions', text: 'What each person can see and change is checked on the server, every time.', icon: 'lock' },
  { title: 'Your brand', text: 'Your own logo, colours and address for SampTrek and the respondent pages.', icon: 'palette' },
  { title: 'Phone apps', text: 'SampTrek for Android and iOS, with push notifications and voice for the copilot.', icon: 'phone' },
];

export const COMPARE = [
  { title: 'New project', before: 'Copied from an old sheet', after: 'From the won bid, or cloned in one click' },
  { title: 'Survey links', before: 'One link sent to every vendor', after: 'Own links and redirects per vendor and market' },
  { title: 'Respondent quality', before: 'Checked after the field closes', after: 'Checked at the gate, before the survey opens' },
  { title: 'Quotas', before: 'Counted by hand, closed too late', after: 'Counted live and closed by themselves' },
  { title: 'Client updates', before: 'A report mailed every morning', after: 'A live portal or dashboard link' },
  { title: 'Margins', before: 'Known at month end', after: 'Forecast while the field runs' },
  { title: 'Invoices and payouts', before: 'Rebuilt from exports', after: 'Made from the approved completes' },
];

export const FAMILY = [
  { key: 'sampbidx', name: 'SampBidx', text: 'Bids you win arrive in SampTrek as draft projects, without typing them again.', mark: '/site/apps/sampbidx.svg' },
  { key: 'sampconnect', name: 'SampConnect', text: 'The chat of your team, opened inside SampTrek next to the project you are working on.', mark: '/site/apps/sampconnect.svg' },
  { key: 'sampaudience', name: 'SampAudience', text: 'Audiences and panel members for the projects that need them.', mark: '/brand/sampaudience/sampaudience-icon.svg' },
  { key: 'supply360', name: 'Supply360', text: 'Marketplace launches show up in Supply360, which picks the audience and sends the survey.', mark: '' },
];

export const TEAMS: { title: string; text: string; icon: IconName }[] = [
  { title: 'Market research and sample companies', text: 'Run many multi-country projects at once, with the margins in view.', icon: 'building' },
  { title: 'Project managers', text: 'Know every morning which projects need you, and why.', icon: 'briefcase' },
  { title: 'Fieldwork and operations', text: 'Vendors, links, quotas and quality, live, in one place.', icon: 'truck' },
  { title: 'Finance teams', text: 'Reconciled completes, invoices and vendor payables without exports.', icon: 'wallet' },
  { title: 'Your clients', text: 'Their own portal and live dashboards, never your vendor costs.', icon: 'users' },
  { title: 'Your vendors', text: 'Their own links, redirects, completes and payouts, never your client prices.', icon: 'link' },
];

/** Questions on the website; the full library is on /support. */
export const SITE_FAQ = [
  { q: 'What is SampTrek?', a: 'SampTrek ("Projects on track", by Sampledge) is a research project management and fieldwork platform. It takes a project from the won bid to closed and invoiced: clients, vendors, survey links, respondent security, live fieldwork, quotas, reports, reconciliation, invoices and vendor payables.' },
  { q: 'Who uses SampTrek?', a: 'Project managers, fieldwork and operations teams, finance and admins of research and sample companies. Clients and vendors get their own portals with only their part of the work.' },
  { q: 'How does my company get an account?', a: 'Choose Create account. Fill in three short steps about your company and yourself. When the workspace is approved, you get an email to choose your password. If registration is closed, ask us through Help & Support.' },
  { q: 'How are respondents checked?', a: 'At the gate, before the survey opens: captcha (built-in, Turnstile or hCaptcha), fraud and proxy checks, duplicate and same-IP blocks and your own screener questions. Each project chooses what to switch on.' },
  { q: 'Can my clients and vendors use it?', a: 'Yes. Clients see their projects, completes and reports and can approve completes; vendors see their links, redirects, completes and payouts. Neither sees the other’s money.' },
  { q: 'Which languages and devices are supported?', a: 'The screens are in English, Hindi and Spanish. SampTrek runs in any modern browser and has apps for Android and iOS.' },
  { q: 'Does it work with SampBidx?', a: 'Yes. A bid won in SampBidx arrives in SampTrek as a draft project with the client, markets, CPI and quotas, and SampTrek reports progress back.' },
  { q: 'How do plans work?', a: 'Plans are set by Sampledge and decide which features, users and limits your workspace has. Your admin sees the plan under Settings → Subscription.' },
];

/** The three story dashboards, captured from SampTrek with an invented company (Acme Insights, Panel Alpha). */
export interface StoryScreen { key: string; tab: string; title: string; text: string; points: string[]; image: string }
export const STORY_SCREENS: StoryScreen[] = [
  { key: 'client', tab: 'Client dashboard', title: 'Every client has its own dashboard', text: 'Who the client is, every project you run for them, the vendors that worked on them, and how clean and well protected their traffic is.', points: ['Projects with progress against target and overdue flags', 'Quality and security scores from the client’s own records', 'People, milestones, open requests, invoices and documents'], image: '/site/screens/client-dashboard.webp' },
  { key: 'vendor', tab: 'Vendor dashboard', title: 'Every vendor has its own dashboard', text: 'The clients a vendor served, the projects and links they carry, what they delivered and how clean their respondents were.', points: ['Active, paused and closed links at a glance', 'Delivery against each project’s target', 'Clients served, milestones and payables'], image: '/site/screens/vendor-dashboard.webp' },
  { key: 'project', tab: 'Project dashboard', title: 'Every project tells its story', text: 'From set-up to invoice: the stage it is in, completion, days left in field, markets, vendors, team, tasks and every milestone.', points: ['A warning when time runs ahead of completes', 'Vendor responsibilities with quality per vendor', 'Each card opens the tab where you change it'], image: '/site/screens/project-dashboard.webp' },
];

/**
 * Quality and security: only what SampTrek does today. No certifications or audits are claimed; none have been done.
 * Respondent checks = the 13 protections a project can switch on (apps/api/src/projects/projects.schemas.ts).
 */
export const RESPONDENT_CHECKS = ['Captcha', 'Geolocation', 'Browser fingerprint', 'Duplicate detection', 'Cross-project duplicates', 'One entry per device', 'One open session per IP', 'Proxy and VPN', 'TOR detection', 'Bot detection', 'Time zone', 'Browser language', 'Cookie check'];
export const QUALITY_SCORE = {
  title: 'A quality score you can check',
  text: 'Every client, vendor and project gets a score from 0 to 100, worked out from its own respondents. Nothing is typed in by hand.',
  parts: [
    { label: 'Clean traffic', weight: '60%', text: 'Share of clicks not stopped for quality, as duplicates or by a security check.' },
    { label: 'Client acceptance', weight: '40%', text: 'Share of reconciled completes the client approved, once 10 are decided.' },
  ],
  note: 'No score is shown under 30 clicks, so a handful of respondents never makes a partner look good or bad.',
};
export const ACCOUNT_SECURITY: { title: string; text: string; icon: IconName }[] = [
  { title: 'Two-step sign-in', text: 'Codes from any free authenticator app, with one-time recovery codes. An organization can make it required.', icon: 'key' },
  { title: 'Single sign-on', text: 'Sign in with company Google, Microsoft or Zoho accounts (OpenID Connect with PKCE).', icon: 'lock' },
  { title: 'Roles and portals', text: 'Each person sees only what their role allows. Clients never see vendor costs; vendors never see client prices.', icon: 'users' },
  { title: 'Activity history', text: 'Status changes, settings and sign-ins are written to an audit log admins can read.', icon: 'activity' },
  { title: 'Privacy controls', text: 'Anonymise respondents and clear event logs after the number of days you set, and erase a person on request.', icon: 'shield' },
  { title: 'Backups you can restore', text: 'Whole-database copies on your server or your own storage, put back from the Super Admin screen.', icon: 'database' },
];
