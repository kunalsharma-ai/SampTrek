/**
 * Everything the public SampTrek website says (docs/WEBSITE.md), in one place: the home page (/home),
 * the feature pages (/features/<slug>) and the security page (/security).
 *
 * Rules (Kunal, 2027-01-02, docs/WEBSITE_SEO.md):
 * - Only features that are live in SampTrek. No customer names, no invented numbers, no reviews or ratings,
 *   no certifications (none have been done).
 * - Every page has one primary keyword and a few supporting ones (lib/site-seo.ts), used in the title,
 *   the H1, the first paragraph and the headings, in normal sentences, never stuffed.
 * - The screens are real SampTrek pages from a local copy filled with an invented company.
 */

export type IconName =
  | 'trophy' | 'globe' | 'link' | 'shield' | 'flask' | 'activity' | 'pie' | 'users' | 'chart' | 'receipt' | 'folder' | 'route'
  | 'bell' | 'lock' | 'sparkles' | 'messages' | 'bot' | 'store' | 'key' | 'palette' | 'database' | 'phone' | 'languages' | 'layers'
  | 'briefcase' | 'gauge' | 'wallet' | 'building' | 'truck' | 'fingerprint' | 'eye' | 'scroll' | 'server' | 'plus' | 'check' | 'zap' | 'map' | 'calendar';

/** Real SampTrek screens in public/site/screens (1920×1200 WebP). */
export const SHOT = {
  dashboard: { src: '/site/screens/dashboard.webp', light: '/site/screens/dashboard-light.webp', alt: 'SampTrek research operations dashboard with live, test, on hold and closed projects, clicks, completes and revenue' },
  projects: { src: '/site/screens/projects.webp', light: '/site/screens/projects-light.webp', alt: 'SampTrek project list showing multi-country market research projects with status, markets and completes' },
  project: { src: '/site/screens/project-dashboard.webp', light: '/site/screens/project-dashboard-light.webp', alt: 'One SampTrek project: completes against target, terminates, over-quota, length of interview, incidence and margin per market' },
  register: { src: '/site/screens/register.webp', alt: 'SampTrek create account page: company, contact person and plan in three steps' },
  tasks: { src: '/site/screens/tasks.webp', alt: 'Tasks in SampTrek with assignee, priority, due date and reminders, linked to projects' },
  board: { src: '/site/screens/board.webp', alt: 'SampTrek Kanban project board with columns for draft, test, live, on hold and closed projects' },
  gantt: { src: '/site/screens/gantt.webp', alt: 'Gantt timeline of all SampTrek projects on the project board, with planned field dates and today line' },
  team: { src: '/site/screens/project-team.webp', alt: 'Team tab of a SampTrek project with comments, @mentions, handovers and activity' },
  create: { src: '/site/screens/create-project.webp', alt: 'Create project form in SampTrek with project information, survey redirects and allowed devices' },
  wonBids: { src: '/site/screens/won-bids.webp', alt: 'Won bids from SampBidx waiting to be set up as projects in SampTrek' },
  monitor: { src: '/site/screens/fieldwork-monitor.webp', light: '/site/screens/fieldwork-monitor-light.webp', alt: 'SampTrek fieldwork monitor with live markets, pace alerts and quota reallocation suggestions' },
  security: { src: '/site/screens/respondent-security.webp', alt: 'Respondent security settings of a survey project: gate survey, prescreener, captcha, bot and duplicate checks, and what the checks caught' },
  privacy: { src: '/site/screens/privacy.webp', alt: 'Privacy settings in SampTrek: data retention, consent notices and erasure requests' },
  marketplace: { src: '/site/screens/marketplace.webp', light: '/site/screens/marketplace-light.webp', alt: 'SampTrek audience marketplace: prices, target attributes, reach and price check' },
  client: { src: '/site/screens/client-dashboard.webp', light: '/site/screens/client-dashboard-light.webp', alt: 'Client dashboard in SampTrek with relationship health, quality score, projects and money' },
  vendor: { src: '/site/screens/vendor-scorecard.webp', alt: 'Vendor scorecard in SampTrek with a 0 to 100 performance dial, clean traffic, client acceptance and delivery against target' },
  reports: { src: '/site/screens/reports.webp', alt: 'Overall report in SampTrek with filters for clients, vendors, projects and countries' },
  invoices: { src: '/site/screens/invoices.webp', alt: 'Client invoices in SampTrek made from approved completes, with status and due dates' },
  analytics: { src: '/site/screens/analytics.webp', alt: 'Reporting and analytics in SampTrek: completes by age group, crosstabs and key insights' },
  themes: { src: '/site/screens/themes.webp', alt: 'Appearance and themes page in SampTrek with light, dark and multicolour themes and a live preview' },
  greeting: { src: '/site/screens/greeting.webp', alt: 'SampTrek cinematic morning greeting with live projects, completes today and revenue this month' },
  milestone: { src: '/site/screens/greeting-milestone.webp', alt: 'SampTrek celebrating a project that reached its target' },
} as const;
export type ShotKey = keyof typeof SHOT;

export const SITE_NAV = [
  { href: '/platform', label: 'Platform' },
  { href: '/features', label: 'Features' },
  { href: '/how-it-works', label: 'How it works' },
  { href: '/security', label: 'Security' },
  { href: '/pricing', label: 'Pricing' },
  { href: '/why-samptrek', label: 'Why SampTrek' },
  { href: '/about', label: 'About' },
];

export const HERO = {
  eyebrow: 'Project management for market research & survey fieldwork',
  title: 'Turn every project into progress.',
  words: ['project', 'survey', 'market', 'vendor', 'invoice'],
  text: 'Plan smarter, collaborate seamlessly, track every milestone, and manage your entire project lifecycle through one intelligent workspace. SampTrek takes a survey project from the bid you won, through respondent security, links, quotas and live fieldwork, to reconciliation and the paid invoice.',
  facts: [
    { n: '15', label: 'respondent checks at the gate' },
    { n: '8', label: 'survey outcomes, each with its own redirect' },
    { n: '50k', label: 'single-use links in one batch' },
    { n: '3', label: 'apps: web, Android and iOS' },
  ],
};

/** The ribbon under the hero. */
export const RIBBON = [
  'Multi-country projects', 'Respondent fraud checks', 'Free captcha', 'Unique survey links', 'Hybrid redirects', 'Nested quotas',
  'Fieldwork autopilot', 'Vendor auto-routing', 'Profit forecast', 'Client & vendor portals', 'Live client dashboards', 'Reconciliation',
  'Invoices & payables', 'Audience marketplace', 'SampConnect chat', 'AI copilot', 'SSO & two-step sign-in', 'Android & iOS',
];

