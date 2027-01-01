'use client';
import { AuthCard, AuthShell } from '@/components/auth-shell';
import { BrandLogo, useBrandedPage } from '@/components/brand-mark';
import { ArrowLeft, Clock, CloudOff, ShieldAlert, UserX } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';

/**
 * Why opening SampTrek from SampConnect's "My applications" did not sign in (docs/SAMPCONNECT_OPEN.md).
 * The API sends only the reason word (?r=); nothing secret is ever in this address.
 */
const MESSAGES = {
  expired: { icon: Clock, title: 'This link has expired', text: 'This link has expired. Go back to SampConnect and click the app again.' },
  inactive: { icon: UserX, title: 'Account not active', text: 'Your account here is not active. Ask your admin.' },
  not_found: { icon: UserX, title: 'Account not found', text: 'We couldn’t find your account here. Ask your admin to add you.' },
  unreachable: { icon: CloudOff, title: 'Couldn’t check your sign-in', text: 'Couldn’t check your sign-in. Try again, or sign in here.' },
  own_login: { icon: ShieldAlert, title: 'Sign in here', text: 'This account signs in on the sign-in page, not from SampConnect.' },
  busy: { icon: Clock, title: 'Too many tries', text: 'Too many tries. Wait a minute, then go back to SampConnect and click the app again.' },
} as const;
type Reason = keyof typeof MESSAGES;

export default function SampConnectOpenMessagePage() {
  const brand = useBrandedPage();
  const [reason, setReason] = useState<Reason>('expired');
  useEffect(() => {
    const r = new URLSearchParams(window.location.search).get('r');
    if (r && r in MESSAGES) setReason(r as Reason);
  }, []);
  const m = MESSAGES[reason];
  const Icon = m.icon;
  return (
    <AuthShell variant="reset">
      <AuthCard className="space-y-4">
        <div>
          {brand && <BrandLogo brand={brand} />}
          <div className="mt-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-warn/10 text-warn"><Icon className="h-6 w-6" aria-hidden /></div>
          <h1 className="mt-3 text-2xl font-bold tracking-tight">{m.title}</h1>
          <p className="mt-2 text-base text-muted" role="status" data-testid="sampconnect-open-message">{m.text}</p>
        </div>
        <Link href="/login" className="btn-primary shine-btn flex h-11 w-full items-center justify-center gap-1.5"><ArrowLeft className="h-4 w-4" aria-hidden />Go to sign in</Link>
      </AuthCard>
    </AuthShell>
  );
}
