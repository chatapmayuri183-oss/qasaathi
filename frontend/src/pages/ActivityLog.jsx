import { Link } from 'react-router-dom';
import { useApp } from '../App.jsx';
import { useFilters } from '../lib/filters.js';
import { Async, Pager, useLoad } from '../components/ui.jsx';
import { dateTime, plainText } from '../lib/api.js';

/** Who did what in this project, and when. For project leads. */
export default function ActivityLog() {
  const { project, owner } = useApp();
  const base = `/projects/${project.id}`;
  const [query, set, search] = useFilters({ search: '', userId: '', from: '', to: '', page: 1 });
  const state = useLoad(`${base}/activity?${search}`);
  const members = useLoad(base).data?.members || [];
  return (
    <>
      <Link className="link mb-1.5 inline-block text-sm" to="/projects">← All projects</Link>
      <div className="flex flex-wrap items-center gap-2"><h1 className="page-title mr-auto">Activity log of {project.key}</h1>{owner && <a className="btn" href={`/api${base}/activity?${search}&format=csv`} download>Export CSV</a>}</div>
      <p className="max-w-3xl text-sm text-2">Everything people did in this project. Nobody can change or remove a line.</p>
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        <input className="input self-end" aria-label="Search" placeholder="Search, for example a bug ID" value={query.search} onChange={(e) => set({ search: e.target.value })} />
        <select className="input self-end" aria-label="Filter by person" value={query.userId} onChange={(e) => set({ userId: e.target.value })}><option value="">Everyone</option>{members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select>
        <label className="text-xs text-2">From<input type="date" className="input" value={query.from} onChange={(e) => set({ from: e.target.value })} /></label>
        <label className="text-xs text-2">Until<input type="date" className="input" value={query.to} onChange={(e) => set({ to: e.target.value })} /></label>
      </div>
      <Async state={state} isEmpty={(d) => !d.total} empty="Nothing matches.">{(d) => (
        <>
          <div className="card overflow-x-auto !p-0"><table className="stack w-full"><thead><tr>{['When', 'Who', 'What'].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead>
            <tbody>{d.items.map((a) => <tr key={a.id}><td className="td whitespace-nowrap">{dateTime(a.createdAt)}</td><td className="td">{a.user.name}</td><td className="td main">{plainText(a.message)}</td></tr>)}</tbody></table></div>
          <Pager data={d} onPage={(page) => set({ page })} />
        </>
      )}</Async>
    </>
  );
}
