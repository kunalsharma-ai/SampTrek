'use client';
import clsx from 'clsx';
import { Check, ChevronDown, Search } from 'lucide-react';
import {
  Children, ChangeEvent, forwardRef, Fragment, isValidElement, KeyboardEvent, ReactElement, ReactNode, SelectHTMLAttributes, useCallback, useEffect, useId, useImperativeHandle,
  useLayoutEffect, useMemo, useRef, useState,
} from 'react';
import { createPortal } from 'react-dom';
import { OptionIcon } from '@/components/field-icon';

interface Opt { value: string; label: string; disabled: boolean; group?: string }

/** Text of an <option>'s children ("{flag(c)} {c.name}" → "🇮🇳 India"). */
function textOf(node: ReactNode): string {
  if (node === null || node === undefined || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join('');
  if (isValidElement(node)) return textOf((node.props as { children?: ReactNode }).children);
  return '';
}

/** Reads <option> and <optgroup> children (also inside fragments, arrays and conditionals). */
function readOptions(children: ReactNode, group?: string, out: Opt[] = []): Opt[] {
  Children.forEach(children, (child) => {
    if (!isValidElement(child)) return;
    const el = child as ReactElement<{ value?: string | number; children?: ReactNode; disabled?: boolean; label?: string; hidden?: boolean }>;
    if (el.type === Fragment) readOptions(el.props.children, group, out);
    else if (el.type === 'optgroup') readOptions(el.props.children, el.props.label, out);
    else if (el.type === 'option' && !el.props.hidden) {
      const label = textOf(el.props.children);
      out.push({ value: el.props.value !== undefined ? String(el.props.value) : label, label, disabled: !!el.props.disabled, group });
    }
  });
  return out;
}

const SEARCH_FROM = 9;
/** "🇮🇳 India (+91)" → "India (+91)": the flag is shown as the option's icon. */
const FLAG_AT_START = /^\s*[\u{1F1E6}-\u{1F1FF}]{2}\s*/u;
const shownText = (label: string) => label.replace(FLAG_AT_START, '');

/**
 * Drop-in replacement for a native <select> with the same props and children: each option gets
 * its icon (or flag), long lists get a search box, and the list opens with a short animation in a
 * layer above everything (never clipped by tables or dialogs). A hidden native select keeps form
 * submission, `required`, refs and onChange(e.target.value) working as before. Multiple / sized
 * selects stay native.
 */
export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement> & { plain?: boolean; renderValue?: (label: string, value: string) => ReactNode }>(function Select(props, ref) {
  const { children, className, value, defaultValue, onChange, disabled, multiple, size, plain, style, title, id, onFocus, onBlur, renderValue, ...rest } = props;
  const native = useRef<HTMLSelectElement>(null);
  useImperativeHandle(ref, () => native.current as HTMLSelectElement);
  const options = useMemo(() => readOptions(children), [children]);
  const controlled = value !== undefined;
  const [own, setOwn] = useState<string>(() => String(defaultValue ?? options.find((o) => !o.disabled)?.value ?? ''));
  const current = controlled ? String(value ?? '') : own;
  const picked = options.find((o) => o.value === current);
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [active, setActive] = useState(0);
  const [pos, setPos] = useState<{ left: number; top: number; width: number; up: boolean; max: number } | null>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const typed = useRef({ text: '', at: 0 });
  const listId = useId();

  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    return t ? options.filter((o) => `${o.label} ${o.value}`.toLowerCase().includes(t)) : options;
  }, [options, q]);

  const place = useCallback(() => {
    const r = btn.current?.getBoundingClientRect();
    if (!r) return;
    const below = window.innerHeight - r.bottom - 12;
    const above = r.top - 12;
    const up = below < 220 && above > below;
    setPos({ left: Math.max(8, Math.min(r.left, window.innerWidth - Math.max(r.width, 200) - 8)), top: up ? r.top - 4 : r.bottom + 4, width: Math.max(r.width, 200), up, max: Math.min(320, Math.max(140, up ? above : below)) });
  }, []);

  useLayoutEffect(() => {
    if (!open) return;
    place();
    const idx = Math.max(0, shown.findIndex((o) => o.value === current));
    setActive(idx);
    const onMove = (e: Event) => { if (list.current && e.target instanceof Node && list.current.contains(e.target)) return; place(); };
    window.addEventListener('resize', place);
    window.addEventListener('scroll', onMove, true);
    return () => { window.removeEventListener('resize', place); window.removeEventListener('scroll', onMove, true); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => {
      const t = e.target as Node;
      if (btn.current?.contains(t) || list.current?.contains(t)) return;
      setOpen(false);
    };
    document.addEventListener('mousedown', away);
    if (options.length >= SEARCH_FROM) setTimeout(() => search.current?.focus(), 0);
    return () => document.removeEventListener('mousedown', away);
  }, [open, options.length]);

  useEffect(() => {
    if (!open) return;
    list.current?.querySelector<HTMLElement>(`[data-i="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [active, open]);

  const choose = (o: Opt) => {
    if (o.disabled) return;
    setOpen(false);
    setQ('');
    btn.current?.focus();
    if (o.value === current) return;
    if (!controlled) setOwn(o.value);
    const el = native.current;
    if (el) {
      el.value = o.value;
      onChange?.({ target: el, currentTarget: el, nativeEvent: new Event('change'), type: 'change', bubbles: true, preventDefault() {}, stopPropagation() {}, persist() {} } as unknown as ChangeEvent<HTMLSelectElement>);
    }
  };

  const move = (d: number) => {
    if (!shown.length) return;
    let i = active;
    for (let n = 0; n < shown.length; n++) {
      i = (i + d + shown.length) % shown.length;
      if (!shown[i].disabled) break;
    }
    setActive(i);
  };

  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!open) { setOpen(true); return; }
      move(e.key === 'ArrowDown' ? 1 : -1);
    } else if (e.key === 'Home' && open) { e.preventDefault(); setActive(0); }
    else if (e.key === 'End' && open) { e.preventDefault(); setActive(shown.length - 1); }
    else if (e.key === 'Enter' || (e.key === ' ' && !(e.target instanceof HTMLInputElement))) {
      e.preventDefault();
      if (!open) setOpen(true);
      else if (shown[active]) choose(shown[active]);
    } else if (e.key === 'Escape' && open) { e.preventDefault(); e.stopPropagation(); setOpen(false); btn.current?.focus(); }
    else if (e.key === 'Tab') setOpen(false);
    else if (!open && e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      // Type to jump, like a native select.
      const now = Date.now();
      typed.current = { text: (now - typed.current.at < 700 ? typed.current.text : '') + e.key.toLowerCase(), at: now };
      const hit = options.find((o) => !o.disabled && o.label.toLowerCase().replace(/[^\p{L}\p{N} ]/gu, '').trim().startsWith(typed.current.text));
      if (hit) choose(hit);
    }
  };

  if (multiple || (size && size > 1) || plain) {
    return <select ref={native} className={className} value={value} defaultValue={defaultValue} onChange={onChange} disabled={disabled} multiple={multiple} size={size} style={style} title={title} id={id} onFocus={onFocus} onBlur={onBlur} {...rest}>{children}</select>;
  }

  let lastGroup: string | undefined;
  return (
    <>
      <button
        ref={btn}
        type="button"
        id={id}
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-label={rest['aria-label']}
        aria-invalid={rest['aria-invalid']}
        aria-describedby={rest['aria-describedby']}
        disabled={disabled}
        title={title ?? picked?.label}
        style={style}
        className={clsx(className ?? 'input', 'sel-btn', open && 'sel-open')}
        onClick={() => setOpen((o) => !o)}
        onKeyDown={onKey}
        onFocus={onFocus as never}
        onBlur={onBlur as never}
      >
        {renderValue && picked ? renderValue(picked.label, picked.value) : (
          <>
            {picked && <OptionIcon label={picked.label} />}
            <span className={clsx('sel-text', !picked && 'text-muted')}>{shownText(picked?.label ?? options[0]?.label ?? '')}</span>
          </>
        )}
        <ChevronDown className="sel-chev" aria-hidden />
      </button>
      <select ref={native} tabIndex={-1} aria-hidden className="sel-native" value={controlled ? (value ?? '') : own} onChange={() => undefined} disabled={disabled} {...rest}>{children}</select>
      {open && pos && typeof document !== 'undefined' && createPortal(
        <div
          ref={list}
          className={clsx('sel-pop', pos.up && 'sel-up')}
          style={{ left: pos.left, top: pos.up ? undefined : pos.top, bottom: pos.up ? window.innerHeight - pos.top : undefined, minWidth: pos.width, maxWidth: Math.max(pos.width, 420) }}
          onKeyDown={onKey}
        >
          {options.length >= SEARCH_FROM && (
            <div className="sel-search">
              <Search className="h-3.5 w-3.5 text-muted" aria-hidden />
              <input ref={search} value={q} onChange={(e) => { setQ(e.target.value); setActive(0); }} placeholder="Search…" aria-label="Search options" aria-controls={listId} />
            </div>
          )}
          <div role="listbox" id={listId} className="sel-list" style={{ maxHeight: pos.max }} aria-activedescendant={shown[active] ? `${listId}-${active}` : undefined}>
            {shown.length === 0 && <div className="px-3 py-2 text-sm text-muted">No matches</div>}
            {shown.map((o, i) => {
              const head = o.group && o.group !== lastGroup ? o.group : null;
              lastGroup = o.group;
              return (
                <Fragment key={`${o.group ?? ''}:${o.value}:${i}`}>
                  {head && <div className="sel-group">{head}</div>}
                  <div
                    id={`${listId}-${i}`}
                    data-i={i}
                    role="option"
                    aria-selected={o.value === current}
                    aria-disabled={o.disabled || undefined}
                    className={clsx('sel-opt', i === active && 'sel-active', o.value === current && 'sel-picked', o.disabled && 'sel-disabled')}
                    onMouseEnter={() => setActive(i)}
                    onMouseDown={(e) => { e.preventDefault(); choose(o); }}
                  >
                    <OptionIcon label={o.label} />
                    <span className="min-w-0 flex-1 truncate">{shownText(o.label)}</span>
                    {o.value === current && <Check className="h-4 w-4 shrink-0 text-brand" aria-hidden />}
                  </div>
                </Fragment>
              );
            })}
          </div>
        </div>,
        document.body,
      )}
    </>
  );
});
