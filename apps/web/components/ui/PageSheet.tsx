'use client';
/**
 * Frame of an entry sheet: a plain table whose rows the page itself scrolls, like the DataGrid.
 * The header rests under the top bar, the totals and the sideways scrollbar at the bottom of the screen.
 * The table keeps its own header and totals (they set the widths of the columns, are read aloud and are printed);
 * copies of them lie on top and are the ones that rest.
 */
import React, { useEffect, useRef, useState } from 'react';
import './datagrid.css';

export function PageSheet({ className = '', children }: { className?: string; /** one <table> with thead, tbody and tfoot */ children: React.ReactElement<React.ComponentProps<'table'>> }) {
  const body = useRef<HTMLDivElement>(null), head = useRef<HTMLDivElement>(null), foot = useRef<HTMLDivElement>(null), bar = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState({ cols: [] as number[], head: 0, foot: 0, room: 0 });
  const parts = React.Children.toArray(children.props.children) as React.ReactElement[], own = (tag: string) => parts.find((x) => x.type === tag);

  useEffect(() => {
    const table = body.current?.querySelector('table'); if (!table) return;
    const measure = () => {
      if (!body.current) return; // the sheet was closed while the observer still had a message
      const px = (el: Element | null) => el?.getBoundingClientRect().height || 0;
      const next = { cols: [...(table.tHead?.rows[0]?.cells || [])].map((c) => c.getBoundingClientRect().width).filter(Boolean), head: px(table.tHead), foot: px(table.tFoot), room: body.current.clientWidth };
      setAt((was) => (JSON.stringify(was) === JSON.stringify(next) ? was : next));
    };
    measure();
    const ro = new ResizeObserver(measure); ro.observe(table); ro.observe(body.current!);
    for (const c of table.tHead?.rows[0]?.cells || []) ro.observe(c);
    return () => ro.disconnect();
  });
  const syncX = (e: React.UIEvent<HTMLDivElement>) => { const x = e.currentTarget.scrollLeft; for (const r of [body, head, foot, bar]) if (r.current && r.current !== e.currentTarget && r.current.scrollLeft !== x) r.current.scrollLeft = x; };

  const width = at.cols.reduce((a, w) => a + w, 0), wide = width > at.room + 1;
  const copy = (part: React.ReactElement) => <table className={children.props.className} style={{ width, minWidth: 0, tableLayout: 'fixed' }}><colgroup>{at.cols.map((w, i) => <col key={i} style={{ width: w }} />)}</colgroup>{part}</table>;
  const thead = own('thead'), tfoot = own('tfoot');
  return (
    <div className={`nos-sheet ${className}`} data-no-export="true">
      {thead && at.head > 0 && <div className="nos-dg-head" ref={head} onScroll={syncX} aria-hidden="true">{copy(thead)}</div>}
      <div className="nos-dg-scroller" ref={body} onScroll={syncX} style={{ marginTop: -at.head, marginBottom: -at.foot }}>{children}</div>
      {((tfoot && at.foot > 0) || wide) && (
        <div className="nos-dg-foot">
          {tfoot && at.foot > 0 && <div className="nos-dg-sums" ref={foot} onScroll={syncX} aria-hidden="true">{copy(tfoot)}</div>}
          {wide && <div className="nos-dg-hbar" ref={bar} onScroll={syncX} aria-hidden="true"><div style={{ width, height: 1 }} /></div>}
        </div>
      )}
    </div>
  );
}
