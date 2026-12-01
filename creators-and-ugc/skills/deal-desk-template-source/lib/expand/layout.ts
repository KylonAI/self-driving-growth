/**
 * Where each node of the sourcing network sits. The four directions and their fields and
 * brands are pinned, so the picture keeps its shape from day to day; only the YouTubers settle
 * by force, pulled toward every source that led to them. No randomness.
 */
import type { Direction, NetNode, Network } from "./graph";

export interface Placed {
  x: number;
  y: number;
  r: number;
}

export interface LabelSpot {
  x: number;
  y: number;
  anchor: "start" | "middle" | "end";
}

export interface Layout {
  points: Placed[];
  /** Where the name of a direction, field or brand goes. Undefined for YouTubers. */
  labels: Array<LabelSpot | undefined>;
  box: { x: number; y: number; width: number; height: number };
}

/** Field sits in the middle with its fields on a ring; the other three stand to the right. */
const ANCHOR: Record<Direction, readonly [number, number]> = {
  field: [0, 0],
  comp: [850, -310],
  adj: [890, 260],
  skool: [520, -560],
};

const FIELD_RING = 372;

/** A stable number in [0, 1) from a string, used in place of Math.random. */
function unit(text: string, salt: number): number {
  let hash = 2166136261 ^ salt;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return ((hash >>> 0) % 10000) / 10000;
}

export function creatorRadius(views: number | null): number {
  if (!views || views <= 0) return 5;
  return Math.min(15, 5 + Math.sqrt(views / 1000) * 0.95);
}

function subRadius(node: NetNode): number {
  return Math.min(30, 6 + Math.sqrt(node.members.length) * 2.2);
}

/** Slots fanned out from the middle: 0, +1, -1, +2, -2 … so the first items sit closest to the centre line. */
function fan<T>(items: readonly T[]): T[] {
  const result: T[] = new Array(items.length);
  const middle = Math.floor((items.length - 1) / 2);
  items.forEach((item, order) => {
    const step = Math.ceil(order / 2) * (order % 2 === 1 ? 1 : -1);
    result[Math.min(items.length - 1, Math.max(0, middle + step))] = item;
  });
  // Any slot left empty by clamping is filled in order.
  const placed = new Set<T>(result.filter((item) => item !== undefined));
  const rest = items.filter((item) => !placed.has(item));
  for (let index = 0; index < result.length; index += 1) if (result[index] === undefined) result[index] = rest.shift() as T;
  return result;
}

