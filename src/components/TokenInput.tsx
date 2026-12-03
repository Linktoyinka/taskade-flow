'use client';

import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { segments, varName, type Var } from '@/domain/vars';
import { Icon } from './Icon';
import s from './TokenInput.module.css';

interface Props {
  id: string;
  value: string;
  onChange: (value: string) => void;
  /** Data this field may use. */
  vars: Var[];
  /** Names for refs outside `vars`, so a broken chip still reads clearly. */
  nameOf: (ref: string) => string;
  multiline?: boolean;
  placeholder?: string;
  labelledBy: string;
  describedBy?: string;
  invalid?: boolean;
}

interface Menu {
  query: string;
  /** Where the typed "@query" sits, so it can be replaced by the chip. */
  node: Text | null;
  end: number;
}

function chip(ref: string, name: string, inScope: boolean): HTMLSpanElement {
  const el = document.createElement('span');
  el.className = inScope ? s.chip! : `${s.chip} ${s.out}`;
  el.contentEditable = 'false';
  el.dataset.ref = ref;
  el.textContent = `@${name}`;
  return el;
}

function serialize(node: Node, multiline: boolean): string {
  let out = '';
  node.childNodes.forEach((n, i) => {
    if (n.nodeType === Node.TEXT_NODE) {
      out += (n.nodeValue ?? '').replace(/ /g, ' ').replace(/​/g, '');
    } else if (n instanceof HTMLElement) {
      if (n.dataset.ref) out += `{{${n.dataset.ref}}}`;
      else if (n.tagName === 'BR') out += multiline ? '\n' : ' ';
      else {
        // Browsers wrap new lines in <div>s inside contenteditable.
        if (multiline && i > 0 && n.tagName === 'DIV') out += '\n';
        out += serialize(n, multiline);
      }
    }
  });
  return out;
}