/** USPs: what makes SampTrek different. Each opens its feature page. */
export interface Usp { n: string; title: string; text: string; proof: string; icon: IconName; href: string; tone: 'sun' | 'candy' | 'grape' | 'sky' | 'mint' | 'coral' }
export const USPS: Usp[] = [
  { n: '01', title: 'One record from won bid to paid invoice', text: 'The client, markets, vendors, links, quotas, team notes and money of a project live under one project ID. Nothing is copied between sheets.', proof: 'Won bids from SampBidx arrive as draft projects.', icon: 'folder', href: '/features/research-project-management', tone: 'sun' },
  { n: '02', title: 'Bad respondents stopped before the survey', text: 'Every respondent passes the checks you switch on, at the gate, before the client’s survey opens: bots, proxies, duplicates, speeders and screen-outs.', proof: '15 checks per project, free captcha only.', icon: 'shield', href: '/features/survey-fraud-detection', tone: 'candy' },
  { n: '03', title: 'Quotas that close themselves', text: 'Quota and nested quota cells count live and close the second they are full. Extra traffic goes to its quota-full redirect instead of into your survey.', proof: 'No paying for over-quota completes.', icon: 'pie', href: '/features/survey-quota-management', tone: 'grape' },
  { n: '04', title: 'Fieldwork that watches itself', text: 'Pace, conversion and incidence per market and vendor, with alerts before the deadline slips and autopilot rules that hold vendors who stop delivering.', proof: 'Reallocation suggestions in one click.', icon: 'activity', href: '/features/fieldwork-management', tone: 'sky' },
  { n: '05', title: 'Margins known while you are still in field', text: 'A profit forecast for every live project: finish date, cost and margin per currency, with a warning when the margin falls under your floor.', proof: 'Invoices made from approved completes.', icon: 'gauge', href: '/features/survey-reconciliation-invoicing', tone: 'mint' },
  { n: '06', title: 'Everyone sees only their part', text: 'Clients get their own portal and live dashboards, vendors get theirs. Clients never see vendor costs and vendors never see client prices, checked on the server.', proof: 'Roles and plans checked on every request.', icon: 'users', href: '/features/client-vendor-portals', tone: 'coral' },
];

/** Before and after, the switch on the home page. */
export const COMPARE = [
  { topic: 'New project', before: 'Copied from last month’s sheet', after: 'From the won bid, a template or a clone' },
  { topic: 'Survey links', before: 'One link mailed to every vendor', after: 'Own links and redirects per vendor and market' },
  { topic: 'Respondent quality', before: 'Cleaned after the field closes', after: 'Checked at the gate, before the survey' },
  { topic: 'Quotas', before: 'Counted by hand, closed too late', after: 'Counted live, closed by themselves' },
  { topic: 'Client updates', before: 'A report mailed every morning', after: 'A live portal or dashboard link' },
  { topic: 'Margins', before: 'Known at month end', after: 'Forecast while the field runs' },
  { topic: 'Invoices & payouts', before: 'Rebuilt from exports', after: 'Made from approved completes' },
];

/** How anybody creates and runs a project: the nine steps on the home page and /how-it-works, each with a real screen. */
export interface Step { n: string; title: string; text: string; points: string[]; shot: ShotKey; icon: IconName; path: string }
export const ADD_PROJECT: Step[] = [
  { n: '1', title: 'Create your account and open the workspace', icon: 'key', shot: 'register', path: '/register', text: 'Register your company in three short steps. Once the workspace is approved you choose your password from the email, sign in, and invite your team from Settings → Team.', points: ['Single sign-on with Google, Microsoft or Zoho', 'Two-step sign-in with any authenticator app', 'Each person gets only the role they need'] },
  { n: '2', title: 'Open your project dashboard', icon: 'gauge', shot: 'dashboard', path: '/', text: 'The home Command deck shows live, test, on-hold and closed projects, today’s clicks, completes and revenue, and what needs you first.', points: ['Alerts and tasks due today', 'Search and recent pages in the menu', 'A different look for every role'] },
  { n: '3', title: 'Select + Create → New project', icon: 'plus', shot: 'create', path: '/projects/new', text: 'Start from a blank form, a saved template, an earlier project, or a bid won in SampBidx that arrives already filled in. Project numbers and work orders are given automatically.', points: ['Drafts save while you type', 'Clone with vendors, links and quotas', 'Templates for repeat studies'] },
  { n: '4', title: 'Enter the details, objectives and timeline', icon: 'calendar', shot: 'create', path: '/projects/new', text: 'Name, client, project type and category, description, field dates, and each market’s country, language, target group, completes, CPI, length of interview and incidence.', points: ['Searchable country picker with flags', 'Apply one setting to every market', 'Allowed devices per project'] },
  { n: '5', title: 'Assign the project manager and the team', icon: 'users', shot: 'team', path: '/projects', text: 'Every project has a project manager. Colleagues follow it through comments and @mentions, and a handover checklist moves it to someone else without losing anything.', points: ['Project manager on every project', 'Handover with notes and checklist', 'Client and vendor users see only their part'] },
  { n: '6', title: 'Create tasks with owners, due dates and reminders', icon: 'check', shot: 'tasks', path: '/tasks', text: 'Add tasks to a project with an assignee, priority, due date and reminder, and mark a task that has to wait for another one. The project dashboard draws them on a timeline.', points: ['Reminders in the bell and on the phone', 'Blocked-by dependencies', 'Task timeline on the project dashboard'] },
  { n: '7', title: 'Watch progress in the view that suits you', icon: 'activity', shot: 'board', path: '/projects/board', text: 'Follow every project on the Kanban board, in the list, or on its own Mission control dashboard, while the fieldwork monitor checks pace per market and vendor.', points: ['Kanban board by status', 'Live completes, terminates and over-quota', 'Alerts before a deadline slips'] },
  { n: '8', title: 'Collaborate and keep everyone updated', icon: 'messages', shot: 'project', path: '/projects', text: 'Comments with @mentions, the activity feed, SampConnect chat next to the project, client requests in one inbox, and a live dashboard link for the client.', points: ['SampConnect chat beside the page', 'Shared files with clients and vendors', 'Every change in the activity history'] },
  { n: '9', title: 'Review performance and close the project', icon: 'receipt', shot: 'reports', path: '/reports', text: 'Reconcile completes with the client’s list, see margin per currency, raise the invoice and vendor bills, and close the project. Closed projects stay searchable; deleted ones wait in the recycle bin.', points: ['Reports in your currency', 'Invoices from approved completes', 'Vendor scores update from real delivery'] },
];

/**
 * Project-management capabilities that are live, with the five answers Kunal asked for (2027-01-02):
 * what it does, how it works, the problem it solves, how it saves time, and why it beats the usual way.
 */