export function layoutNetwork(network: Network, ticks = 300): Layout {
  const { nodes, links } = network;
  const count = nodes.length;
  const x = new Float64Array(count);
  const y = new Float64Array(count);
  const vx = new Float64Array(count);
  const vy = new Float64Array(count);
  const r = new Float64Array(count);
  const fixed = new Uint8Array(count);
  const labels: Array<LabelSpot | undefined> = new Array(count).fill(undefined);

  const hubOf = {} as Record<Direction, number>;
  const subs: Record<Direction, NetNode[]> = { field: [], comp: [], adj: [], skool: [] };
  for (const node of nodes) {
    if (node.kind === "direction" && node.direction) {
      hubOf[node.direction] = node.index;
      [x[node.index], y[node.index]] = ANCHOR[node.direction];
      r[node.index] = node.direction === "field" ? 30 : 19;
      fixed[node.index] = 1;
    } else if (node.kind === "sub" && node.direction) {
      subs[node.direction].push(node);
      r[node.index] = subRadius(node);
      fixed[node.index] = 1;
    } else {
      r[node.index] = creatorRadius(node.views);
    }
  }

  // How many links a YouTuber has, and which of them reach outside Field.
  const degree = new Uint16Array(count);
  const outside = new Uint8Array(count);
  for (const link of links) {
    if (link.kind !== "member") continue;
    degree[link.target] += 1;
    if (nodes[link.source].direction !== "field") outside[link.target] = 1;
  }

  // Fields on a ring. The ones whose YouTubers also hang off brands face right, toward the brands.
  const reach = (node: NetNode) => 26 + Math.sqrt(node.members.length) * 15;
  const pull = (node: NetNode) =>
    node.members.length ? node.members.filter((member) => outside[member]).length / node.members.length : 0;
  const fields = fan([...subs.field].sort((a, b) => pull(b) - pull(a) || b.members.length - a.members.length));
  const total = fields.reduce((sum, node) => sum + reach(node), 0);
  let turned = -Math.PI; // start opposite the brands, so the middle of the list lands on the right
  for (const node of fields) {
    const share = (reach(node) / total) * Math.PI * 2;
    const angle = turned + share / 2;
    turned += share;
    x[node.index] = Math.cos(angle) * FIELD_RING;
    y[node.index] = Math.sin(angle) * FIELD_RING;
  }

  // Brands around their direction: the ones with people face Field, the empty ones fan out behind.
  for (const direction of ["comp", "adj"] as const) {
    const [ax, ay] = ANCHOR[direction];
    const toward = Math.atan2(-ay, -ax);
    const withPeople = fan(subs[direction].filter((node) => node.members.length > 0).sort((a, b) => b.members.length - a.members.length));
    const empty = subs[direction].filter((node) => node.members.length === 0);
    // `side` is where the name goes: +1 right of the dot, -1 left of it.
    const place = (list: NetNode[], centre: number, spread: number, arm: number, stagger: number, side: 1 | -1) => {
      list.forEach((node, order) => {
        const at = list.length === 1 ? 0 : (order / (list.length - 1) - 0.5) * spread;
        const angle = centre + at;
        const length = arm + (order % 2) * stagger;
        x[node.index] = ax + Math.cos(angle) * length;
        y[node.index] = ay + Math.sin(angle) * length;
        labels[node.index] = {
          x: x[node.index] + side * (r[node.index] + 7),
          y: y[node.index] + 7,
          anchor: side > 0 ? "start" : "end",
        };
      });
    };
    // Names of brands with people sit on the direction's side, clear of the YouTubers coming in from the left.
    place(withPeople, toward, Math.min(2.4, 0.34 * withPeople.length), direction === "adj" ? 225 : 175, 50, 1);
    // Brands nobody came from yet: a plain column to the right, bowed a little toward the direction.
    empty.forEach((node, order) => {
      const dy = (order - (empty.length - 1) / 2) * 28;
      x[node.index] = ax + 136 - (dy * dy) / 800;
      y[node.index] = ay + dy;
      labels[node.index] = { x: x[node.index] + r[node.index] + 7, y: y[node.index] + 7, anchor: "start" };
    });
  }

  // Springs from each YouTuber to the sources behind them.
  const springs = links
    .filter((link) => link.kind === "member")
    .map((link) => {
      const from = nodes[link.source];
      const crowd = Math.sqrt(from.members.length);
      const hub = from.kind === "direction";
      return {
        a: link.source,
        b: link.target,
        length: r[link.source] + r[link.target] + (hub ? 70 : 12 + crowd * 7),
        strength: degree[link.target] > 1 ? 0.06 : 0.12,
      };
    });

  // YouTubers start next to their sources, on the outer side of a field.
  for (const node of nodes) {
    if (node.kind !== "creator") continue;
    const near = network.neighbours[node.index];
    let sx = 0;
    let sy = 0;
    for (const other of near) {
      sx += x[other];
      sy += y[other];
    }
    sx /= Math.max(1, near.length);
    sy /= Math.max(1, near.length);
    const outward = Math.atan2(sy, sx);
    const angle = outward + (unit(node.key, 1) - 0.5) * Math.PI * 1.4;
    const distance = 30 + unit(node.key, 2) * 60;
    x[node.index] = sx + Math.cos(angle) * distance;
    y[node.index] = sy + Math.sin(angle) * distance;
  }

  const moving: number[] = [];
  for (let index = 0; index < count; index += 1) if (!fixed[index]) moving.push(index);

  for (let tick = 0; tick < ticks; tick += 1) {
    const alpha = Math.pow(1 - tick / ticks, 1.3);
    for (const i of moving) {
      for (let j = 0; j < count; j += 1) {
        if (j === i || (!fixed[j] && j < i)) continue;
        let dx = x[j] - x[i];
        let dy = y[j] - y[i];
        let distance2 = dx * dx + dy * dy;
        if (distance2 < 0.01) {
          dx = unit(nodes[i].key, j) - 0.5;
          dy = unit(nodes[j].key, i) - 0.5;
          distance2 = dx * dx + dy * dy + 0.01;
        }
        const distance = Math.sqrt(distance2);
        // A soft push at range, and a hard one when two circles would touch.
        let push = (alpha * (fixed[j] ? 900 : 220)) / Math.max(distance2, 80) / distance;
        const gap = r[i] + r[j] + (fixed[j] ? 8 : 3);
        if (distance < gap) push += ((gap - distance) / distance) * (fixed[j] ? 1 : 0.5);
        vx[i] -= dx * push;
        vy[i] -= dy * push;
        if (!fixed[j]) {
          vx[j] += dx * push;
          vy[j] += dy * push;
        }
      }
    }
    for (const spring of springs) {
      const dx = x[spring.b] - x[spring.a];
      const dy = y[spring.b] - y[spring.a];
      const distance = Math.sqrt(dx * dx + dy * dy) || 0.01;
      const force = ((distance - spring.length) / distance) * spring.strength * (0.4 + alpha);
      vx[spring.b] -= dx * force;
      vy[spring.b] -= dy * force;
    }
    for (const i of moving) {
      vx[i] *= 0.55;
      vy[i] *= 0.55;
      const speed = Math.sqrt(vx[i] * vx[i] + vy[i] * vy[i]);
      if (speed > 40) {
        vx[i] = (vx[i] / speed) * 40;
        vy[i] = (vy[i] / speed) * 40;
      }
      x[i] += vx[i];
      y[i] += vy[i];
    }
  }

  // A field's name goes just outside the cloud of YouTubers that hang only off it.
  for (const node of subs.field) {
    let far = r[node.index];
    for (const member of node.members) {
      if (degree[member] > 1) continue;
      const dx = x[member] - x[node.index];
      const dy = y[member] - y[node.index];
      far = Math.max(far, Math.sqrt(dx * dx + dy * dy) + r[member]);
    }
    const angle = Math.atan2(y[node.index], x[node.index]);
    const cos = Math.cos(angle);
    labels[node.index] = {
      x: x[node.index] + cos * (far + 14),
      y: y[node.index] + Math.sin(angle) * (far + 24) + 7,
      anchor: cos > 0.35 ? "start" : cos < -0.35 ? "end" : "middle",
    };
  }
  for (const direction of Object.keys(hubOf) as Direction[]) {
    const index = hubOf[direction];
    labels[index] =
      direction === "field"
        ? { x: x[index], y: y[index] + 6, anchor: "middle" }
        : direction === "skool"
          ? { x: x[index], y: y[index] - r[index] - 14, anchor: "middle" }
          : { x: x[index], y: y[index] + r[index] + 30, anchor: "middle" };
  }

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const points: Placed[] = [];
  for (let i = 0; i < count; i += 1) {
    points.push({ x: x[i], y: y[i], r: r[i] });
    minX = Math.min(minX, x[i] - r[i]);
    minY = Math.min(minY, y[i] - r[i]);
    maxX = Math.max(maxX, x[i] + r[i]);
    maxY = Math.max(maxY, y[i] + r[i]);
  }
  const pad = 170;
  return {
    points,
    labels,
    box: { x: minX - pad, y: minY - 50, width: maxX - minX + pad * 2, height: maxY - minY + 100 },
  };
}
