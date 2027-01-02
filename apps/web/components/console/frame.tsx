import type { ReactNode } from 'react';
import { Headset, Layers, ShieldCheck } from 'lucide-react';
import { BrandIcon } from '@/components/brand-mark';

const POINTS = [
  { icon: Layers, text: 'Clients, plans, features and billing in one place' },
  { icon: Headset, text: 'Support tickets and website enquiries, answered from here' },
  { icon: ShieldCheck, text: 'Each person sees only what you allow, and every change is recorded' },
];

/** The pages before signing in to the Console Admin. */
export function ConsoleFrame({ children }: { children: ReactNode }) {
  return (
    <div className="grid min-h-screen lg:grid-cols-[1.1fr_1fr]">
      <div className="con-side relative hidden flex-col justify-between overflow-hidden p-12 lg:flex">
        <div className="flex items-center gap-3"><BrandIcon brand={{ appName: 'SampTrek', iconUrl: null }} className="h-11 w-11" /><div><div className="text-lg font-bold leading-tight text-white" translate="no">SampTrek</div><span className="con-pill inline-block rounded-full px-2 text-[10px] font-bold uppercase tracking-wider">Console Admin</span></div></div>
        <div className="max-w-md">
          <p className="text-4xl font-bold leading-tight tracking-tight text-white">Run all of SampTrek from one place.</p>
          <ul className="mt-8 space-y-4">
            {POINTS.map((p) => <li key={p.text} className="flex items-center gap-3 text-[15px]"><span className="con-ic h-10 w-10 shrink-0 bg-white/10"><p.icon className="h-5 w-5" aria-hidden /></span>{p.text}</li>)}
          </ul>
        </div>
        <p className="con-group text-sm">For the team that runs SampTrek</p>
      </div>
      <main className="grid place-items-center p-6"><div className="w-full max-w-sm">
        <div className="mb-8 flex items-center gap-2.5 lg:hidden"><BrandIcon brand={{ appName: 'SampTrek', iconUrl: null }} className="h-9 w-9" /><span className="font-bold" translate="no">SampTrek</span><span className="con-pill rounded-full px-2 text-[10px] font-bold uppercase tracking-wider">Console Admin</span></div>
        {children}
      </div></main>
    </div>
  );
}
