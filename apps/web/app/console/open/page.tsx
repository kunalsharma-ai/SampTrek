'use client';
import { useEffect, useRef, useState } from 'react';
import { ConsoleFrame } from '@/components/console/frame';
import { ErrorBox } from '@/components/ui';
import { LogoLoader } from '@/components/logo-loader';
import { post } from '@/lib/api';

/** Where "Open SampTrek console" of the Master Samp Console leads: it arrives with a one-time code after the #, so there is no second sign-in. */
export default function ConsoleOpen() {
  const [error, setError] = useState<unknown>(null);
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return; // the code works once
    started.current = true;
    const code = window.location.hash.slice(1);
    window.history.replaceState(null, '', window.location.pathname);
    if (!code) { setError(new Error('This address has no code in it. Open the console again from the Master Console.')); return; }
    post('/console/open', { code }).then(() => window.location.replace('/console')).catch(setError);
  }, []);
  if (!error) return <div className="grid min-h-screen place-items-center"><LogoLoader label="Opening the Console Admin" /></div>;
  return <ConsoleFrame><h1 className="mb-4 text-2xl font-bold tracking-tight">The console did not open</h1><ErrorBox error={error} /></ConsoleFrame>;
}
