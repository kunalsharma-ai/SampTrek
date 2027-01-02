'use client';
import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';
import { Backdrop } from '@/components/backdrop';
import { useBrandedPage } from '@/components/brand-mark';
import { LanguageMenu } from '@/components/i18n';
import { ThemeMenu } from '@/components/shell/theme-menu';
import { SupportCenter } from '@/components/support-center';
import { PRODUCT_ASSETS } from '@/lib/branding';

/** Public Help & Support (no sign-in needed): the FAQ library, sign-in help, contact and status. */
export default function SupportPage() {
  const brand = useBrandedPage();
  const custom = !!brand && !brand.default && !!brand.custom;
  const name = brand?.appName ?? 'SampTrek';
  return (
    <div className="relative min-h-screen">
      <Backdrop kind="aurora" />
      <header className="glass sticky top-0 z-20 border-b border-line">
        <div className="mx-auto flex h-16 max-w-6xl items-center gap-3 px-4 sm:px-6">
          <Link href="/login" className="flex min-w-0 items-center gap-2">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {!custom && <img src={PRODUCT_ASSETS.icon} alt="" className="h-9 w-9" />}
            <span className="truncate text-lg font-bold tracking-tight">{name}</span>
            <span className="hidden text-sm text-muted sm:inline">Help &amp; Support</span>
          </Link>
          <div className="ml-auto flex items-center gap-1">
            <ThemeMenu showStudio={false} />
            <LanguageMenu />
            <Link href="/login" className="btn-primary ml-1"><ArrowLeft className="h-4 w-4" aria-hidden /> Sign in</Link>
          </div>
        </div>
      </header>
      <main className="page-in mx-auto max-w-6xl px-4 py-8 sm:px-6">
        <SupportCenter supportEmail={brand && 'supportEmail' in brand ? (brand as { supportEmail?: string | null }).supportEmail : null} signedIn={false} appName={name} contactForm={!!brand && !custom} />
      </main>
    </div>
  );
}
