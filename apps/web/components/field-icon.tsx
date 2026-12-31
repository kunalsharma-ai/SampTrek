import type { LucideIcon } from 'lucide-react';
import type { ComponentType } from 'react';
import {
  Activity, AtSign, BadgeCheck, BadgeDollarSign, Ban, Bot, Briefcase, Building, Building2, Cake, Calendar, CalendarDays, CircleCheck, CircleDot, CircleX, Clock3, Coins, Download,
  Eye, FileSpreadsheet, FileText, Filter, Flag, FolderKanban, Globe, GraduationCap, Hash, HeartPulse, Hourglass, IdCard, Image, KeyRound, Languages, Layers, Link2, ListChecks,
  Lock, Mail, Map, MapPin, Mars, MessageSquare, Monitor, Network, NonBinary, PauseCircle, Percent, PencilLine, Phone, Radio, Repeat, ShieldCheck, Smartphone, Tablet, Tag,
  Target, ThumbsDown, ThumbsUp, Timer, Transgender, Truck, Type, UserCog, UserRound, Users, Venus, VenusAndMars, Wallet, Webhook, Zap, TrendingUp, MessagesSquare, ClipboardList,
} from 'lucide-react';

/** Colour family of an icon chip; experience.css gives each a light and a dark look. */
export type Tone = 'violet' | 'sky' | 'emerald' | 'amber' | 'rose' | 'teal' | 'indigo' | 'orange' | 'pink' | 'slate' | 'cyan' | 'lime';

type Rule = [RegExp, LucideIcon, Tone];

/**
 * Picks an icon for a form field from its label, so every field across SampTrek gets a clear visual cue without
 * each form naming one. First match wins; order is specific → general. A Field can still pass `icon` itself, or
 * `icon={null}` for none. Each icon has a colour family so related fields look alike (money amber, people violet…).
 */
const RULES: Rule[] = [
  [/password|secret|token/i, Lock, 'slate'],
  [/\bkey\b|api key|site key/i, KeyRound, 'slate'],
  [/e-?mail/i, Mail, 'sky'],
  [/phone|mobile|whatsapp|calling code/i, Phone, 'emerald'],
  [/gender|\bsex\b/i, VenusAndMars, 'pink'],
  [/birth|\bdob\b|\bage\b/i, Cake, 'pink'],
  [/department|division/i, Network, 'indigo'],
  [/designation|job title|position|\brole\b/i, IdCard, 'indigo'],
  [/employee ?id|staff ?id|badge/i, BadgeCheck, 'indigo'],
  [/salary|wage|wallet|payment method/i, Wallet, 'amber'],
  [/attendance|shift|check-?in/i, Clock3, 'teal'],
  [/education|degree/i, GraduationCap, 'indigo'],
  [/health|medical|condition/i, HeartPulse, 'rose'],
  [/website|domain/i, Globe, 'cyan'],
  [/webhook/i, Webhook, 'cyan'],
  [/\burl\b|link|redirect|callback/i, Link2, 'cyan'],
  [/country|market|nationality/i, Flag, 'rose'],
  [/language|locale/i, Languages, 'teal'],
  [/\bstate\b|province|county/i, Map, 'orange'],
  [/\bcity\b|town/i, Building, 'orange'],
  [/address|location|region|zip|postcode|postal/i, MapPin, 'orange'],
  [/currency|cpi|price|cost|amount|rate|payout|revenue|budget|fee|incentive/i, Coins, 'amber'],
  [/invoice|tax|billing|\bvat\b|gst/i, BadgeDollarSign, 'amber'],
  [/\bloi\b|minutes|duration|interval|every/i, Timer, 'teal'],
  [/time ?zone|until|after|hour|time/i, Clock3, 'teal'],
  [/date|starts|ends|valid|due|deadline|from|^to$|schedule|day/i, Calendar, 'sky'],
  [/\bir\b|%|percent|share|margin|incidence/i, Percent, 'lime'],
  [/target|completes|quota|limit|count|sample size/i, Target, 'emerald'],
  [/vendor|supplier|panel/i, Truck, 'orange'],
  [/client|company|organi[sz]ation|customer|account/i, Building2, 'sky'],
  [/project type|study type|methodology/i, Layers, 'violet'],
  [/manager|sales ?person|owner|assignee|signed by|your name|contact|person|user/i, UserRound, 'violet'],
  [/project|study|survey/i, FolderKanban, 'violet'],
  [/team|members|shared with|who |audience/i, Users, 'violet'],
  [/status|stage|state/i, CircleDot, 'emerald'],
  [/security|risk|fraud|captcha|permission|access/i, ShieldCheck, 'rose'],
  [/device|browser|platform/i, Monitor, 'slate'],
  [/logo|image|picture|photo/i, Image, 'pink'],
  [/file|document|attachment|upload|format|export/i, FileText, 'slate'],
  [/\bid\b|code|prefix|uid|number|variable|reference|\bref\b/i, Hash, 'slate'],
  [/username|handle/i, AtSign, 'sky'],
  [/tags?|category|type|segment|group|kind|industry/i, Tag, 'violet'],
  [/filter|view|sort/i, Filter, 'slate'],
  [/message|note|comment|reason|what happened|reply/i, MessageSquare, 'sky'],
  [/description|details|about|footer|body|subject|question|text|instructions/i, FileText, 'slate'],
  [/steps|checklist|options|answers|choices/i, ListChecks, 'teal'],
  [/frequency|repeat|recurr/i, Repeat, 'teal'],
  [/name|title|label|heading/i, Type, 'violet'],
];

