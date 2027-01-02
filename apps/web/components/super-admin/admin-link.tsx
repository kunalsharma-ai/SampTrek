'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ComponentProps } from 'react';
import { useConsole } from '@/components/console/context';

/** A link between Super Admin pages that stays in the Console Admin when the page is shown there (docs/CONSOLE_ADMIN.md).
 * People who only have a console account have no SampTrek workspace, so links out of the console are plain text for them. */
export function AdminLink({ href, ...rest }: Omit<ComponentProps<typeof Link>, 'href'> & { href: string }) {
  const here = usePathname() ?? '';
  const console = useConsole();
  if (console && !console.me.superAdmin && !/^\/(super-admin|console)(\/|$)/.test(href)) return <span>{rest.children}</span>;
  return <Link {...rest} href={/^\/console(\/|$)/.test(here) ? href.replace(/^\/super-admin/, '/console') : href} />;
}
