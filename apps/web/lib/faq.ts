/**
 * The Help & Support FAQ library (docs/EXPERIENCE_REDESIGN.md), shown on the public /support page
 * (sign-in help without an account) and on Help inside the app. Plain text answers; `steps` are shown
 * as a numbered list. The older fieldwork questions in lib/help-guides.ts (FAQ) are shown as their own
 * category, so there is one place for each answer.
 */
import { FAQ as FIELDWORK_FAQ } from './help-guides';

export interface FaqItem { q: string; a: string; steps?: string[]; keywords?: string }
export interface FaqCategory { id: string; title: string; blurb: string; icon: 'rocket' | 'compass' | 'folder' | 'palette' | 'user' | 'key' | 'bell' | 'chart' | 'wrench' | 'radar'; items: FaqItem[]; public?: boolean }

export const FAQ_CATEGORIES: FaqCategory[] = [
  {
    id: 'getting-started', title: 'Getting started', icon: 'rocket', public: true,
    blurb: 'What SampTrek is and your first ten minutes.',
    items: [
      { q: 'What is SampTrek?', a: 'SampTrek ("Projects on track", by Sampledge) is a research project management and fieldwork platform. It takes a project from won bid to closed and invoiced: clients, vendors, survey links, respondent security, live fieldwork, quotas, reports, reconciliation, invoices and vendor payables, in one place, on the web and on Android and iOS.' },
      { q: 'How do I start using SampTrek?', a: 'Your company admin creates your account, or your company registers on the sign-in page. Then:', steps: ['Open the invitation email and choose a password (at least 10 characters).', 'Sign in. A short welcome plays; press Skip intro if you are in a hurry.', 'Take the product tour from your name in the top bar → Take the product tour.', 'Add a client and a vendor, then Create project from the + Create button.'] },
      { q: 'How does my company get SampTrek?', a: 'On the sign-in page choose Create your company account. Fill in three short steps (company, you, a quick check). When the workspace is approved you get an email to choose your password.', keywords: 'register sign up signup create account trial' },
      { q: 'Which devices can I use?', a: 'Any modern browser on a computer, tablet or phone (Chrome, Edge, Safari, Firefox). There are also SampTrek apps for Android and iOS; ask your admin whether your plan includes them.' },
    ],
  },
  {
    id: 'navigation', title: 'Dashboard & navigation', icon: 'compass', public: true,
    blurb: 'Finding your way: menu, search, shortcuts and the dashboard.',
    items: [
      { q: 'How do I navigate the dashboard?', a: 'The dashboard opens with a summary: projects by status (Live, Test, On hold, Closed), clients and vendors, and clicks, completes and revenue for today, yesterday, the last 7 days and this month. Click any number to open the list or report behind it. Show details opens revenue charts, top clients and vendors, invoicing, the markets map and fieldwork health. Test traffic is never counted.', keywords: 'home overview kpi counters' },
      { q: 'How do I access the different modules?', a: 'Use the menu on the left. Dashboard, Clients, Vendors and Projects are at the top; Projects & fieldwork, Report, Finance, Work and Admin open their pages underneath when you click them. Each section has its own colour so you always know where you are. Click the star next to any page to pin it to Favorites.', keywords: 'menu sidebar sections favorites' },
      { q: 'Is there a faster way to find things?', a: 'Press Ctrl K (Cmd K on a Mac) or / to search projects, clients, vendors and pages from anywhere. Press [ to fold or open the menu and ] to show the insights panel.', keywords: 'search keyboard shortcuts command palette' },
      { q: 'Why do I not see some menu items?', a: 'What you see depends on your role and on the features in your organisation’s plan. Admins see Admin pages; a page that your plan does not include is hidden. Ask your admin if you need access.', keywords: 'missing permission feature plan role' },
    ],
  },
  {
    id: 'themes', title: 'Themes & appearance', icon: 'palette', public: true,
    blurb: 'Light and dark mode, multicolour themes, backgrounds and motion.',
    items: [
      { q: 'How do I customise the theme?', a: 'Click the palette icon in the top bar for a quick switch, or open your name → Appearance & themes for everything.', steps: ['Pick a family: Multicolour, Gradient, Futuristic neon, Glassmorphism or Minimal premium.', 'Click Preview on any theme to see the whole app in it. Apply theme keeps it; Cancel puts yours back.', 'Choose a background scene (Aurora, Mesh, Grid or Plain) and an accent pair, or your own colours.'], keywords: 'colour color palette gradient vibe aesthetic' },
      { q: 'How do I switch between light and dark mode?', a: 'Palette icon in the top bar → Light, Dark or System. System follows your device and changes automatically. The sign-in page has the same switch at the top.', keywords: 'dark mode night' },
      { q: 'Will my theme follow me to another computer?', a: 'Yes. Your theme, mode, background, motion and welcome-intro choices are saved to your account and come back on every device you sign in on. Your colleagues keep their own.' },
      { q: 'Can I turn animations or the welcome intro off?', a: 'Appearance & themes → Motion and welcome intro. Animation level Essential turns animations off. The welcome can play every sign-in, once a day or never; the intro also has a "Don’t play this again" box. If your device asks for reduced motion, SampTrek follows it automatically.', keywords: 'reduce motion accessibility intro skip' },
      { q: 'A colour I picked is hard to read. What happens?', a: 'SampTrek checks every text colour against WCAG AA contrast. If a colour you pick would be hard to read, it adjusts the shade slightly and tells you at the top of Appearance & themes. Reset to defaults puts everything back.' },
    ],
  },
  {
    id: 'account', title: 'Account & profile', icon: 'user',
    blurb: 'Your password, two-step sign-in, language and profile.',
    items: [
      { q: 'How do I manage my account settings?', a: 'Click your name in the top right. From there: Account security (password and two-step sign-in), Language, Appearance & themes, Organization settings (admins), the product tour and Sign out.', keywords: 'profile settings menu' },
      { q: 'How do I update my profile information?', a: 'Your name, email and role are managed by your organisation’s admin in Settings → Team, so they stay correct across projects and reports. Ask your admin to change them. You can change your own password, two-step sign-in, language and appearance yourself.', keywords: 'name email role change profile' },
      { q: 'How do I turn on two-step sign-in?', a: 'Your name → Account security → Two-step sign-in. Scan the code with an authenticator app, enter the 6-digit code and save your recovery codes somewhere safe. Some organisations require it for everyone.', keywords: 'mfa 2fa authenticator otp' },
      { q: 'How do I change the language?', a: 'Your name → Language (English, हिन्दी, Español). The sign-in page also has a language button at the top. Words not translated yet stay in English.' },
    ],
  },
  {
    id: 'login', title: 'Signing in & passwords', icon: 'key', public: true,
    blurb: 'Sign-in problems, resetting a password and two-step codes.',
    items: [
      { q: 'How do I reset my password?', a: 'On the sign-in page click Forgot password?', steps: ['Enter the email you sign in with and press Send reset link.', 'Open the email and click the link (it works once and expires quickly).', 'Choose a new password: at least 10 characters, not only digits. The strength meter shows how strong it is.', 'Sign in with the new password. You are signed out on every other device.'], keywords: 'forgot password reset link' },
      { q: 'It says "Wrong email or password".', a: 'Check that Caps Lock is off (SampTrek warns you under the password) and that the email is the one your admin invited. For your security SampTrek never says which of the two was wrong. After a few tries, use Forgot password?', keywords: 'incorrect invalid credentials login failed' },
      { q: 'It asks for my organization.', a: 'Your email belongs to more than one SampTrek organisation. Open "Several organizations?" under the password and type the organisation’s short name (slug), which your admin can tell you.', keywords: 'organization slug multiple workspace' },
      { q: 'My organisation uses Google, Microsoft or Zoho sign-in.', a: 'Use the Continue with … button under Sign in. If your organisation turned password sign-in off, that button is the only way in.', keywords: 'sso single sign on google microsoft zoho' },
      { q: 'I lost my phone with the authenticator app.', a: 'At the code step choose Use a recovery code and enter one of the codes you saved. Each works once. If you have none left, ask your admin to reset two-step sign-in for you.', keywords: 'mfa recovery code lost phone' },
      { q: 'It says my account is not active or my session expired.', a: '"Session expired" just means sign in again. "Account is not active" means an admin has turned your account off; ask them in Settings → Team.', keywords: 'inactive expired session' },
    ],
  },
  {
    id: 'notifications', title: 'Notifications', icon: 'bell',
    blurb: 'Alerts, the insights panel and team messages.',
    items: [
      { q: 'How do I manage notifications?', a: 'The bell in the top bar shows alerts that need attention (a stalled project, a quota about to fill, a vendor problem). Opening the bell marks what it shows as read for you; the red number counts only new ones. Open insights panel (or press ]) shows the full list beside the page.', keywords: 'bell alerts insights unread badge' },
      { q: 'Where do messages from my team appear?', a: 'Work → Team chat shows announcements, project rooms and direct messages, with an unread count on the menu. Mentions on a project’s Team tab notify the person you mention.', keywords: 'chat messages mention' },
    ],
  },
  {
    id: 'features', title: 'Using SampTrek', icon: 'folder',
    blurb: 'Projects, vendors, reports and finance in short.',
    items: [
      { q: 'How do I create a project?', a: '+ Create → New project (or Projects & fieldwork → Create project). Choose the client, add markets (country, language, target group), CPI and quotas, add vendors and the client survey link with {uid}, then go live. Won bids from SampBidx can create the project for you.', keywords: 'new project wizard markets' },
      { q: 'How do I add vendors to a project?', a: 'Open the project → Vendors & links → Add vendor. Each vendor gets its own entry link per market, its redirects and, if you want, unique single-use links.', keywords: 'vendor links entry redirects' },
      { q: 'Where are my reports?', a: 'Report in the menu: Overall, Client, Vendor and Conversion reports, each with a date range, currency and Excel or CSV download. Scheduled reports are emailed for you.', keywords: 'report excel download' },
      { q: 'How do I invoice a client and pay vendors?', a: 'Project → Reconcile & invoice to approve completes and create the invoice; then Finance → Invoices to send it and record payment. Finance → Vendor payables tracks what you owe each vendor.', keywords: 'invoice payable finance reconcile' },
    ],
  },
  {
    id: 'troubleshooting', title: 'Troubleshooting', icon: 'wrench', public: true,
    blurb: 'When something does not look or work right.',
    items: [
      { q: 'A page is blank or will not load.', a: 'Refresh the page (Ctrl R or Cmd R). If it still fails, sign out and in again, then try another browser. Check the SampTrek status page at /status to see whether the service is having trouble.', keywords: 'blank white page error loading' },
      { q: 'SampTrek feels slow.', a: 'Lower Appearance & themes → Animation level to Essential and the background scene to Plain; both make older computers faster. Large reports load faster with a shorter date range.', keywords: 'slow performance lag' },
      { q: 'It says it can’t reach SampTrek.', a: 'Your internet connection dropped or a company firewall is blocking SampTrek. Check your connection and try again; if colleagues have the same problem, tell your IT team or check /status.', keywords: 'network offline connection' },
      { q: 'Something looks wrong after an update.', a: 'Do a hard refresh (Ctrl Shift R, or Cmd Shift R on a Mac) to load the newest version. If a colour looks off, Appearance & themes → Reset to defaults.', keywords: 'cache refresh update' },
    ],
  },
  {
    id: 'fieldwork', title: 'Fieldwork questions', icon: 'radar',
    blurb: 'Respondent IDs, links, security checks and finance details.',
    items: FIELDWORK_FAQ,
  },
];

/** Case-insensitive match on question, answer, steps and keywords. */
export function matchFaq(item: FaqItem, q: string) {
  if (!q.trim()) return true;
  const hay = `${item.q} ${item.a} ${(item.steps ?? []).join(' ')} ${item.keywords ?? ''}`.toLowerCase();
  return q.toLowerCase().split(/\s+/).filter(Boolean).every((w) => hay.includes(w));
}