export function fieldIcon(label: string): LucideIcon | null {
  for (const [re, icon] of RULES) if (re.test(label)) return icon;
  return null;
}

/** The colour family for a field label (violet when nothing matches). */
export function fieldTone(label: string): Tone {
  for (const [re, , tone] of RULES) if (re.test(label)) return tone;
  return 'violet';
}

/**
 * Icons for dropdown options and answer choices, by what the option says ("Male", "Mobile", "Live",
 * "Excel (.xlsx)"…). Only clear meanings get an icon; anything else gets a coloured dot (see
 * optionTone), so lists still look tidy without guessing.
 */
const OPTION_RULES: Rule[] = [
  [/^(male|man|men|boy)s?$/i, Mars, 'sky'],
  [/^(female|woman|women|girl)s?$/i, Venus, 'pink'],
  [/non-?binary|gender ?fluid|genderqueer/i, NonBinary, 'violet'],
  [/^trans/i, Transgender, 'violet'],
  [/prefer not|rather not|not to say|decline/i, Ban, 'slate'],
  [/^(other|others|something else)$/i, CircleDot, 'slate'],
  [/^(yes|on|true|enabled?|allow(ed)?)$/i, CircleCheck, 'emerald'],
  [/^(no|off|false|disabled?|never|nothing|none|switched off)$/i, CircleX, 'slate'],
  [/desktop|computer|laptop|windows|mac\b|linux/i, Monitor, 'indigo'],
  [/mobile|phone|android|ios|iphone/i, Smartphone, 'emerald'],
  [/tablet|ipad/i, Tablet, 'teal'],
  [/^live$|^active$|running|approved|^used$/i, Radio, 'emerald'],
  [/on hold|paused?|pending|waiting|in progress/i, PauseCircle, 'amber'],
  [/closed|cancel|rejected|revoked|expired|inactive|unused|stop/i, CircleX, 'rose'],
  [/^ad-?hoc$/i, Zap, 'amber'],
  [/tracker|wave/i, Repeat, 'teal'],
  [/longitudinal|panel study|diary/i, TrendingUp, 'indigo'],
  [/qualitative|interview|focus group/i, MessagesSquare, 'pink'],
  [/quantitative|survey/i, ClipboardList, 'sky'],
  [/draft|blank/i, PencilLine, 'slate'],
  [/excel|xlsx|csv|sheet/i, FileSpreadsheet, 'emerald'],
  [/word|docx|pdf|html|json|txt/i, FileText, 'sky'],
  [/download|export/i, Download, 'sky'],
  [/every (day|week|month)|daily|weekly|monthly|yearly|\d+ (day|month|year)s?|in \d+/i, CalendarDays, 'sky'],
  [/minutes?|hours?|seconds?/i, Hourglass, 'teal'],
  [/admin|owner/i, ShieldCheck, 'rose'],
  [/project manager|manager/i, UserCog, 'violet'],
  [/viewer|read[- ]only|watch/i, Eye, 'slate'],
  [/sales/i, BadgeDollarSign, 'amber'],
  [/\bapi\b|automat|bot/i, Bot, 'cyan'],
  [/vendor|panel|supplier/i, Truck, 'orange'],
  [/client|company/i, Building2, 'sky'],
  [/project|study/i, FolderKanban, 'violet'],
  [/countr|market/i, Globe, 'rose'],
  [/categor|audience|segment/i, Layers, 'violet'],
  [/question|change request/i, MessageSquare, 'sky'],
  [/student|education/i, GraduationCap, 'indigo'],
  [/employ|work|job|business|b2b/i, Briefcase, 'indigo'],
  [/health|patient|doctor|hcp|caregiver/i, HeartPulse, 'rose'],
  [/quality|fraud|security/i, ShieldCheck, 'rose'],
  [/good|like|agree|satisf/i, ThumbsUp, 'emerald'],
  [/bad|dislike|disagree/i, ThumbsDown, 'rose'],
  [/all|any|every/i, ListChecks, 'teal'],
  [/activity|monitor/i, Activity, 'teal'],
];

