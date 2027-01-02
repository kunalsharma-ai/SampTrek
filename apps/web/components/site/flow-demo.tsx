'use client';
import { Check, CircleDot } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { prefersStill } from '@/components/motion';

const STAGES = ['Draft', 'Test', 'Live', 'Closed', 'Invoiced'];
const TASKS = [
  { t: 'Check survey links in the QA studio', at: 1 },
  { t: 'Switch on gate survey and captcha', at: 1 },
  { t: 'Soft launch: 10% of the target', at: 2 },
  { t: 'Move completes to the vendor that converts', at: 2 },
  { t: 'Upload the client’s accepted ID list', at: 3 },
  { t: 'Send the invoice from approved completes', at: 4 },
];

/**
 * "How a project moves": an illustration (clearly labelled, no real data) of a project travelling through the
 * SampTrek statuses while its task cards tick off. Plays by itself when on screen; every stage and task can be clicked.
 */
export function FlowDemo() {
  const [stage, setStage] = useState(0);
  const [held, setHeld] = useState(false);
  const [done, setDone] = useState<Record<number, boolean>>({});
  const [onScreen, setOnScreen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || !('IntersectionObserver' in window)) return;
    const io = new IntersectionObserver(([e]) => setOnScreen(e.isIntersecting), { threshold: 0.3 });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  useEffect(() => {
    if (held || !onScreen || prefersStill()) return;
    const t = setInterval(() => setStage((s) => (s + 1) % STAGES.length), 2600);
    return () => clearInterval(t);
  }, [held, onScreen]);
  const pct = (stage / (STAGES.length - 1)) * 100;
  const isDone = (i: number) => done[i] ?? TASKS[i].at <= stage;
  return (
    <div className="flow" ref={ref}>
      <div className="flow-card">
        <div className="fc-top">
          <span className="mono">PRX10002 · Illustration</span>
          <span className="pill" data-s={stage}>{STAGES[stage]}</span>
        </div>
        <b className="fc-name">Brand Health Tracker · 4 markets</b>
        <ol className="rail" aria-label="Project statuses">
          <span className="fill" style={{ '--w': `${pct}%` } as React.CSSProperties} aria-hidden />
          {STAGES.map((s, i) => (
            <li key={s}>
              <button type="button" onClick={() => { setHeld(true); setStage(i); }} data-on={i <= stage} aria-current={i === stage ? 'step' : undefined}>
                <span className="dot" aria-hidden>{i < stage ? <Check /> : <CircleDot />}</span><span>{s}</span>
              </button>
            </li>
          ))}
        </ol>
        <div className="fc-bars" aria-hidden>
          {['Germany', 'United Kingdom', 'United States', 'India'].map((m, i) => (
            <div key={m}><span>{m}</span><i><em style={{ width: `${Math.min(100, Math.max(0, (stage - 1) * 38 + (i % 2 ? 14 : 24)))}%` }} /></i></div>
          ))}
        </div>
      </div>
      <ul className="flow-tasks" aria-label="Tasks on this project">
        {TASKS.map((t, i) => (
          <li key={t.t} data-done={isDone(i)} style={{ '--d': i } as React.CSSProperties}>
            <button type="button" onClick={() => { setHeld(true); setDone({ ...done, [i]: !isDone(i) }); }} aria-pressed={isDone(i)}>
              <span className="box" aria-hidden><Check /></span>
              <span className="tt">{t.t}</span>
              <span className="when mono">{STAGES[t.at]}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
