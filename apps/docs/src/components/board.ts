// The counting table on the home page, projected once at build time from one eye point, so the
// table, the coins and their shadows always agree. World units are chequer squares: x runs right,
// y runs towards the reader and z runs up. Screen units are hundredths of the table's width (cqw).
import { rows, steps, values } from "./run";

const tilt = (38 * Math.PI) / 180;
const distance = 6.5;
const radius = 0.215;
const thickness = 0.085;
/** The dawn is behind the table, so shadows fall towards the reader. */
const light = { x: 0, y: 0.55 };

const perspective = (x: number, y: number, z: number) => {
	const [px, py] = [x - 1.5, y - 1.5];
	const scale = distance / (distance - py * Math.cos(tilt) - z * Math.sin(tilt));
	return { x: px * scale, y: (py * Math.sin(tilt) - z * Math.cos(tilt)) * scale, scale };
};

type Point = [x: number, y: number];

/** A rectangle with rounded corners, lying flat at height z, as seen from the eye point. */
const plate = (x0: number, y0: number, x1: number, y1: number, corner: number, z = 0) => {
	const corners: [number, number, number][] = [
		[x1 - corner, y1 - corner, 0],
		[x0 + corner, y1 - corner, 1],
		[x0 + corner, y0 + corner, 2],
		[x1 - corner, y0 + corner, 3],
	];
	return corners.flatMap(([cx, cy, quarter]) =>
		[0, 1, 2, 3, 4, 5, 6, 7, 8].map((part): Point => {
			const angle = ((quarter + part / 8) * Math.PI) / 2;
			const at = perspective(cx + corner * Math.cos(angle), cy + corner * Math.sin(angle), z);
			return [at.x, at.y];
		})
	);
};

/** The outline around a set of points, which is the outline of a solid between two plates. */
const outline = (points: Point[]) => {
	const sorted = points.toSorted((a, b) => a[0] - b[0] || a[1] - b[1]);
	const half = (line: Point[]) => {
		const kept: Point[] = [];
		for (const [x, y] of line) {
			while (kept.length > 1) {
				const [[ax, ay], [bx, by]] = [kept[kept.length - 2], kept[kept.length - 1]];
				if ((bx - ax) * (y - ay) - (by - ay) * (x - ax) > 0) break;
				kept.pop();
			}
			kept.push([x, y]);
		}
		return kept.slice(0, -1);
	};
	return [...half(sorted), ...half(sorted.toReversed())];
};

const frame = { side: 0.24, far: 0.2, near: 0.44 };
const slab = (inset: number, z: number) =>
	plate(
		-frame.side + inset,
		-frame.far + inset,
		3 + frame.side - inset,
		3 + frame.near - inset,
		0.34,
		z
	);
const [face, lip, foot] = [slab(0, 0), slab(0, -0.13), slab(0.45, -0.36)];
const left = Math.min(...face.map(([x]) => x));
const top = Math.min(...face.map(([, y]) => y));
const unit = 100 / (-2 * left);

const project = (x: number, y: number, z = 0) => {
	const at = perspective(x, y, z);
	return { x: (at.x - left) * unit, y: (at.y - top) * unit, scale: at.scale };
};
const draw = (points: Point[]) =>
	points
		.map(([x, y]) => `${((x - left) * unit).toFixed(1)},${((y - top) * unit).toFixed(1)}`)
		.join(" ");

export const table = {
	bottom: (Math.max(...[...lip, ...foot].map(([, y]) => y)) - top) * unit,
	face: draw(face),
	side: draw(outline([...face, ...lip])),
	under: draw(outline([...lip, ...foot])),
	squares: rows.flatMap((_, y) =>
		values.map((_, x) => ({
			dark: (x + y) % 2 === 0,
			points: draw(plate(x + 0.03, y + 0.03, x + 0.97, y + 0.97, 0.1)),
		}))
	),
	columns: values.map((value, x) => ({ value, ...project(x + 0.5, 3 + frame.near / 2) })),
	rows: rows.map((row, y) => ({ row, ...project(-frame.side, y + 0.5) })),
};

const squash = Math.sin(tilt) * radius * unit;
const edge = thickness * Math.cos(tilt) * unit;
export const shape = { rx: radius * unit, ry: squash, edge };

type Spot = { row: (typeof rows)[number]; slot: number };
type Counter = {
	value: (typeof values)[number];
	/** The square and place at each step, or nothing while the counter is broken or not yet made. */
	at: [Spot?, Spot?, Spot?];
	/** Turn in the queue when the run moves to each step. */
	turn: [number, number, number];
};