export function optionIcon(label: string): LucideIcon | null {
  const t = label.replace(/[\u{1F1E6}-\u{1F1FF}]/gu, '').trim();
  for (const [re, icon] of OPTION_RULES) if (re.test(t)) return icon;
  return null;
}

const TONES: Tone[] = ['violet', 'sky', 'emerald', 'amber', 'rose', 'teal', 'indigo', 'orange', 'pink', 'cyan', 'lime'];

/** The colour family for an option: its rule's, else a steady colour from its text. */
export function optionTone(label: string): Tone {
  const t = label.trim();
  for (const [re, , tone] of OPTION_RULES) if (re.test(t)) return tone;
  let h = 0;
  for (const ch of t.toLowerCase()) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return TONES[h % TONES.length];
}

/** The coloured icon chip in front of a field label; nothing when the label has no clear icon. */
export function FieldIcon({ label, icon }: { label: string; icon?: LucideIcon | ComponentType<{ className?: string }> | null }) {
  const Icon = icon === undefined ? fieldIcon(label) : icon;
  if (!Icon) return null;
  return <span className="field-ico" data-tone={fieldTone(label)} aria-hidden><Icon className="h-3.5 w-3.5" /></span>;
}

/** The icon chip in front of an option (dropdowns, answer choices): its icon, or a coloured dot. */
export function OptionIcon({ label, className }: { label: string; className?: string }) {
  const flagged = /^\s*([\u{1F1E6}-\u{1F1FF}]{2})/u.exec(label);
  if (flagged) return <span className={`opt-flag flag ${className ?? ''}`} aria-hidden>{flagged[1]}</span>;
  if (/^(choose|pick|select)\b.*…$|^…$|^—$/i.test(label.trim())) return <span className={`opt-ico opt-none ${className ?? ''}`} aria-hidden />;
  const Icon = optionIcon(label);
  return (
    <span className={`opt-ico ${className ?? ''}`} data-tone={optionTone(label)} aria-hidden>
      {Icon ? <Icon className="h-3.5 w-3.5" /> : <span className="opt-dot" />}
    </span>
  );
}

/** An option icon only when the option has a clear meaning (Male, Mobile, Yes…); nothing otherwise. */
export function ClearOptionIcon({ label, className }: { label: string; className?: string }) {
  return optionIcon(label) ? <OptionIcon label={label} className={className} /> : null;
}