export interface Capability { key: string; name: string; icon: IconName; shot: ShotKey; what: string; how: string; problem: string; productivity: string; better: string; href?: string }
export const CAPABILITIES: Capability[] = [
  { key: 'central', name: 'Centralised project management', icon: 'folder', shot: 'projects', href: '/features/research-project-management',
    what: 'One record per project with its client, markets, vendors, links, quotas, security, team notes and money.', how: 'Every screen (list, board, dashboard, reports, invoices) reads the same record, so a change shows everywhere at once.',
    problem: 'Project facts spread over sheets, mails and chat.', productivity: 'No copying numbers between files or asking who has the latest version.', better: 'A general tool stores tasks; SampTrek also stores the survey, the respondents and the money.' },
  { key: 'create', name: 'Project creation and onboarding', icon: 'plus', shot: 'create', href: '/features/research-project-management',
    what: 'A guided form, templates, cloning and won bids from SampBidx.', how: 'Pick a starting point; the form fills what it can and saves drafts while you type.', problem: 'Every new project rebuilt from last month’s sheet.', productivity: 'A repeat study is set up from a template or clone in minutes.', better: 'The form asks for survey-specific fields (LOI, incidence, CPI, markets) instead of a blank description box.' },
  { key: 'team', name: 'Project assignment and team allocation', icon: 'users', shot: 'team',
    what: 'A project manager on every project, followers through comments, handovers and role-based access.', how: 'Assign the manager on the project; @mention colleagues; use a handover checklist to pass it on.', problem: 'Nobody sure who owns a project when someone is away.', productivity: 'Ownership and history travel with the project.', better: 'Handover notes and the project’s full history are in the same place as the work.' },
  { key: 'tasks', name: 'Task management', icon: 'check', shot: 'tasks',
    what: 'Tasks with assignee, priority, status, due date, reminder and blocked-by dependency, linked to a project or standing alone.', how: 'Create tasks on the Tasks page or from a project; reminders arrive in the bell and on the phone app.', problem: 'Follow-ups forgotten in inboxes.', productivity: 'Everyone sees what is due today and what is waiting on what.', better: 'Tasks sit next to the live fieldwork numbers they are about. The AI copilot can propose tasks, which you confirm.' },
  { key: 'timeline', name: 'Timelines, Gantt and progress tracking', icon: 'calendar', shot: 'gantt', href: '/features/fieldwork-management',
    what: 'A Gantt timeline of every project on the Project board, a task timeline on each project dashboard, field dates per market and live progress against target.', how: 'Bars run over the planned field dates and fill with completes reached; the project dashboard draws its tasks on a time axis and forecasts the finish date from real respondents.', problem: 'Progress known only when someone asks the panel.', productivity: 'Pace alerts arrive before a deadline slips.', better: 'Progress is counted from respondents, not typed in by hand.' },
  { key: 'board', name: 'Kanban board and project views', icon: 'layers', shot: 'board',
    what: 'A Kanban board of project stages (setup, QA testing, in field, closed and invoiced), the project list with saved filters, and a dashboard per project.', how: 'Open a card from the board to work on the project, or use bulk Live and Hold in the list.', problem: 'No overview of what is in test, live or waiting to be invoiced.', productivity: 'The whole pipeline in one glance.', better: 'Statuses match survey work (draft, test, live, on hold, closed, invoiced).' },
  { key: 'collab', name: 'Team collaboration and activity', icon: 'messages', shot: 'project', href: '/features/team-collaboration',
    what: 'Comments with @mentions, an activity feed, SampConnect chat beside the project and a shared staff inbox for client and vendor requests.', how: 'Talk on the project itself; every status change and setting is written to the activity history.', problem: 'Decisions lost in private chats.', productivity: 'Context sits with the work, so new people catch up alone.', better: 'Client and vendor messages arrive in the same place as the team’s.' },
  { key: 'files', name: 'Documents and file sharing', icon: 'scroll', shot: 'client', href: '/features/client-vendor-portals',
    what: 'Files shared with clients and vendors through their portals, vendor compliance documents with expiry, invoice PDFs.', how: 'Upload a file to a client or vendor; they see it in their portal and can reply with their own.', problem: 'Questionnaires and ID lists passed around by mail.', productivity: 'One place for the files each side needs.', better: 'Access to each file follows the portal, so a client never sees another client’s files.' },
  { key: 'insight', name: 'Performance monitoring and insights', icon: 'gauge', shot: 'vendor', href: '/features/reports-analytics',
    what: 'Quality scores for clients, vendors and projects, vendor scorecards, profit forecast and margin alerts.', how: 'Scores come from real respondents: 60% clean traffic and 40% client acceptance, never under 30 clicks.', problem: 'Vendors chosen by habit; margins found at month end.', productivity: 'Call the vendor that delivers; see margin while the field runs.', better: 'Every number is worked out from your own records, not estimated.' },
  { key: 'reports', name: 'Reporting and analytics', icon: 'chart', shot: 'analytics', href: '/features/reports-analytics',
    what: 'Overall, client, vendor and conversion reports, crosstabs of screener answers, scheduled emails, Excel, CSV and PDF.', how: 'Pick filters and a period; save the view or schedule it by email.', problem: 'Reports rebuilt from exports every week.', productivity: 'Reports send themselves.', better: 'Money is converted to your reporting currency in every report.' },
  { key: 'roles', name: 'Role-based workspace management', icon: 'lock', shot: 'privacy', href: '/security',
    what: 'Admin, project manager, sales and viewer roles for staff, plus client and vendor users, with plan-based feature access.', how: 'The server checks the role and plan on every request, not only the menu.', problem: 'Everyone seeing everything, including prices and costs.', productivity: 'People see only what they work on, so screens stay simple.', better: 'Clients never see vendor costs and vendors never see client prices.' },
  { key: 'notify', name: 'Notifications and reminders', icon: 'bell', shot: 'dashboard',
    what: 'A notification bell, task reminders, fieldwork and margin alerts, emails through your own mail server and phone notifications.', how: 'Each person chooses what reaches them; alerts can also go to your own tools through signed webhooks.', problem: 'Problems noticed after the client does.', productivity: 'The right person hears about it first.', better: 'Alerts come from live fieldwork numbers, not from someone remembering to check.' },
  { key: 'close', name: 'Completion and archiving', icon: 'receipt', shot: 'invoices', href: '/features/survey-reconciliation-invoicing',
    what: 'Reconciliation, invoicing, closed and invoiced statuses, settings history and a recycle bin.', how: 'Approve completes, raise the invoice and vendor bills, and close; deleted projects can be restored from the recycle bin.', problem: 'Projects that never quite finish.', productivity: 'Closing the field and closing the money happen in one place.', better: 'Invoices are made from approved completes, so the numbers match the field.' },
];

/** Asked about in the brief but not in SampTrek today: listed honestly, never shown as available. */
export const NOT_YET = ['Subtasks (tasks can depend on other tasks)', 'Milestones as their own items (field dates and task due dates cover this today)', 'Workload and resource planning', 'Project budgets and expense tracking (costs, revenue and margin per project are tracked)'];

/** Who gets access to what (the access demonstration on /security and the home page). */
export const ACCESS: { role: string; who: string; can: string[]; cannot: string[] }[] = [
  { role: 'Admin', who: 'Runs the company workspace', can: ['All projects, clients, vendors and money', 'Team, roles and settings', 'Integrations and security'], cannot: ['Other companies’ workspaces'] },
  { role: 'Project manager', who: 'Runs projects day to day', can: ['Projects, vendors, links and quotas', 'Fieldwork, tasks and reports'], cannot: ['Company settings and integrations'] },
  { role: 'Sales', who: 'Wins and follows up clients', can: ['Clients, projects and reports'], cannot: ['Company settings'] },
  { role: 'Viewer', who: 'Follows without changing', can: ['Read projects and reports'], cannot: ['Change anything'] },
  { role: 'Client user', who: 'Your client, in their portal', can: ['Their projects, completes, reports and invoices'], cannot: ['Vendor costs', 'Other clients'] },
  { role: 'Vendor user', who: 'Your panel partner, in their portal', can: ['Their links, respondents and payouts'], cannot: ['Client prices', 'Other vendors'] },
];

/** Why choose SampTrek over the usual way of running research projects (no claims about named competitors). */
export const WHY: { title: string; text: string; icon: IconName }[] = [
  { title: 'Simpler project management', text: 'One form, one record and one place to look, instead of a sheet per project.', icon: 'folder' },
  { title: 'Centralised information', text: 'Client, markets, vendors, links, quotas, files and money together.', icon: 'database' },
  { title: 'Better team coordination', text: 'Owners, comments, handovers and chat next to the work.', icon: 'users' },
  { title: 'Real visibility', text: 'Progress counted from respondents, live, for the team and the client.', icon: 'eye' },
  { title: 'Structured task allocation', text: 'Tasks with owners, due dates, reminders and dependencies.', icon: 'check' },
  { title: 'Flexible administration', text: 'Roles, plans, master data, custom fields and your own branding.', icon: 'layers' },
  { title: 'Transparent progress', text: 'Live dashboard links and portals instead of daily status mails.', icon: 'chart' },
  { title: 'Clear accountability', text: 'Every change, sign-in and AI action in the activity history.', icon: 'scroll' },
  { title: 'Less manual coordination', text: 'Quotas close themselves, links are generated, invoices come from approved completes.', icon: 'zap' },
  { title: 'Room to grow', text: 'From one project manager to many teams, markets and vendors, on web and phone.', icon: 'globe' },
];

