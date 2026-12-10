import { colorFor, linePath, MARKERS, scaleLinear, ticks } from '../../styles/charts.js';

const WIDTH = 640;
const PADDING = { top: 16, right: 20, bottom: 36, left: 40 };

function Marker({
  shape, x, y, color, title, active = false, onSelect = null,
}) {
  const common = { fill: color, stroke: 'var(--surface)', strokeWidth: 1.5 };
  const size = 5;
  let mark;
  if (shape === 'square') mark = <rect x={x - size} y={y - size} width={size * 2} height={size * 2} {...common} />;
  else if (shape === 'diamond') mark = <polygon points={`${x},${y - size - 1} ${x + size + 1},${y} ${x},${y + size + 1} ${x - size - 1},${y}`} {...common} />;
  else if (shape === 'triangle') mark = <polygon points={`${x},${y - size - 1} ${x + size + 1},${y + size} ${x - size - 1},${y + size}`} {...common} />;
  else mark = <circle cx={x} cy={y} r={size} {...common} />;
  if (!onSelect) return <g>{mark}<title>{title}</title></g>;
  // A clickable point: a roomier invisible hit area, a ring when it is the selected one, and keyboard support.
  return (
    <g
      className={`chart-point ${active ? 'chart-point-active' : ''}`}
      role="button"
      tabIndex={0}
      aria-label={title}
      aria-pressed={active}
      onClick={onSelect}
      onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); onSelect(); } }}
    >
      <circle cx={x} cy={y} r="13" fill="transparent" />
      {active && <circle cx={x} cy={y} r="10" fill="none" stroke={color} strokeWidth="2" opacity=".55" />}
      {mark}
      <title>{title}</title>
    </g>
  );
}

const shorten = (label, limit) => (String(label).length > limit ? `${String(label).slice(0, limit - 1)}…` : String(label));

/**
 * A responsive SVG line chart. `series` is [{ name, points: [{ label, value }] }]; every point is placed
 * by its position in the series, and the x labels come from the longest series. Values are percentages
 * (0-100) unless `max` says otherwise. Each point has a native tooltip, and the chart is summarised for
 * screen readers through `description`.
 *
 * Pass `onPointClick(point, series, index)` to make every point clickable (and keyboard-focusable), and
 * `isActive(point, series, index)` to ring the point or points that are currently selected.
 */
export default function LineChart({
  series, height = 260, max = 100, description, compact = false, colorOffset = 0, onPointClick = null, isActive = null,
}) {
  const drawn = series.filter((item) => item.points.length > 0);
  const longest = drawn.reduce((best, item) => (item.points.length > best.points.length ? item : best), { points: [] });
  const innerWidth = WIDTH - PADDING.left - PADDING.right;
  const innerHeight = height - PADDING.top - PADDING.bottom;
  const count = longest.points.length;
  const x = (index) => PADDING.left + (count <= 1 ? innerWidth / 2 : (index / (count - 1)) * innerWidth);
  const y = scaleLinear([0, max], [PADDING.top + innerHeight, PADDING.top]);

  return (
    <figure className={`line-chart ${compact ? 'line-chart-compact' : ''}`}>
      <svg viewBox={`0 0 ${WIDTH} ${height}`} role="img" aria-label={description || 'Line chart'} preserveAspectRatio="xMidYMid meet">
        {ticks(0, max, compact ? 2 : 4).map((tick) => (
          <g key={tick}>
            <line x1={PADDING.left} x2={WIDTH - PADDING.right} y1={y(tick)} y2={y(tick)} stroke="var(--chart-grid)" strokeWidth="1" />
            <text x={PADDING.left - 8} y={y(tick) + 4} textAnchor="end" fontSize="12" fill="var(--chart-axis)">{tick}%</text>
          </g>
        ))}
        {longest.points.map((point, index) => (
          <text key={`${point.label}-${index}`} x={x(index)} y={height - 12} textAnchor="middle" fontSize="12" fill="var(--chart-axis)">
            {shorten(point.label, count > 8 ? 7 : count > 5 ? 10 : 16)}
            <title>{point.label}</title>
          </text>
        ))}
        {drawn.map((item, seriesIndex) => {
          const color = item.color || colorFor(seriesIndex + colorOffset);
          const coords = item.points.map((point, index) => ({ x: x(index), y: y(point.value) }));
          return (
            <g key={item.name}>
              {coords.length > 1 && <path d={linePath(coords)} fill="none" stroke={color} strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />}
              {coords.map((coord, index) => (
                <Marker
                  key={`${item.name}-${index}`}
                  shape={MARKERS[(seriesIndex + colorOffset) % MARKERS.length]}
                  x={coord.x}
                  y={coord.y}
                  color={color}
                  title={`${item.name} - ${item.points[index].label}: ${item.points[index].value}%`}
                  active={isActive ? Boolean(isActive(item.points[index], item, index)) : false}
                  onSelect={onPointClick ? (event) => { event?.stopPropagation?.(); onPointClick(item.points[index], item, index); } : null}
                />
              ))}
            </g>
          );
        })}
      </svg>
      {!compact && drawn.length > 1 && (
        <figcaption className="line-chart-legend">
          {drawn.map((item, index) => (
            <span key={item.name}><i style={{ background: item.color || colorFor(index + colorOffset) }} />{item.name}</span>
          ))}
        </figcaption>
      )}
    </figure>
  );
}
