import { Bar, BarChart, CartesianGrid, Cell, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { label } from '../lib/api.js';
import { chartTheme } from '../lib/theme.js';
import { legendText } from './ui.jsx';

const COLORS = chartTheme.status;

/** A bar chart: one bar for each item, or bars split by result when `keys` are given. */
export function Bars({ data, keys, height = 220 }) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={data}>
        <CartesianGrid vertical={false} stroke={chartTheme.grid} />
        <XAxis dataKey="name" tick={{ fontSize: 12, fill: chartTheme.text }} axisLine={false} tickLine={false} />
        <YAxis allowDecimals={false} tick={{ fontSize: 12, fill: chartTheme.text }} axisLine={false} tickLine={false} width={36} />
        <Tooltip cursor={{ fill: 'var(--surface-2)' }} contentStyle={chartTheme.tooltip} labelStyle={{ color: 'var(--text)', fontWeight: 600 }} />
        {keys ? <>{keys.map((k) => <Bar key={k} dataKey={k} name={label(k)} stackId="a" maxBarSize={44} fill={COLORS[k]} isAnimationActive={false} />)}<Legend formatter={legendText} wrapperStyle={{ fontSize: 12, color: 'var(--text-2)' }} iconType="circle" iconSize={8} /></>
          : <Bar dataKey="count" radius={[6, 6, 0, 0]} maxBarSize={44} isAnimationActive={false}>{data.map((d) => <Cell key={d.key} fill={COLORS[d.key] || 'var(--chart-1)'} />)}</Bar>}
      </BarChart>
    </ResponsiveContainer>
  );
}
