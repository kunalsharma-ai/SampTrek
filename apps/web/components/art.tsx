'use client';
import clsx from 'clsx';
import {
  Bell, BookOpenCheck, Clock3, Database, Gauge, Inbox, KeyRound, LayoutDashboard, LifeBuoy, Link2, Mail, MessagesSquare,
  Palette, PieChart, Radar, ReceiptText, Rocket, ShieldCheck, Trophy, Upload, UserRound, Users, Building2, BarChart3, Settings2, FolderKanban,
  type LucideIcon,
} from 'lucide-react';
import { useRef, type CSSProperties } from 'react';
import { useOnScreen } from '@/components/motion';
import type { SectionId } from '@/lib/sections';

/**
 * SampTrek's animated emblems (docs/EXPERIENCE_REDESIGN.md). Each one is a section icon in a glass core with a
 * spinning colour edge, two orbits with moving satellites, a sonar pulse and rising sparks. It is drawn with
 * CSS and inline SVG only: no images, no 3D library, and every movement is a transform or an opacity change,
 * so it costs almost nothing. Animation level "Essential" or reduced motion stops it.
 */
export type ArtName = SectionId | 'gate' | 'quota' | 'link' | 'survey' | 'rocket' | 'team' | 'bell' | 'time' | 'trophy' | 'database' | 'mail' | 'empty' | 'import';

const ICONS: Record<ArtName, LucideIcon> = {
  dashboard: LayoutDashboard, clients: Building2, vendors: Users, projects: FolderKanban, fieldwork: Radar, reports: BarChart3,
  finance: ReceiptText, workspace: MessagesSquare, help: LifeBuoy, admin: Settings2, appearance: Palette, account: UserRound,
  gate: ShieldCheck, quota: PieChart, link: Link2, survey: BookOpenCheck, rocket: Rocket, team: Users, bell: Bell, time: Clock3,
  trophy: Trophy, database: Database, mail: Mail, empty: Inbox, import: Upload,
};

/** Small differences per emblem (orbit tilt and speed), so two emblems side by side never move in step. */
function seed(name: string) {
  let h = 0;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return h;
}

/** A decorative emblem. `alt` gives it a name for screen readers when it carries meaning. */
export function Art({ name, className, alt = '' }: { name: ArtName; className?: string; alt?: string; eager?: boolean }) {
  const ref = useRef<HTMLSpanElement>(null);
  useOnScreen(ref);
  const Icon = ICONS[name] ?? Gauge;
  const h = seed(name);
  const style = {
    '--tilt': `${-28 + (h % 56)}deg`,
    '--tilt2': `${40 + (h % 50)}deg`,
    '--o1': `${7 + (h % 5)}s`,
    '--o2': `${11 + (h % 7)}s`,
  } as CSSProperties;
  return (
    <span ref={ref} className={clsx('emb', className)} style={style} role={alt ? 'img' : undefined} aria-label={alt || undefined} aria-hidden={alt ? undefined : true}>
      <i className="emb-aura" />
      <i className="emb-sonar" />
      <i className="emb-sonar s2" />
      <i className="emb-orbit o1"><i className="emb-spin"><b /></i></i>
      <i className="emb-orbit o2"><i className="emb-spin"><b /><b className="b2" /></i></i>
      <i className="emb-core">
        <i className="emb-edge" />
        <i className="emb-glass" />
        <Icon className="emb-icon" strokeWidth={1.8} />
      </i>
      <i className="emb-spark k1" /><i className="emb-spark k2" /><i className="emb-spark k3" /><i className="emb-spark k4" />
    </span>
  );
}
