import type { LucideIcon } from 'lucide-react';
import {
  AtSign, BadgeDollarSign, Building2, Calendar, CircleDot, Clock3, Coins, FileText, Flag, Globe, Hash, KeyRound, Languages, Link2, ListChecks, Lock, Mail, MapPin, MessageSquare,
  Percent, Phone, ShieldCheck, Tag, Target, Truck, Type, UserRound, Users,
} from 'lucide-react';

/**
 * Picks an icon for a form field from its label, so every field across SampTrek gets a clear visual cue without
 * each form naming one. First match wins; order is specific → general. A Field can still pass `icon` itself, or
 * `icon={null}` for none.
 */
const RULES: [RegExp, LucideIcon][] = [
  [/password|secret|token/i, Lock],
  [/\bkey\b|api key|site key/i, KeyRound],
  [/e-?mail/i, Mail],
  [/phone|mobile|whatsapp/i, Phone],
  [/website|domain/i, Globe],
  [/\burl\b|link|redirect|callback|webhook/i, Link2],
  [/country|market/i, Flag],
  [/language/i, Languages],
  [/address|city|location|region/i, MapPin],
  [/currency|cpi|price|cost|amount|rate|payout|revenue|budget|fee/i, Coins],
  [/invoice|tax|billing/i, BadgeDollarSign],
  [/\bloi\b|minutes|time ?zone|duration|until|after/i, Clock3],
  [/date|starts|ends|valid|due|deadline|from|^to$/i, Calendar],
  [/\bir\b|%|percent|share|margin/i, Percent],
  [/target|completes|quota|limit|count/i, Target],
  [/vendor|supplier|panel/i, Truck],
  [/client|company|organi[sz]ation|customer/i, Building2],
  [/manager|sales ?person|owner|assignee|signed by|your name|contact|person/i, UserRound],
  [/team|members|shared with|who /i, Users],
  [/status|state|stage/i, CircleDot],
  [/security|risk|fraud|captcha/i, ShieldCheck],
  [/\bid\b|code|prefix|uid|number|variable/i, Hash],
  [/username|handle/i, AtSign],
  [/tags?|category|type|segment|group/i, Tag],
  [/message|note|comment|reason|what happened/i, MessageSquare],
  [/description|details|about|footer|body|subject|question|text/i, FileText],
  [/steps|checklist|options|answers/i, ListChecks],
  [/name|title|label/i, Type],
];

export function fieldIcon(label: string): LucideIcon | null {
  for (const [re, icon] of RULES) if (re.test(label)) return icon;
  return null;
}