/** Industries and use cases (About / Use cases page). */
export const INDUSTRIES: { name: string; text: string; icon: IconName }[] = [
  { name: 'Market research agencies', text: 'Multi-country quantitative projects for brands, with client portals and margins in view.', icon: 'building' },
  { name: 'Sample and panel companies', text: 'Vendors, unique links, redirects, quotas and respondent quality on every project.', icon: 'truck' },
  { name: 'Healthcare and B2B research', text: 'Low-incidence audiences where screeners, quotas and duplicate checks matter most.', icon: 'flask' },
  { name: 'Brand and insight teams', text: 'Trackers and repeat waves run from templates, with live dashboards for stakeholders.', icon: 'chart' },
];
export const USE_CASES: { title: string; text: string; shot: ShotKey }[] = [
  { title: 'A brand health tracker in four markets', text: 'Clone last wave, change the dates, keep vendors, links and quotas, go live. Follow pace per market and share a live dashboard with the client.', shot: 'project' },
  { title: 'A low-incidence healthcare study', text: 'Gate survey and prescreener keep non-qualifiers out; nested quotas close full cells; the vendor scorecard shows who finds the audience.', shot: 'security' },
  { title: 'A DIY audience launch', text: 'Pick attributes in the marketplace, get an automatic CPI and feasibility, soft launch, then release the rest in batches.', shot: 'marketplace' },
  { title: 'Month-end close for finance', text: 'Reconcile, invoice from approved completes, track vendor payables and sync to the accounting system.', shot: 'invoices' },
];

/** The 15 respondent checks a project can switch on (apps/api/src/projects/projects.schemas.ts, SECURITY_KEYS). */
export const RESPONDENT_CHECKS: { name: string; text: string; group: 'Before the survey' | 'Bots' | 'Duplicates' | 'Location & browser' }[] = [
  { name: 'Gate survey', text: 'A human check, then your own gate questions, before anything else.', group: 'Before the survey' },
  { name: 'Prescreener', text: 'Screening questions; non-qualifiers never reach the client survey.', group: 'Before the survey' },
  { name: 'Free captcha', text: 'Built-in, Cloudflare Turnstile or hCaptcha, with no per-check fee.', group: 'Bots' },
  { name: 'Automated browsers', text: 'Headless browsers, automation flags and faked devices are stopped.', group: 'Bots' },
  { name: 'Proxy & VPN', text: 'IP reputation check for proxies, VPNs and data-centre addresses.', group: 'Bots' },
  { name: 'TOR detection', text: 'Traffic from TOR exit nodes is turned away.', group: 'Bots' },
  { name: 'Duplicate detection', text: 'The same IP and browser cannot enter the project again, through any vendor.', group: 'Duplicates' },
  { name: 'Cross-project duplicates', text: 'People who already took a linked project are kept out.', group: 'Duplicates' },
  { name: 'One entry per device', text: 'Another browser on the same device and network cannot enter a second time.', group: 'Duplicates' },
  { name: 'One open survey per IP', text: 'Blocks extra tabs while a survey from that address is still open.', group: 'Duplicates' },
  { name: 'Browser fingerprint', text: 'Recognises the same device even when cookies are cleared.', group: 'Duplicates' },
  { name: 'Geolocation', text: 'The respondent must be in the market’s country.', group: 'Location & browser' },
  { name: 'Time zone', text: 'The device clock must match the market.', group: 'Location & browser' },
  { name: 'Browser language', text: 'The browser language must fit the market.', group: 'Location & browser' },
  { name: 'Cookie check', text: 'Browsers that block the session cookie are stopped.', group: 'Location & browser' },
];

/** Account and platform security, highlighted on the home page and /security. */
export const PLATFORM_SECURITY: { title: string; text: string; icon: IconName }[] = [
  { title: 'Two-step sign-in', text: 'Codes from any free authenticator app, with one-time recovery codes. An organisation can make it required for every staff member.', icon: 'key' },
  { title: 'Single sign-on', text: 'Company Google, Microsoft and Zoho accounts through OpenID Connect with PKCE. No self sign-up through SSO, and SSO-only mode for strict companies.', icon: 'lock' },
  { title: 'Roles, plans and portals', text: 'What each person can see and change is checked on the server on every request, not only hidden in the menu.', icon: 'users' },
  { title: 'Activity history', text: 'Status changes, settings, sign-ins and every AI action are written to an audit log admins can read.', icon: 'scroll' },
  { title: 'Encrypted keys', text: 'Integration keys and secrets are kept encrypted in the database (AES-256-GCM), never in plain text.', icon: 'database' },
  { title: 'Signed links and webhooks', text: 'Vendor links can carry a signature, client redirects carry a one-time token, and webhooks are signed with retries.', icon: 'link' },
  { title: 'Privacy controls', text: 'Anonymise respondents and clear event logs after the number of days you choose, consent notices per market, and erasure by panel ID.', icon: 'eye' },
  { title: 'Backups you can restore', text: 'Whole-database copies on your server or your own storage, encrypted when a passphrase is set, with a guarded restore and a public status page.', icon: 'server' },
  { title: 'Sign out everywhere', text: 'Changing a password or deactivating a person ends their sessions on every device at once.', icon: 'shield' },
];

/** What is new in SampTrek: the newer facilities, each with a real screen where there is one. */
export const WHATS_NEW: { title: string; text: string; tag: string; shot?: ShotKey; icon: IconName; href?: string }[] = [
  { title: 'Audience marketplace with automatic CPI', tag: 'Marketplace', shot: 'marketplace', icon: 'store', href: '/features/audience-marketplace', text: 'Pick the target audience by attributes, get an automatic CPI and feasibility, or enter your own price, and launch full, soft or in batches to Supply360.' },
  { title: 'SampConnect chat inside SampTrek', tag: 'SampConnect', icon: 'messages', href: '/features/team-collaboration', text: 'Your company’s SampConnect chat opens next to the project you are working on, and SampTrek opens in one click from SampConnect’s My applications.' },
  { title: 'A dashboard with its own design for every client, vendor and project', tag: 'Dashboards', shot: 'vendor', icon: 'chart', href: '/features/reports-analytics', text: 'Client Atelier, vendor Scorecard with a 0 to 100 dial, project Mission control and the home Command deck, all from real records.' },
  { title: 'Cinematic greetings', tag: 'Experience', shot: 'greeting', icon: 'sparkles', text: 'A short welcome with today’s live projects, completes and revenue, plus celebrations for milestones, birthdays, work anniversaries and festivals.' },
  { title: '15 themes and a new constellation menu', tag: 'Experience', shot: 'themes', icon: 'palette', text: 'Light, dark and multicolour themes saved for each person, with a menu where every section has its own colour.' },
  { title: 'Bring your own AI provider', tag: 'AI', icon: 'bot', href: '/features/ai-copilot', text: 'Claude, OpenAI, Gemini, Groq, OpenRouter, Mistral, DeepSeek or a local Ollama, with an ordered fallback when one is busy.' },
  { title: 'Master data and custom fields', tag: 'Setup', icon: 'layers', text: 'Your own lists, custom fields and + Add inside every drop-down, with company logos filled in automatically.' },
  { title: 'Won bids straight from SampBidx', tag: 'SampBidx', shot: 'wonBids', icon: 'trophy', href: '/features/research-project-management', text: 'A bid won in SampBidx arrives as a draft project with the client, markets, CPI and quotas, and SampTrek reports progress back.' },
];

