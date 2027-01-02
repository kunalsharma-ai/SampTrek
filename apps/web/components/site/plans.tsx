'use client';
import { ArrowRight, Check, Minus } from 'lucide-react';
import Link from 'next/link';
import { Fragment, useState } from 'react';
import { money, PERIOD, type PublicPlan, type PublicPlans } from '@/lib/plans';

const number = new Intl.NumberFormat('en-US');

function Price({ plan, every, currency, per }: { plan: PublicPlan; every: string; currency: string; per: string }) {
  if (plan.priceText) return <p className="price"><b>{plan.priceText}</b></p>;
  // A plan without a price for the chosen period shows the one it has, with its own period.
  const inCurrency = plan.prices.filter((p) => p.currency === currency);
  const p = inCurrency.find((x) => x.every === every) ?? inCurrency[0] ?? plan.prices[0];
  if (!p) return <p className="price"><b>Contact us</b><small>for a price</small></p>;
  return <p className="price"><b>{money(p.amount, p.currency)}</b>{p.amount > 0 && <small>{per && `per ${per} `}a {PERIOD[p.every]}, before tax</small>}</p>;
}

/** Any number of plans, in the order of the Master Console, with a comparison of every feature and limit. */
export function Plans({ data, signup }: { data: PublicPlans; signup: boolean }) {
  const { plans, currencies, per } = data;
  const periods = (['month', 'quarter', 'year'] as const).filter((e) => plans.some((p) => !p.priceText && p.prices.some((x) => x.every === e)));
  const [every, setEvery] = useState<string>(periods[0] ?? 'month');
  const [currency, setCurrency] = useState(currencies[0] ?? '');
  const groups = [...new Set(plans[0]?.features.map((f) => f.group ?? 'Features'))];
  return (
    <>
      {(periods.length > 1 || currencies.length > 1) && (
        <div className="plan-pick">
          {periods.length > 1 && <div className="seg" role="group" aria-label="Pay by">{periods.map((e) => <button type="button" key={e} aria-pressed={every === e} onClick={() => setEvery(e)}>{{ month: 'Monthly', quarter: 'Quarterly', year: 'Yearly' }[e]}</button>)}</div>}
          {currencies.length > 1 && <div className="seg" role="group" aria-label="Currency">{currencies.map((c) => <button type="button" key={c} aria-pressed={currency === c} onClick={() => setCurrency(c)}>{c}</button>)}</div>}
        </div>
      )}
      <ul className="plans">
        {plans.map((p) => {
          const bare = !p.priceText && !p.prices.length;
          return (
            <li key={p.key} data-best={p.highlighted}>
              {p.highlighted && <span className="best">Recommended</span>}
              <h2>{p.name}</h2>
              {plans.some((x) => x.text) && <p className="about">{p.text}</p>}
              <Price plan={p} every={every} currency={currency} per={per} />
              {signup && !bare
                ? <Link href={`/register?plan=${encodeURIComponent(p.key)}`} className={p.highlighted ? 'btn sun' : 'btn ink'}>Choose {p.name} <ArrowRight aria-hidden /></Link>
                : <Link href="/support#contact" className={p.highlighted ? 'btn sun' : 'btn ink'}>Contact us <ArrowRight aria-hidden /></Link>}
              {!!p.points.length && <ul className="points">{p.points.map((x) => <li key={x}><Check aria-hidden />{x}</li>)}</ul>}
              <dl>{p.limits.filter((l) => l.value !== null).map((l) => <div key={l.name}><dt>{l.name}</dt><dd>{number.format(l.value!)}{l.unit && ` ${l.unit}`}</dd></div>)}
                {p.limits.some((l) => l.value === null) && <div className="all"><dt>{p.limits.every((l) => l.value === null) ? 'No limits on people, projects or traffic' : 'No limit on everything else'}</dt></div>}</dl>
            </li>
          );
        })}
      </ul>
      {!!plans.length && (
        <div className="plan-table">
          <h2 id="all-title">Everything, <em className="serif">side by side</em>.</h2>
          <div className="scroll" tabIndex={0} role="region" aria-labelledby="all-title">
            <table style={{ minWidth: 240 + plans.length * 130 }}>
              <thead><tr><th scope="col"><span className="sr">Feature</span></th>{plans.map((p) => <th scope="col" key={p.key}>{p.name}</th>)}</tr></thead>
              <tbody>
                <tr className="g"><th scope="rowgroup" colSpan={plans.length + 1}>Limits</th></tr>
                {plans[0].limits.map((l, i) => <tr key={l.name}><th scope="row">{l.name}</th>{plans.map((p) => <td key={p.key}>{p.limits[i].value === null ? 'No limit' : `${number.format(p.limits[i].value!)}${l.unit && ` ${l.unit}`}`}</td>)}</tr>)}
                {groups.map((g) => (
                  <Fragment key={g}>
                    <tr className="g"><th scope="rowgroup" colSpan={plans.length + 1}>{g}</th></tr>
                    {plans[0].features.map((f, i) => (f.group ?? 'Features') === g && (
                      <tr key={i}><th scope="row">{f.name}{f.text && <small>{f.text}</small>}</th>
                        {plans.map((p) => <td key={p.key}>{p.features[i].included ? <Check className="yes" role="img" aria-label="Included" /> : <Minus className="no" role="img" aria-label="Not included" />}</td>)}
                      </tr>
                    ))}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </>
  );
}
