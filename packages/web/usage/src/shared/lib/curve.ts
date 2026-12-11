// SVG geometry for the charts: monotone cubic curves through points (no overshoot, so a smooth
// line never dips below zero or above a peak), sparklines, stacked bands and nice axis ticks.

export type Point = readonly [number, number];

/** The `C …` commands of a monotone cubic through the points, after a start point. */
export function segs(points: readonly Point[]): string {
    const n = points.length;
    if (n < 2) return '';
    const slopes: number[] = [];
    for (let i = 0; i < n - 1; i++) {
        const [x0, y0] = points[i] as Point;
        const [x1, y1] = points[i + 1] as Point;
        slopes.push((y1 - y0) / (x1 - x0 || 1));
    }
    const tangents = points.map((_, i) => {
        if (i === 0) return slopes[0] as number;
        if (i === n - 1) return slopes[n - 2] as number;
        const before = slopes[i - 1] as number;
        const after = slopes[i] as number;
        return before * after <= 0 ? 0 : 2 / (1 / before + 1 / after);
    });
    let d = '';
    for (let i = 0; i < n - 1; i++) {
        const [x0, y0] = points[i] as Point;
        const [x1, y1] = points[i + 1] as Point;
        const dx = (x1 - x0) / 3;
        d += ` C${(x0 + dx).toFixed(1)},${(y0 + (tangents[i] as number) * dx).toFixed(1)} ${(x1 - dx).toFixed(1)},${(y1 - (tangents[i + 1] as number) * dx).toFixed(1)} ${x1.toFixed(1)},${y1.toFixed(1)}`;
    }
    return d;
}

/** `M x,y` of the first point. */
export const start = (points: readonly Point[]): string => {
    const [x, y] = points[0] ?? [0, 0];
    return `M${x.toFixed(1)},${y.toFixed(1)}`;
};

/** A sparkline's line and area in a `width` × `height` box, `pad` px kept free on top. */
export function spark(values: readonly number[], width: number, height: number, pad: number) {
    const shown =
        values.length === 0
            ? [0, 0]
            : values.length === 1
              ? [values[0] as number, values[0] as number]
              : values;
    const max = Math.max(...shown, 1e-9);
    const points: Point[] = shown.map((value, i) => [
        (i / (shown.length - 1)) * width,
        height - 2 - (value / max) * (height - pad),
    ]);
    const line = start(points) + segs(points);
    return { line, area: `${line} L${width},${height} L0,${height} Z`, points };
}

/** The axis: a step of 1, 2, 2.5 or 5 × 10ⁿ, so three steps clear the highest value. */
export function niceScale(max: number): { step: number; top: number } {
    const raw = Math.max(max, 1e-9);
    const magnitude = 10 ** Math.floor(Math.log10(raw));
    const step =
        [0.1, 0.2, 0.25, 0.5, 1, 2, 2.5, 5, 10]
            .map((m) => m * magnitude)
            .find((s) => s * 3 >= raw * 1.08) ?? 10 * magnitude;
    return { step, top: step * 3 };
}

/**
 * Stacked bands of series (bottom first) over `count` buckets in a `width` × `height` box:
 * each band's area (its top curve, then the band below's top curve back) and its top line.
 */
export function stackedBands(
    values: readonly (readonly number[])[],
    count: number,
    width: number,
    height: number,
    top: number,
): { area: string; line: string; tops: number[] }[] {
    const xAt = (i: number) => (count < 2 ? width / 2 : (i / (count - 1)) * width);
    const yAt = (v: number) => height - (v / top) * height;
    const cumulative = Array.from({ length: count }, () => 0);
    let below: Point[] | null = null;
    return values.map((series) => {
        const tops = cumulative.map((sum, i) => sum + (series[i] ?? 0));
        tops.forEach((value, i) => (cumulative[i] = value));
        const points: Point[] = tops.map((value, i) => [xAt(i), yAt(value)]);
        const line = start(points) + segs(points);
        let bottom: string;
        if (below === null) {
            bottom = ` L${xAt(count - 1).toFixed(1)},${height} L${xAt(0).toFixed(1)},${height}`;
        } else {
            const back = [...below].reverse();
            const [bx, by] = back[0] as Point;
            bottom = ` L${bx.toFixed(1)},${by.toFixed(1)}${segs(back)}`;
        }
        below = points;
        return { area: `${line}${bottom} Z`, line, tops: tops.map(yAt) };
    });
}
