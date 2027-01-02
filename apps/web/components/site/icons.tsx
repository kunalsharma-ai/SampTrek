import {
  Activity, BarChart3, Bell, Bot, Briefcase, Building2, CalendarDays, Check, Database, Eye, Fingerprint, FlaskConical, FolderKanban, Gauge, Globe2, KeyRound,
  Languages, Layers, Link2, Lock, Map, MessagesSquare, Palette, PieChart, Plus, ReceiptText, Route, ScrollText, Server, ShieldCheck, Smartphone, Sparkles,
  Store, Trophy, Truck, Users, Wallet, Zap, type LucideIcon,
} from 'lucide-react';
import type { IconName } from '@/lib/site-content';

/** The website's icon names (lib/site-content.ts) mapped to lucide icons. */
export const ICON: Record<IconName, LucideIcon> = {
  trophy: Trophy, globe: Globe2, link: Link2, shield: ShieldCheck, flask: FlaskConical, activity: Activity, pie: PieChart, users: Users, chart: BarChart3,
  receipt: ReceiptText, folder: FolderKanban, route: Route, bell: Bell, lock: Lock, sparkles: Sparkles, messages: MessagesSquare, bot: Bot, store: Store,
  key: KeyRound, palette: Palette, database: Database, phone: Smartphone, languages: Languages, layers: Layers, briefcase: Briefcase, gauge: Gauge,
  wallet: Wallet, building: Building2, truck: Truck, fingerprint: Fingerprint, eye: Eye, scroll: ScrollText, server: Server, plus: Plus, check: Check,
  zap: Zap, map: Map, calendar: CalendarDays,
};

export function Icon({ name, className }: { name: IconName; className?: string }) {
  const I = ICON[name];
  return <I className={className} aria-hidden />;
}
