'use client';
/* eslint-disable @next/next/no-img-element */
import { ArrowRight, LockKeyhole } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { CAPABILITIES, SHOT } from '@/lib/site-content';
import { Icon } from './icons';

/**
 * Capability explorer: pick a capability on the left; the right side answers what it does, how it works, the problem
 * it solves, the time it saves and why it beats the usual way, with its real screen. All text is in the page.
 */
export function Capabilities({ alts }: { alts: Record<string, string> }) {
  const [i, setI] = useState(0);
  const c = CAPABILITIES[i];
  return (
    <div className="caps">
      <div className="caps-list" role="tablist" aria-label="Capabilities" aria-orientation="vertical">
        {CAPABILITIES.map((x, n) => (
          <button key={x.key} type="button" role="tab" id={`cap-${x.key}`} aria-selected={n === i} aria-controls="cap-panel" onClick={() => setI(n)}>
            <Icon name={x.icon} /><span>{x.name}</span>
          </button>
        ))}
      </div>
      <div className="caps-panel" role="tabpanel" id="cap-panel" aria-labelledby={`cap-${c.key}`}>
        <div key={c.key} className="caps-in">
          <h3>{c.name}</h3>
          <dl>
            <div><dt>What it does</dt><dd>{c.what}</dd></div>
            <div><dt>How it works</dt><dd>{c.how}</dd></div>
            <div><dt>Problem it solves</dt><dd>{c.problem}</dd></div>
            <div><dt>Time it saves</dt><dd>{c.productivity}</dd></div>
            <div className="wide"><dt>Why it beats the usual way</dt><dd>{c.better}</dd></div>
          </dl>
          <div className="frame">
            <div className="top" aria-hidden><span className="dots"><i /><i /><i /></span><span className="url"><LockKeyhole />samptrek.sampledge.com</span></div>
            <div className="pic"><img src={SHOT[c.shot].src} alt={alts[c.shot] ?? SHOT[c.shot].alt} width={1920} height={1200} loading="lazy" decoding="async" /></div>
          </div>
          {c.href && <Link href={c.href} className="txtlink">More about {c.name.toLowerCase()} <ArrowRight aria-hidden /></Link>}
        </div>
      </div>
    </div>
  );
}
