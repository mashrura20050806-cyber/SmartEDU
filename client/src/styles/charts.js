/** Palette and geometry helpers shared by the SVG charts. Colours come from CSS variables in tokens.css. */
export const CHART_COLORS = ['var(--chart-1)', 'var(--chart-2)', 'var(--chart-3)', 'var(--chart-4)', 'var(--chart-5)', 'var(--chart-6)'];

export const colorFor = (index) => CHART_COLORS[index % CHART_COLORS.length];

/** Maps a value from [d0, d1] to [r0, r1]. */
export function scaleLinear([d0, d1], [r0, r1]) {
  const span = d1 - d0 || 1;
  return (value) => r0 + ((value - d0) / span) * (r1 - r0);
}

/** "M x y L x y ..." for a list of {x, y} points. */
export function linePath(points) {
  return points.map((point, index) => `${index === 0 ? 'M' : 'L'}${point.x.toFixed(1)} ${point.y.toFixed(1)}`).join(' ');
}

/** Evenly spaced tick values from min to max, inclusive. */
export function ticks(min, max, count = 4) {
  const step = (max - min) / count;
  return Array.from({ length: count + 1 }, (_, index) => Math.round(min + step * index));
}

/** Marker shapes cycle too, so series stay distinguishable in greyscale. */
export const MARKERS = ['circle', 'square', 'diamond', 'triangle'];
