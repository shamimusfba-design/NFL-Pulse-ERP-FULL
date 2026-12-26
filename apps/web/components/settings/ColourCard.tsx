'use client';
import React, { useEffect, useState } from 'react';
import { ACCENTS, Colours, MENUS, NO_COLOURS } from '../../lib/theme';
import { Button } from '../ui';

/** The colour box of the browser reports every step of the mouse: the colour counts once it stands still. */
function Other({ name, shown, onPick }: { name: string; shown: string; onPick: (hex: string) => void }) {
  const [hex, setHex] = useState(shown);
  useEffect(() => setHex(shown), [shown]);
  useEffect(() => { if (hex === shown) return; const t = setTimeout(() => onPick(hex), 300); return () => clearTimeout(t); }, [hex]);
  return <input type="color" aria-label={name} value={hex} onChange={(e) => setHex(e.target.value)} />;
}

/** One row of colours: the ready ones, then any other. '' in the choice is the colour of the factory. */
function Row({ name, choices, value, standard, onPick }: { name: string; choices: [string, string][]; value: string; standard: string; onPick: (hex: string) => void }) {
  const shown = value || standard || choices[0][0], own = !choices.some(([hex]) => hex === shown);
  return (
    <div className="fl-f" role="group" aria-label={name}>{name}<div className="st-colours">
      {choices.map(([hex, title]) => <button type="button" key={hex} title={title} aria-label={`${name}: ${title}`} aria-pressed={hex === shown} style={{ background: hex }} onClick={() => onPick(hex)} />)}
      <label className={own ? 'is-own' : ''} title="Other colour" style={own ? { background: shown } : undefined}>{own ? '' : '+'}<Other name={`${name}: other colour`} shown={shown} onPick={onPick} /></label>
    </div></div>
  );
}

/** Colour of buttons and links and of the side menu. Colours that mean something, TV boards and prints keep theirs. */
export default function ColourCard({ mine, factory, can, onMine, onEveryone }: { mine: Colours; factory: Colours; can: boolean; onMine: (c: Colours) => void; onEveryone: (c: Colours) => void }) {
  const own = !!(mine.accent || mine.menu), seen = { accent: mine.accent || factory.accent || ACCENTS[0][0], menu: mine.menu || factory.menu || MENUS[0][0] }, usual = { accent: factory.accent || ACCENTS[0][0], menu: factory.menu || MENUS[0][0] };
  const differs = seen.accent !== usual.accent || seen.menu !== usual.menu;
  return (
    <section className="st-card"><h2>Theme</h2><div className="st-mine">
      <Row name="Buttons and links" choices={ACCENTS} value={mine.accent} standard={factory.accent} onPick={(accent) => onMine({ ...mine, accent })} />
      <Row name="Side menu" choices={MENUS} value={mine.menu} standard={factory.menu} onPick={(menu) => onMine({ ...mine, menu })} />
      <div className="st-under">
        {can && differs && <Button variant="primary" onClick={() => onEveryone(seen)}>Use for everyone</Button>}
        {own && <Button onClick={() => onMine(NO_COLOURS)}>Back to the factory&apos;s colours</Button>}
        {can && !own && (factory.accent || factory.menu) && <Button onClick={() => onEveryone(NO_COLOURS)}>Back to the standard colours</Button>}
      </div>
    </div></section>
  );
}