/** Product tour tabs on the home page. */
export const TOUR: { key: ShotKey; tab: string; title: string; text: string }[] = [
  { key: 'dashboard', tab: 'Command deck', title: 'Your morning in one look', text: 'Live, test, on-hold and closed projects, clients, vendors and today’s clicks, completes and revenue against the days before.' },
  { key: 'project', tab: 'Project', title: 'Mission control for one project', text: 'Completes against target, terminates, over-quota, LOI, incidence and margin per market, live.' },
  { key: 'monitor', tab: 'Fieldwork monitor', title: 'Know which market is behind', text: 'Pace alerts per market and vendor, with reallocation suggestions you can apply in one click.' },
  { key: 'client', tab: 'Client', title: 'Every client, its own dashboard', text: 'Relationship health, quality score, projects, people, invoices and what is still outstanding.' },
  { key: 'analytics', tab: 'Analytics', title: 'Insights while still in field', text: 'Crosstabs of gate and prescreen answers, outcome by market, vendor and device, and plain-language insights.' },
  { key: 'invoices', tab: 'Invoices', title: 'Close the money with the field', text: 'Reconcile, invoice the client from approved completes and track vendor payables.' },
];

/** The Samp family. */
export const FAMILY = [
  { key: 'sampbidx', name: 'SampBidx', text: 'Bids you win arrive in SampTrek as draft projects, without typing them again.', mark: '/site/apps/sampbidx.svg' },
  { key: 'sampconnect', name: 'SampConnect', text: 'Your team chat, opened inside SampTrek next to the project, and SampTrek in one click from SampConnect.', mark: '/site/apps/sampconnect.svg' },
  { key: 'sampaudience', name: 'SampAudience', text: 'Audiences and panel members for the projects that need them.', mark: '/brand/sampaudience/sampaudience-icon.svg' },
  { key: 'supply360', name: 'Supply360', text: 'Marketplace launches show up in Supply360, which picks the audience and sends the survey.', mark: '' },
];

export const TEAMS: { title: string; text: string; icon: IconName }[] = [
  { title: 'Market research agencies', text: 'Many multi-country projects at once, with margins in view.', icon: 'building' },
  { title: 'Sample and panel companies', text: 'Vendors, links, quotas and quality, live, in one place.', icon: 'truck' },
  { title: 'Project managers', text: 'Know every morning which projects need you, and why.', icon: 'briefcase' },
  { title: 'Finance teams', text: 'Reconciled completes, invoices and payables without exports.', icon: 'wallet' },
];

/** Questions on the home page (also FAQPage structured data). The full library is on /support. */
export const SITE_FAQ = [
  { q: 'What is SampTrek?', a: 'SampTrek ("Projects on track", by Sampledge) is market research project management and fieldwork software. It takes a survey project from the won bid to closed and invoiced: clients, vendors, survey links and redirects, respondent security, live fieldwork, quotas, reports, reconciliation, invoices and vendor payables, on the web and on Android and iOS.' },
  { q: 'Who is SampTrek for?', a: 'Market research agencies and sample or panel companies: project managers, fieldwork and operations teams, finance and admins. Clients and vendors get their own portals with only their part of the work.' },
  { q: 'How do I add a project in SampTrek?', a: 'Press + Create → New project, choose the client and project type, add the markets (country, language and target group with a target and CPI), add vendors with their links and redirects, switch on the respondent checks, test and go live. A bid won in SampBidx arrives as a draft project with most of this filled in.' },
  { q: 'How does SampTrek stop survey fraud?', a: 'At the gate, before the client’s survey opens. A project can switch on up to 15 checks: gate survey, prescreener, free captcha (built-in, Turnstile or hCaptcha), automated-browser, proxy, VPN and TOR checks, duplicate, cross-project and same-device blocks, one open survey per IP, browser fingerprint, geolocation, time zone, browser language and cookie checks.' },
  { q: 'Is my company’s data secure in SampTrek?', a: 'Sign-in can use single sign-on with Google, Microsoft or Zoho and two-step codes from an authenticator app. Roles and plans are checked on the server for every request, keys are stored encrypted, every change is written to an audit log, and backups can be restored from the Super Admin screen. Clients never see vendor costs and vendors never see client prices.' },
  { q: 'Can clients and vendors use SampTrek?', a: 'Yes. Clients see their projects, completes and reports, approve or reject completes and can follow a live dashboard link. Vendors see their links, redirects, completes and payouts, and can dispute rejected completes.' },
  { q: 'Does SampTrek manage quotas automatically?', a: 'Yes. Quotas and nested quotas by device, gate and prescreen answers count live and close themselves when full; over-quota respondents go to the quota-full redirect before they reach the survey.' },
  { q: 'Which languages, devices and integrations are supported?', a: 'The screens are in English, Hindi and Spanish; SampTrek runs in any modern browser and has apps for Android and iOS. It connects to SampBidx, SampConnect and Supply360, sends email through your own mail server, syncs with accounting software such as Zoho Books, Xero, QuickBooks and Tally, and has a public API with signed webhooks.' },
  { q: 'How does my company get an account?', a: 'Choose Create account on this website, fill in three short steps about your company and yourself, and you get an email to choose your password once the workspace is approved. If registration is closed, contact us through Help & Support.' },
];

/**
 * Feature pages (/features/<slug>): one per service, each with its own keyword cluster and search intent.
 * Slugs are in the words people search for. Add a page here and it appears in the sitemap, the features
 * index, the footer and the related links by itself.
 */
export interface FeatureSection { h: string; p: string; points?: string[] }
export interface FeaturePage {
  slug: string; name: string; icon: IconName; tone: Usp['tone'];
  title: string; description: string; keywords: string[];
  h1: string; intro: string; shot: ShotKey; shot2?: ShotKey;
  sections: FeatureSection[]; benefits: string[]; who: string[];
  faq: { q: string; a: string }[]; related: string[];
}