const spot = (row: Spot["row"], slot: number): Spot => ({ row, slot });
const list = <T>(count: number, make: (index: number) => T) =>
	Array.from({ length: count }, (_, index) => make(index));

const thousands = list<Counter>(10, i => {
	const here = spot("spend", i);
	// The last one is broken into hundreds for the hold.
	return i === 9
		? { value: 1000, at: [here], turn: [9, 0, 0] }
		: { value: 1000, at: [here, here, here], turn: [0, 0, 0] };
});
const hundreds = list<Counter>(10, i => {
	const turn: Counter["turn"] = [9 - i, i, 9 - i];
	if (i < 2) return { value: 100, at: [, spot("spend", i), spot("spend", i)], turn };
	// Piles are taken from the top: six are used, the seventh goes back and the last is broken.
	const held = spot("held", i - 2);
	const next = 9 - i;
	const then = next < 6 ? spot("used", next) : next === 6 ? spot("spend", 2) : undefined;
	return { value: 100, at: [, held, then], turn };
});
const tens = list<Counter>(10, i => ({
	value: 10,
	at: [, , i < 4 ? spot("used", i) : spot("spend", i - 4)],
	turn: [0, 9 - i, 7 + i],
}));
const counters = [...thousands, ...hundreds, ...tens];

for (const [i, step] of steps.entries()) {
	for (const row of rows) {
		const there = counters.filter(({ at }) => at[i]?.row === row);
		const shown = there.reduce((sum, { value }) => sum + value, 0);
		if (shown !== step[row])
			throw new Error(`Counting table: "${step.label}" shows ${shown} ${row}, not ${step[row]}`);
		for (const value of values) {
			const slots = there
				.filter(counter => counter.value === value)
				.map(({ at }) => at[i]?.slot ?? -1)
				.toSorted((one, other) => one - other);
			// Two piles of five to a square, each filled from the bottom.
			if (slots.length > 10 || slots.some((slot, index) => slot !== index))
				throw new Error(`Counting table: "${step.label}" has a gap or a clash in ${row} ${value}`);
		}
	}
}

type Projected = ReturnType<typeof project>;
type Place = {
	counter: Projected;
	shadow: Projected;
	order: number;
	shown: number;
};

const place = (counter: Counter, step: number): Place => {
	const at = counter.at[step];
	if (!at) {
		// Out of sight, wait where the larger counter breaks, or stay where this one was broken.
		const before = counter.at.findLastIndex((spot, i) => i < step && spot);
		if (before !== -1) return { ...place(counter, before), shown: 0 };
		const [from, when] = counter.value === 100 ? [thousands[9], 0] : [hundreds[2], 1];
		return { ...place(from, when), shown: 0 };
	}
	const [column, line] = [values.indexOf(counter.value), rows.indexOf(at.row)];
	const [pile, level] = [Math.floor(at.slot / 5), at.slot % 5];
	const [x, y] = [column + 0.27 + pile * 0.46, line + 0.6];
	const base = level * thickness;
	return {
		counter: project(x, y, base),
		// The shadow of its top face, on the cloth.
		shadow: project(x + (base + thickness) * light.x, y + (base + thickness) * light.y),
		order: line * 10 + level + 1,
		shown: 1,
	};
};

/** Each value as its start, then the change in the first move and in the second. */
const track = (name: string, [one, two, three]: number[], digits = 2) => {
	const short = (value: number) => String(Number(value.toFixed(digits)));
	return `--${name}0:${short(one)};--${name}1:${short(two - one)};--${name}2:${short(three - two)}`;
};

export const pieces = counters.map(counter => {
	const places = steps.map((_, step) => place(counter, step));
	const moves = [1, 2].map(step => {
		const [from, to] = [places[step - 1].counter, places[step].counter];
		return from.x !== to.x || from.y !== to.y ? 1 : 0;
	});
	const shared = [
		track(
			"o",
			places.map(({ shown }) => shown)
		),
		...counter.turn.map((turn, step) => `--d${step}:${turn}`),
		`--m1:${moves[0]};--m2:${moves[1]}`,
	];
	const position = (kind: "counter" | "shadow") => [
		track(
			"x",
			places.map(at => at[kind].x)
		),
		track(
			"y",
			places.map(at => at[kind].y)
		),
		track(
			"s",
			places.map(at => at[kind].scale),
			3
		),
	];
	return {
		counter: [
			...position("counter"),
			track(
				"z",
				places.map(({ order }) => order)
			),
			...shared,
		].join(";"),
		shadow: [...position("shadow"), ...shared].join(";"),
	};
});