export function TokenInput(p: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const emitted = useRef<string | null>(null);
  const [menu, setMenu] = useState<Menu | null>(null);
  const [active, setActive] = useState(0);
  const scope = useMemo(() => new Set(p.vars.map((v) => v.ref)), [p.vars]);
  const listId = `${p.id}-vars`;

  // Rebuild the DOM only when the value changes from outside (undo, another field, load).
  const { value, nameOf } = p;
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || value === emitted.current) return;
    el.replaceChildren();
    for (const seg of segments(value)) {
      if ('ref' in seg) {
        el.append(chip(seg.ref, nameOf(seg.ref), scope.has(seg.ref)));
      } else {
        seg.text.split('\n').forEach((line, i) => {
          if (i > 0) el.append(document.createElement('br'));
          if (line) el.append(document.createTextNode(line));
        });
      }
    }
    emitted.current = value;
  }, [value, nameOf, scope]);

  // Chips change colour when a step moves and their data leaves or enters scope.
  useLayoutEffect(() => {
    ref.current?.querySelectorAll<HTMLElement>('[data-ref]').forEach((c) => {
      c.classList.toggle(s.out!, !scope.has(c.dataset.ref ?? ''));
    });
  }, [scope]);

  const emit = () => {
    const el = ref.current;
    if (!el) return;
    const v = serialize(el, !!p.multiline);
    el.dataset.empty = v.length === 0 ? 'true' : 'false';
    emitted.current = v;
    p.onChange(v);
  };

  const options = useMemo(() => {
    if (!menu) return [];
    const q = menu.query.toLowerCase();
    return p.vars.filter((v) => varName(v).toLowerCase().includes(q));
  }, [menu, p.vars]);

  const detect = () => {
    const sel = window.getSelection();
    const node = sel?.anchorNode;
    if (!sel || !node || node.nodeType !== Node.TEXT_NODE || !ref.current?.contains(node)) {
      setMenu(null);
      return;
    }
    const before = (node as Text).data.slice(0, sel.anchorOffset);
    const m = /(?:^|\s)@([^\s@]{0,24})$/.exec(before);
    if (m) {
      setMenu({ query: m[1] ?? '', node: node as Text, end: sel.anchorOffset });
      setActive(0);
    } else setMenu(null);
  };

  const insert = (v: Var) => {
    const el = ref.current;
    if (!el || !menu) return;
    const c = chip(v.ref, varName(v), true);
    const space = document.createTextNode(' ');
    if (menu.node && el.contains(menu.node)) {
      const start = menu.end - menu.query.length - 1;
      const range = document.createRange();
      range.setStart(menu.node, Math.max(0, start));
      range.setEnd(menu.node, menu.end);
      range.deleteContents();
      range.insertNode(space);
      range.insertNode(c);
    } else {
      el.append(c, space);
    }
    const sel = window.getSelection();
    const after = document.createRange();
    after.setStartAfter(space);
    after.collapse(true);
    sel?.removeAllRanges();
    sel?.addRange(after);
    setMenu(null);
    el.focus();
    emit();
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (menu && options.length) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const d = e.key === 'ArrowDown' ? 1 : -1;
        setActive((a) => (a + d + options.length) % options.length);
        return;
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        const pick = options[active];
        if (pick) insert(pick);
        return;
      }
    }
    if (menu && e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      setMenu(null);
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      if (p.multiline) {
        document.execCommand('insertLineBreak');
        emit();
      }
    }
  };

  const openFromButton = () => {
    const el = ref.current;
    if (!el) return;
    el.focus();
    const sel = window.getSelection();
    const range = document.createRange();
    range.selectNodeContents(el);
    range.collapse(false);
    sel?.removeAllRanges();
    sel?.addRange(range);
    setMenu({ query: '', node: null, end: 0 });
    setActive(0);
  };

  let lastSource = '';
  return (
    <div className={s.wrap}>
      <div
        className={s.box}
        data-multiline={p.multiline ? 'true' : undefined}
        data-invalid={p.invalid || undefined}
      >
        <div
          ref={ref}
          id={p.id}
          className={s.field}
          contentEditable
          suppressContentEditableWarning
          role="combobox"
          aria-labelledby={p.labelledBy}
          aria-describedby={p.describedBy}
          aria-invalid={p.invalid || undefined}
          aria-expanded={!!menu}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={menu && options[active] ? `${listId}-${active}` : undefined}
          data-placeholder={p.placeholder}
          data-empty={p.value.length === 0 ? 'true' : 'false'}
          tabIndex={0}
          onInput={() => {
            emit();
            detect();
          }}
          onKeyDown={onKeyDown}
          onKeyUp={(e) => {
            if (e.key.startsWith('Arrow') && !menu) detect();
          }}
          onBlur={() => setTimeout(() => setMenu(null), 120)}
          onPaste={(e) => {
            e.preventDefault();
            const text = e.clipboardData.getData('text/plain');
            document.execCommand(
              'insertText',
              false,
              p.multiline ? text : text.replace(/\s*\n\s*/g, ' '),
            );
          }}
        />
        <button
          type="button"
          className={s.at}
          onMouseDown={(e) => e.preventDefault()}
          onClick={openFromButton}
          aria-label="Insert data"
          title="Insert data"
        >
          <Icon name="at" size={16} />
        </button>
      </div>
      {menu && (
        <ul className={s.menu} id={listId} role="listbox" aria-label="Data you can insert">
          {options.length === 0 && <li className={s.empty}>No data matches “{menu.query}”.</li>}
          {options.map((v, i) => {
            const head = v.source !== lastSource ? v.source : null;
            lastSource = v.source;
            return (
              <li key={v.ref} role="presentation">
                {head && <span className={s.group}>{head}</span>}
                <span
                  id={`${listId}-${i}`}
                  role="option"
                  aria-selected={i === active}
                  className={s.option}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    insert(v);
                  }}
                  onMouseEnter={() => setActive(i)}
                >
                  {v.label}
                  {v.list && <span className={s.hint}>list</span>}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