export const FEATURE_PAGES: FeaturePage[] = [
  {
    slug: 'research-project-management', name: 'Research project management', icon: 'folder', tone: 'sun',
    title: 'Market Research Project Management Software | SampTrek',
    description: 'Manage survey projects from won bid to invoice: multi-country markets, vendors, links, quotas, team and money in one record. SampTrek by Sampledge.',
    keywords: ['market research project management software', 'survey project management', 'research operations platform', 'multi-country survey projects', 'project management for research agencies'],
    h1: 'Market research project management, from won bid to paid invoice',
    intro: 'SampTrek is project management software built for survey research. Each project keeps its client, markets, vendors, survey links, quotas, security, team notes and money in one record, so a project manager never rebuilds it from mails and spreadsheets.',
    shot: 'projects', shot2: 'project',
    sections: [
      { h: 'Start a project in minutes', p: 'Create a project from a blank form, a saved template, an earlier project or a bid won in SampBidx. Project numbers and work orders are given automatically and drafts save while you type.', points: ['+ Create → New project from anywhere', 'Templates with quotas, vendors and survey links', 'Settings history with one-click restore'] },
      { h: 'Multi-country markets under one project', p: 'A market is a country, a language and a target group with its own completes target, CPI, LOI, incidence and field dates. Germany, the UK and the US run as one project with shared defaults and per-market overrides.', points: ['Country picker with flags and calling codes', 'Apply one setting to every market', 'One CPI currency per project, converted in reports'] },
      { h: 'Every status in view', p: 'Draft, test, live, on hold, closed and invoiced, with bulk Live and Hold, a Kanban project board, a recycle bin and a project dashboard that tells the project’s story from set-up to invoice.', points: ['Project Mission control dashboard', 'Tasks, comments with @mentions and handovers', 'Profit forecast per live project'] },
    ],
    benefits: ['No copying between sheets', 'Every team member sees the same numbers', 'Margins known before the field closes', 'Works on web, Android and iOS'],
    who: ['Project managers', 'Operations leads', 'Agency owners'],
    faq: [
      { q: 'Can SampTrek create projects from won bids?', a: 'Yes. A bid won in SampBidx arrives in Won bids as a draft project with the client, markets, CPI and quotas filled in; one click sets it up.' },
      { q: 'Can I reuse an earlier project?', a: 'Yes. Clone a project with its vendors, survey links and quotas, or save it as a template and start new projects from it.' },
      { q: 'Does it handle multi-country projects?', a: 'Yes. Each market is a country, language and target group with its own target, CPI and dates, and settings can be applied to every market at once.' },
    ],
    related: ['fieldwork-management', 'survey-quota-management', 'survey-reconciliation-invoicing'],
  },
  {
    slug: 'fieldwork-management', name: 'Fieldwork management', icon: 'activity', tone: 'sky',
    title: 'Fieldwork Management Software with Live Monitoring | SampTrek',
    description: 'Watch survey fieldwork live: clicks, completes, conversion and pace per market and vendor, with alerts, autopilot and vendor auto-routing. SampTrek.',
    keywords: ['fieldwork management software', 'survey fieldwork monitoring', 'fieldwork automation', 'survey pace tracking', 'sample fieldwork tool'],
    h1: 'Fieldwork management software that watches the pace for you',
    intro: 'SampTrek shows every running survey project live: clicks, completes, conversion, incidence and pace by project, market and vendor. Alerts arrive before a deadline slips, and autopilot rules act while you sleep.',
    shot: 'monitor', shot2: 'project',
    sections: [
      { h: 'Live numbers, never test traffic', p: 'Completes, terminates, over-quota and security stops update as respondents arrive. Test links are never counted, so the numbers your client sees are the real ones.' },
      { h: 'Alerts and autopilot', p: 'The fieldwork monitor checks every live market every few minutes and warns when pace, conversion or incidence falls behind. Autopilot rules can hold a vendor that stops delivering or close a link before you overspend.', points: ['Pace per market and vendor', 'Signed alert webhooks to your own tools', 'Margin alerts from the profit forecast'] },
      { h: 'Vendor auto-routing and reallocation', p: 'SampTrek suggests how to move the remaining completes to vendors that convert, and applies the change in one click. Vendor auto-routing sends traffic where it delivers.' },
    ],
    benefits: ['Fewer late projects', 'Less money spent on vendors that do not deliver', 'Clients see progress without asking', 'Phone alerts through the mobile app'],
    who: ['Fieldwork and operations teams', 'Project managers'],
    faq: [
      { q: 'Does SampTrek count test respondents?', a: 'No. Test links run every check but are never counted in completes, reports or invoices.' },
      { q: 'Can SampTrek pause a vendor automatically?', a: 'Yes. Autopilot rules can hold vendors that stop delivering or close links when a target is reached.' },
    ],
    related: ['survey-quota-management', 'sample-vendor-management', 'reports-analytics'],
  },
  {
    slug: 'survey-fraud-detection', name: 'Survey fraud detection', icon: 'shield', tone: 'candy',
    title: 'Survey Fraud Detection & Respondent Security | SampTrek',
    description: 'Stop bots, proxies, duplicates and speeders before your survey opens. 15 respondent checks per project, free captcha, signed links. SampTrek.',
    keywords: ['survey fraud detection', 'respondent security', 'survey bot detection', 'duplicate respondent check', 'market research data quality'],
    h1: 'Survey fraud detection at the gate, before the survey opens',
    intro: 'Bad respondents cost twice: once for the complete and again when the client rejects it. SampTrek checks every respondent at the gate with the protections you switch on for the project, so bots, proxies and duplicates never reach the client’s survey.',
    shot: 'security',
    sections: [
      { h: '15 checks you switch on per project', p: 'Gate survey and prescreener, free captcha, automated-browser, proxy, VPN and TOR checks, duplicate, cross-project and same-device blocks, one open survey per IP, browser fingerprint, geolocation, time zone, browser language and cookie checks. Apply all of them in one click.' },
      { h: 'Free captcha only', p: 'Use the built-in human check, Cloudflare Turnstile or hCaptcha. There is no paid captcha and no per-check fee that grows with every respondent.' },
      { h: 'See what the checks caught', p: 'Each project shows how many respondents each check stopped and how many passed the gate, and every client, vendor and project gets a quality score worked out from its own respondents.', points: ['Clean traffic counts 60% of the score', 'Client acceptance counts 40%', 'No score under 30 clicks'] },
    ],
    benefits: ['Cleaner data for your client', 'Fewer rejected completes', 'No per-respondent captcha fees', 'Device and operating-system rules per project'],
    who: ['Project managers', 'Quality teams', 'Sample companies'],
    faq: [
      { q: 'Which captcha does SampTrek use?', a: 'A built-in human check, Cloudflare Turnstile or hCaptcha, all free. Each project chooses.' },
      { q: 'Do test links get blocked?', a: 'Test links run every check so QA can see them work, but they never block the tester.' },
      { q: 'Can I stop the same person entering through two vendors?', a: 'Yes. Duplicate detection blocks the same IP and browser across all vendors, and cross-project duplicates keep out people who took a linked project.' },
    ],
    related: ['survey-links-redirects', 'survey-quota-management', 'fieldwork-management'],
  },
  {
    slug: 'survey-links-redirects', name: 'Survey links & redirects', icon: 'route', tone: 'grape',
    title: 'Survey Link Management, Unique Links & Redirects | SampTrek',
    description: 'Entry links per vendor and market, up to 50,000 single-use unique links, and a redirect for each of 8 survey outcomes with versions and rollback.',
    keywords: ['survey link management', 'unique survey links', 'survey redirect links', 'vendor redirects', 'panel redirect management'],
    h1: 'Survey links and redirects for every vendor, market and outcome',
    intro: 'Every vendor in SampTrek gets its own entry link per market, optional single-use unique links, and a return redirect for each of the 8 survey outcomes. The client’s survey sends respondents back with a one-time token, and SampTrek routes them to the right vendor page.',
    shot: 'project',
    sections: [
      { h: '8 outcomes, each with its own redirect', p: 'Complete, terminate, quota full, quality fail, duplicate, security reject, partial and technical error. Redirect rules go from vendor and country down to project, client template and company default, with versions, scheduled changes and rollback.' },
      { h: 'Unique single-use links', p: 'Generate up to 50,000 random-key links per vendor and market in one batch. Each opens once; reuse lands on the duplicate page. Paused or not-live projects never use up a link.', points: ['Statuses Unused, Used, Expired, Revoked', 'CSV download, expiry and revoke', 'Vendors download them from their portal'] },
      { h: 'See it work before launch', p: 'The QA studio walks one respondent from the vendor link, through the checks and the client survey, back to each redirect, using the project’s own links.' },
    ],
    benefits: ['No broken vendor returns', 'One place for every link', 'Redirect health page for the whole company'],
    who: ['Project managers', 'Vendor managers'],
    faq: [
      { q: 'How many unique links can I create?', a: 'Up to 50,000 per vendor and market in one batch.' },
      { q: 'Which redirect does a respondent get?', a: 'The most specific rule wins: vendor and country, then vendor, country, project, client template and company default.' },
    ],
    related: ['survey-fraud-detection', 'sample-vendor-management', 'research-project-management'],
  },
  {
    slug: 'survey-quota-management', name: 'Quota management', icon: 'pie', tone: 'grape',
    title: 'Survey Quota Management & Nested Quotas | SampTrek',
    description: 'Quota and nested quota cells by device, gate and prescreen answers that count live and close themselves, with over-quota traffic redirected. SampTrek.',
    keywords: ['survey quota management', 'nested quotas', 'quota control software', 'over quota redirect', 'interlocking quotas'],
    h1: 'Survey quota management that closes full cells by itself',
    intro: 'SampTrek splits each market’s target into quota cells by device or by answers to the gate survey and prescreener, including nested and interlocking cells. Cells count live and close the second they are full, before the respondent reaches the client’s survey.',
    shot: 'project',
    sections: [
      { h: 'Enforced, not just reported', p: 'A full cell stops entries at the gate and sends the respondent to the quota-full redirect, so you do not pay for over-quota completes.' },
      { h: 'Nested and interlocking cells', p: 'Combine conditions such as women aged 18–34 on mobile. Nested quotas also work for marketplace launches.' },
      { h: 'Reallocation suggestions', p: 'When one market or vendor falls behind, SampTrek suggests where the remaining completes should go and applies it in one click.' },
    ],
    benefits: ['No over-quota spend', 'Balanced samples', 'Counts visible to the team and the client'],
    who: ['Fieldwork teams', 'Project managers'],
    faq: [
      { q: 'What happens to respondents when a quota is full?', a: 'They go to the quota-full redirect of their vendor before they reach the client survey.' },
      { q: 'Can quotas use screener answers?', a: 'Yes. Cells can use device and the answers to the gate survey and prescreener.' },
    ],
    related: ['fieldwork-management', 'survey-fraud-detection', 'audience-marketplace'],
  },
  {
    slug: 'sample-vendor-management', name: 'Sample vendor management', icon: 'truck', tone: 'sky',
    title: 'Sample Vendor & Panel Management Software | SampTrek',
    description: 'Manage panel and sample vendors: links, redirects, security, capacity, 0–100 vendor scores, auto-routing, payables and a vendor portal. SampTrek.',
    keywords: ['sample vendor management', 'panel vendor management', 'sample supplier management', 'vendor scoring', 'panel management software'],
    h1: 'Sample vendor management with scores, routing and a vendor portal',
    intro: 'Keep every panel and sample partner in SampTrek with their links, redirects, security settings, capacity per market and payouts. Vendor scores from real delivery history show who to call first.',
    shot: 'vendor',
    sections: [
      { h: 'Vendor scorecard', p: 'Every vendor gets a 0 to 100 score and an A to D grade from clean traffic and client acceptance on its own respondents, with capacity per market against what it owes on live projects.' },
      { h: 'Ranked suggestions and auto-routing', p: 'For each project market SampTrek ranks vendors with reasons and adds one in a click; auto-routing sends traffic to partners that convert.' },
      { h: 'A portal vendors actually use', p: 'Vendors see their links, unique links, respondents, payouts and statements, raise requests, upload compliance documents and dispute rejected completes. They never see client prices.', points: ['Sign-up link with review for new vendors', 'CPI and feasibility quote requests', 'Hold or remove a vendor per project'] },
    ],
    benefits: ['Better vendor choices', 'Fewer vendor mails', 'Payables that match delivery'],
    who: ['Vendor managers', 'Operations teams', 'Finance'],
    faq: [
      { q: 'How is a vendor score worked out?', a: '60% clean traffic (clicks not stopped for quality, duplicates or security) and 40% client acceptance of reconciled completes. No score is shown under 30 clicks.' },
      { q: 'Can vendors add themselves?', a: 'Yes, through a vendor sign-up link with a simple check; your team reviews each application.' },
    ],
    related: ['client-vendor-portals', 'survey-links-redirects', 'survey-reconciliation-invoicing'],
  },
  {
    slug: 'survey-reconciliation-invoicing', name: 'Reconciliation & invoicing', icon: 'receipt', tone: 'mint',
    title: 'Survey Reconciliation, Invoicing & Vendor Payables | SampTrek',
    description: 'Reconcile completes, invoice from approved completes, track vendor bills with tax and FX, and sync to Zoho Books, Xero, QuickBooks or Tally.',
    keywords: ['survey reconciliation', 'market research invoicing', 'vendor payables', 'research finance software', 'accounting sync for research'],
    h1: 'Reconciliation, invoicing and vendor payables from the same record',
    intro: 'Upload the client’s ID list, approve or reject completes, and SampTrek turns the approved ones into the client invoice and the vendor bills, with tax, exchange rates and a profit forecast along the way.',
    shot: 'invoices',
    sections: [
      { h: 'Reconcile in minutes', p: 'Match the client’s list of accepted IDs to the project’s completes; rejected completes go back to vendors, who can dispute them in their portal.' },
      { h: 'Invoices and payables', p: 'Client invoices with PDF, payment references and due dates; vendor payables show unbilled, due and paid. Money stays in each market’s currency and is converted to your reporting currency in every report.' },
      { h: 'Your accounting system', p: 'Export or sync to Zoho Books, Xero, QuickBooks Online and Tally, or download a journal CSV. Connections are set up in Settings, not by a developer.' },
    ],
    benefits: ['Month end without the scramble', 'Margins per project and currency', 'Fewer invoice disputes'],
    who: ['Finance teams', 'Project managers'],
    faq: [
      { q: 'Which accounting systems does SampTrek connect to?', a: 'Zoho Books, Xero, QuickBooks Online and Tally, plus journal CSV exports.' },
      { q: 'Can I see margin before invoicing?', a: 'Yes. The profit forecast shows finish date, cost and margin per currency for every live project.' },
    ],
    related: ['reports-analytics', 'research-project-management', 'client-vendor-portals'],
  },
  {
    slug: 'client-vendor-portals', name: 'Client & vendor portals', icon: 'users', tone: 'coral',
    title: 'Client & Vendor Portals and Live Client Dashboards | SampTrek',
    description: 'Give clients and vendors their own portals and live dashboard links. Clients never see vendor costs, vendors never see client prices. SampTrek.',
    keywords: ['client portal market research', 'vendor portal', 'live client dashboard', 'survey progress portal', 'research client reporting'],
    h1: 'Client and vendor portals that show each side only its part',
    intro: 'Stop mailing progress reports. In SampTrek clients follow their projects in their own portal or on a live dashboard link, and vendors manage their links and payouts in theirs. What each side sees is checked on the server.',
    shot: 'client',
    sections: [
      { h: 'For clients', p: 'Projects, completes, reports and invoices, approve or reject completes, share files and raise requests. A revocable read-only live dashboard link works without an account.' },
      { h: 'For vendors', p: 'Links, unique links, respondents, payouts, statements, compliance documents with expiry and disputes of rejected completes.' },
      { h: 'Requests in one inbox', p: 'Client and vendor requests, disputes and shared files arrive in one staff inbox with internal notes and email through your own mail server.' },
    ],
    benefits: ['Fewer status mails', 'Clear separation of money', 'Your brand on every portal'],
    who: ['Account managers', 'Clients', 'Vendors'],
    faq: [
      { q: 'Can clients see what vendors cost?', a: 'No. Clients never see vendor costs and vendors never see client prices.' },
      { q: 'Does the client need an account?', a: 'For the portal, yes. A live dashboard link is read-only, revocable and needs no account.' },
    ],
    related: ['sample-vendor-management', 'reports-analytics', 'survey-reconciliation-invoicing'],
  },
  {
    slug: 'reports-analytics', name: 'Reports & analytics', icon: 'chart', tone: 'sun',
    title: 'Market Research Reports & Analytics Dashboards | SampTrek',
    description: 'Overall, client, vendor and conversion reports in your currency, crosstabs of screener answers, scheduled emails, PDF and Excel. SampTrek.',
    keywords: ['market research reporting software', 'survey analytics dashboard', 'fieldwork reports', 'conversion report', 'crosstab tool'],
    h1: 'Research reports and analytics ready before the client asks',
    intro: 'SampTrek reports clicks, completes, conversion, revenue, cost and margin for any period, in your reporting currency, and turns gate and prescreen answers into crosstabs and plain-language insights while the project is still in field.',
    shot: 'analytics', shot2: 'reports',
    sections: [
      { h: 'Reports for every question', p: 'Overall, client, vendor and conversion reports with saved views, Excel, CSV and PDF, and scheduled emails to anyone.' },
      { h: 'Analytics and data processing', p: 'Crosstabs of gate and prescreen questions, outcome by market, vendor and device, rule-based insights and a visible data pipeline from intake to billing readiness.' },
      { h: 'Dashboards with their own design', p: 'The home Command deck, client Atelier, vendor Scorecard and project Mission control, all from real records.' },
    ],
    benefits: ['Answers without a data analyst', 'Margins next to every number', 'Reports that send themselves'],
    who: ['Managers', 'Finance', 'Clients'],
    faq: [
      { q: 'Can reports be emailed automatically?', a: 'Yes. Schedule any report by email, with an optional PDF attachment.' },
      { q: 'Are reports in one currency?', a: 'Money is kept in each market’s currency and converted to your reporting currency with your rates.' },
    ],
    related: ['fieldwork-management', 'survey-reconciliation-invoicing', 'client-vendor-portals'],
  },
  {
    slug: 'audience-marketplace', name: 'Audience marketplace', icon: 'store', tone: 'candy',
    title: 'DIY Audience Marketplace with Automatic CPI | SampTrek',
    description: 'Build a target audience by attributes, get an automatic CPI and feasibility or set your own, and launch full, soft or in batches. SampTrek Marketplace.',
    keywords: ['diy sample marketplace', 'audience builder', 'automatic cpi', 'survey sample feasibility', 'online panel audience'],
    h1: 'A do-it-yourself audience marketplace with automatic CPI',
    intro: 'Pick who should take your survey by country and profile attributes, and SampTrek gives an automatic CPI and feasibility from its own pricing model. Launch on that price or your own, as a full launch, a soft launch or in batches.',
    shot: 'marketplace',
    sections: [
      { h: 'Attributes and ready audiences', p: 'Choose from an attribute catalogue across panels and teen panels, or start from a ready-made audience.' },
      { h: 'Automatic CPI and feasibility', p: 'Price by country, length of interview, incidence and completes, with a rate card your Super Admin controls. A price check shows what changes the CPI.' },
      { h: 'Launch to Supply360', p: 'Every launch shows in Supply360, which selects the audience and sends the survey. Nested quotas and batch schedules are supported.' },
    ],
    benefits: ['Quotes in seconds', 'Clear pricing rules', 'Launch from the same project record'],
    who: ['Project managers', 'Sales teams'],
    faq: [
      { q: 'Is the marketplace CPI live panel pricing?', a: 'No. It comes from SampTrek’s own pricing model and rate card; you can always enter a manual CPI.' },
      { q: 'Can I soft launch?', a: 'Yes: full, soft or batch launches.' },
    ],
    related: ['survey-quota-management', 'research-project-management', 'fieldwork-management'],
  },
  {
    slug: 'team-collaboration', name: 'Team collaboration & SampConnect', icon: 'messages', tone: 'sky',
    title: 'Team Chat & Collaboration for Research Teams | SampTrek',
    description: 'SampConnect chat inside SampTrek, project rooms, @mentions, handovers, tasks and reminders next to the work. SampTrek by Sampledge.',
    keywords: ['research team collaboration', 'project chat', 'sampconnect', 'team chat for agencies', 'project handover'],
    h1: 'Team collaboration next to the project, with SampConnect chat',
    intro: 'Talk about the project where the project is. SampTrek brings your company’s SampConnect chat, project comments with @mentions, handover checklists, tasks and reminders into the same workspace.',
    shot: 'project',
    sections: [
      { h: 'SampConnect inside SampTrek', p: 'Announcements, project rooms, groups and direct messages open beside the page you are on, and SampTrek opens in one click from SampConnect’s My applications.' },
      { h: 'Comments, handovers and tasks', p: 'Project comments with @mentions, handover checklists when a project changes hands, and tasks with reminders in the bell.' },
    ],
    benefits: ['Fewer lost messages', 'Smooth handovers', 'Context with every conversation'],
    who: ['Project teams', 'Managers'],
    faq: [
      { q: 'Do I need a separate chat app?', a: 'No. SampConnect chat opens inside SampTrek; it is also available on its own.' },
    ],
    related: ['research-project-management', 'ai-copilot', 'client-vendor-portals'],
  },
  {
    slug: 'ai-copilot', name: 'AI copilot', icon: 'bot', tone: 'grape',
    title: 'AI Copilot for Market Research Operations | SampTrek',
    description: 'Ask about pace, completes or unpaid invoices in plain words or by voice. Actions wait for your confirmation and are written to the audit log. SampTrek.',
    keywords: ['ai for market research operations', 'research ai assistant', 'ai copilot', 'voice assistant for project managers'],
    h1: 'An AI copilot for research operations that asks before it acts',
    intro: 'Ask SampTrek which live projects are behind pace, summarise this week’s completes by vendor or list unpaid invoices, by typing or by voice. Any action the copilot proposes waits for your confirmation and is written to the audit log.',
    shot: 'dashboard',
    sections: [
      { h: 'Your choice of AI provider', p: 'Claude, OpenAI, Gemini, Groq, OpenRouter, Mistral, DeepSeek or a local Ollama, with an ordered fallback. Keys are kept encrypted and set up in Settings.' },
      { h: 'Safe by design', p: 'Admins set limits, every action is confirmed, and the copilot only sees what the signed-in person is allowed to see.' },
    ],
    benefits: ['Answers in seconds', 'Voice on the phone app', 'No action without you'],
    who: ['Project managers', 'Managers'],
    faq: [
      { q: 'Can the AI change my data on its own?', a: 'No. It proposes actions on cards that you confirm, and each one is audit-logged.' },
    ],
    related: ['team-collaboration', 'reports-analytics', 'fieldwork-management'],
  },
];

export const featureBySlug = (slug: string) => FEATURE_PAGES.find((f) => f.slug === slug);
