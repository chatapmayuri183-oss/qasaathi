import { X } from 'lucide-react';

/** Shown while rows are ticked: what can be done with all of them together. */
export const BulkBar = ({ count, onClear, children }) => (count === 0 ? null : (
  <div className="callout sticky top-[68px] z-20 flex flex-wrap items-center gap-2 text-sm" role="region" aria-label="Selected items">
    <b className="mr-1">{count} selected</b>{children}
    <button className="btn-ghost btn-sm ml-auto" onClick={onClear}><X size={14} />Clear</button>
  </div>
));
/** A select box that acts as soon as something is chosen, then shows its name again. */
export const BulkSelect = ({ label, options, onChoose }) => (
  <select className="input !w-auto !py-1.5" aria-label={label} value="" onChange={(e) => onChoose(e.target.value)}>
    <option value="" disabled>{label}</option>{options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
  </select>
);
/** Tick boxes for a table: which ids are ticked, and a box for the whole page. */
export const pickAll = (picked, ids) => (ids.every((id) => picked.includes(id)) ? picked.filter((id) => !ids.includes(id)) : [...new Set([...picked, ...ids])]);
export const pickOne = (picked, id) => (picked.includes(id) ? picked.filter((p) => p !== id) : [...picked, id]);
