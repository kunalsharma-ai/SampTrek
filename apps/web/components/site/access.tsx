'use client';
import { Check, X } from 'lucide-react';
import { useState } from 'react';
import { ACCESS } from '@/lib/site-content';

/** Access-control demonstration: pick a role and see what the server lets that person open. */
export function AccessDemo() {
  const [i, setI] = useState(0);
  const a = ACCESS[i];
  return (
    <div className="access">
      <div className="roles" role="tablist" aria-label="Roles">
        {ACCESS.map((x, n) => <button key={x.role} type="button" role="tab" aria-selected={n === i} onClick={() => setI(n)}>{x.role}</button>)}
      </div>
      <div className="acc-card" role="tabpanel" aria-live="polite">
        <div key={a.role} className="acc-in">
          <span className="mono">Signed in as</span>
          <b>{a.role}</b>
          <p>{a.who}</p>
          <ul>
            {a.can.map((c) => <li key={c} data-ok="true"><Check aria-hidden />{c}</li>)}
            {a.cannot.map((c) => <li key={c} data-ok="false"><X aria-hidden />{c}</li>)}
          </ul>
          <span className="server mono">Checked on the server on every request</span>
        </div>
      </div>
    </div>
  );
}
