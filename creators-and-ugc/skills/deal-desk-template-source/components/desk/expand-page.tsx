"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";
import { Avatar, LoadState, PageHead, creatorHref } from "@/components/desk/parts";
import { useCreators } from "@/lib/creators/client";
import {
  SOURCE_LABEL,
  count,
  hasReplied,
  isAbandoned,
  roomStatusOf,
  roomStatusText,
  subsShort,
  wasEmailed,
  type Derived,
} from "@/lib/creators/logic";
import type { Creator } from "@/lib/creators/types";
import {
  DIRECTIONS,
  PROGRESS,
  buildNetwork,
  tally,
  type NetLink,
  type NetNode,
  type Network,
  type Progress,
} from "@/lib/expand/graph";
import { layoutNetwork, type Layout } from "@/lib/expand/layout";

/**
 * One colour per step, decided by the same rules as List and In talks: emailed means `wasEmailed`,
 * replied means `hasReplied`, so the counts here add up to the ones on those pages.
 */
function progressOf(creator: Creator): Progress {
  if (isAbandoned(creator)) return "out";
  const status = roomStatusOf(creator);
  if (status === "live") return "live";
  if (status === "confirmed") return "won";
  // Paused after a reply stays with the people we are talking to, as on In talks.
  if (hasReplied(creator)) return "talking";
  if (wasEmailed(creator)) return "sent";
  if (status === "paused" || creator.outreach_call === "skip") return "out";
  return "pool";
}

const ORDER: Record<Progress, number> = { won: 0, live: 1, talking: 2, sent: 3, pool: 4, out: 5 };
const MAX_ZOOM = 6;

interface View {
  k: number;
  x: number;
  y: number;
}

const HOME: View = { k: 1, x: 0, y: 0 };

/** Which nodes and links light up for the node under the pointer (or the one pinned by a click). */
function lit(network: Network, active: number | null): { nodes: Set<number>; link: (link: NetLink) => boolean } | null {
  if (active == null) return null;
  const node = network.nodes[active];
  const nodes = new Set<number>([active]);
  if (node.kind === "creator") {
    for (const other of network.neighbours[active]) nodes.add(other);
    return { nodes, link: (link) => link.target === active };
  }
  for (const member of node.members) nodes.add(member);
  if (node.kind === "sub") {
    return { nodes, link: (link) => link.source === active || link.target === active };
  }
  for (const other of network.nodes) {
    if (other.kind === "sub" && other.direction === node.direction) nodes.add(other.index);
  }
  return {
    nodes,
    link: (link) => link.source === active || network.nodes[link.source].direction === node.direction,
  };
}

function Graph({
  network,
  layout,
  rows,
  hidden,
  pinned,
  onPin,
}: {
  network: Network;
  layout: Layout;
  rows: Map<string, Derived>;
  hidden: ReadonlySet<Progress>;
  pinned: number | null;
  onPin: (index: number | null) => void;
}) {
  const router = useRouter();
  const frame = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<View>(HOME);
  const [hover, setHover] = useState<number | null>(null);
  const tipBox = useRef<HTMLDivElement>(null);
  const pointer = useRef({ x: 0, y: 0 });
  const drag = useRef<{ x: number; y: number; view: View; moved: boolean } | null>(null);
  const { box, points, labels } = layout;

  /** Screen pixels per drawing unit, and where the drawing starts inside the frame. */
  const fit = useCallback(() => {
    const rect = frame.current?.getBoundingClientRect();
    if (!rect) return null;
    const scale = Math.min(rect.width / box.width, rect.height / box.height);
    return {
      rect,
      scale,
      left: rect.left + (rect.width - box.width * scale) / 2,
      top: rect.top + (rect.height - box.height * scale) / 2,
    };
  }, [box.height, box.width]);

  const zoomAt = useCallback(
    (factor: number, clientX?: number, clientY?: number) => {
      const at = fit();
      setView((current) => {
        const k = Math.min(MAX_ZOOM, Math.max(1, current.k * factor));
        if (k === 1) return HOME;
        // The point under the pointer stays put; with no pointer, the middle does.
        const px = at && clientX != null ? box.x + (clientX - at.left) / at.scale : box.x + box.width / 2;
        const py = at && clientY != null ? box.y + (clientY - at.top) / at.scale : box.y + box.height / 2;
        const ratio = k / current.k;
        return { k, x: px - (px - current.x) * ratio, y: py - (py - current.y) * ratio };
      });
    },
    [box.height, box.width, box.x, box.y, fit],
  );

  // Pinch or ctrl/cmd + wheel zooms; a plain wheel keeps scrolling the page.
  useEffect(() => {
    const element = frame.current;
    if (!element) return;
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      zoomAt(Math.exp(-event.deltaY * 0.01), event.clientX, event.clientY);
    };
    element.addEventListener("wheel", onWheel, { passive: false });
    return () => element.removeEventListener("wheel", onWheel);
  }, [zoomAt]);

  // The card follows the pointer without re-rendering the drawing on every move.
  const placeTip = useCallback(() => {
    const card = tipBox.current;
    const width = frame.current?.clientWidth ?? 0;
    if (!card) return;
    const { x: px, y: py } = pointer.current;
    const flip = px > width - 290;
    card.style.left = flip ? "auto" : `${px + 14}px`;
    card.style.right = flip ? `${width - px + 14}px` : "auto";
    card.style.top = `${py + 14}px`;
  }, []);
  useLayoutEffect(placeTip, [hover, placeTip]);

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    drag.current = { x: event.clientX, y: event.clientY, view, moved: false };
  };
  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const at = fit();
    if (at) {
      pointer.current = { x: event.clientX - at.rect.left, y: event.clientY - at.rect.top };
      placeTip();
    }
    const start = drag.current;
    if (!start || !at) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    if (!start.moved && Math.abs(dx) + Math.abs(dy) < 5) return;
    start.moved = true;
    if (start.view.k === 1) return;
    setView({ k: start.view.k, x: start.view.x + dx / at.scale, y: start.view.y + dy / at.scale });
  };
  const endDrag = () => {
    // Keep `moved` readable for the click that follows, then let go.
    const start = drag.current;
    window.setTimeout(() => {
      if (drag.current === start) drag.current = null;
    }, 0);
  };
  const dragged = () => Boolean(drag.current?.moved);

  const visible = (node: NetNode) => node.kind !== "creator" || !hidden.has(node.progress as Progress);
  const active = hover ?? pinned;
  const glow = useMemo(() => lit(network, active), [network, active]);
  const on = (index: number) => !glow || glow.nodes.has(index);

  const hovered = hover != null ? network.nodes[hover] : null;
  const hoveredRow = hovered?.creatorId ? rows.get(hovered.creatorId) : undefined;

  return (
    <div
      className="net"
      ref={frame}
      style={{ aspectRatio: `${box.width} / ${box.height}` }}
      data-zoomed={view.k > 1 ? "true" : undefined}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endDrag}
      onPointerLeave={() => {
        endDrag();
        setHover(null);
      }}
      onClick={() => {
        if (!dragged()) onPin(null);
      }}
    >
      <svg viewBox={`${box.x} ${box.y} ${box.width} ${box.height}`} role="img" aria-label="Where the creators on the list came from">
        <g transform={`translate(${view.x} ${view.y}) scale(${view.k})`}>
          <g className="links">
            {network.links.map((link, index) => {
              if (!visible(network.nodes[link.target])) return null;
              const from = points[link.source];
              const to = points[link.target];
              const bright = glow ? glow.link(link) && glow.nodes.has(link.target) : false;
              return (
                <line
                  key={index}
                  x1={from.x}
                  y1={from.y}
                  x2={to.x}
                  y2={to.y}
                  className={link.kind}
                  data-on={glow ? (bright ? "true" : "false") : undefined}
                />
              );
            })}
          </g>
          <g className="people">
            {network.nodes.map((node) => {
              if (node.kind !== "creator" || !visible(node)) return null;
              const point = points[node.index];
              return (
                <circle
                  key={node.key}
                  cx={point.x}
                  cy={point.y}
                  r={point.r}
                  className={`p ${node.progress}`}
                  data-on={glow ? (on(node.index) ? "true" : "false") : undefined}
                  onPointerEnter={() => setHover(node.index)}
                  onPointerLeave={() => setHover((current) => (current === node.index ? null : current))}
                  onClick={(event) => {
                    event.stopPropagation();
                    if (!dragged() && node.creatorId) router.push(creatorHref(node.creatorId));
                  }}
                />
              );
            })}
          </g>
          <g className="hubs">
            {network.nodes.map((node) => {
              if (node.kind === "creator") return null;
              const point = points[node.index];
              const label = labels[node.index];
              const members = node.members.filter((member) => visible(network.nodes[member])).length;
              return (
                <g
                  key={node.key}
                  className={`hub ${node.kind}${node.listed ? "" : " extra"}${members ? "" : " empty"}`}
                  data-on={glow ? (on(node.index) ? "true" : "false") : undefined}
                  data-pinned={pinned === node.index ? "true" : undefined}
                  onPointerEnter={() => setHover(node.index)}
                  onPointerLeave={() => setHover((current) => (current === node.index ? null : current))}
                  onClick={(event) => {
                    event.stopPropagation();
                    if (!dragged()) onPin(pinned === node.index ? null : node.index);
                  }}
                >
                  <circle cx={point.x} cy={point.y} r={point.r} />
                  {label ? (
                    <text x={label.x} y={label.y} textAnchor={label.anchor} className={node.direction === "field" && node.kind === "direction" ? "in" : undefined}>
                      {node.label}
                      {node.kind === "sub" ? <tspan> {members}</tspan> : null}
                    </text>
                  ) : null}
                </g>
              );
            })}
          </g>
        </g>
      </svg>
      <div className="zoom" onClick={(event) => event.stopPropagation()} onPointerDown={(event) => event.stopPropagation()}>
        <button type="button" aria-label="Zoom in" disabled={view.k >= MAX_ZOOM} onClick={() => zoomAt(1.5)}>
          +
        </button>
        <button type="button" aria-label="Zoom out" disabled={view.k <= 1} onClick={() => zoomAt(1 / 1.5)}>
          −
        </button>
        <button type="button" disabled={view.k === 1} onClick={() => setView(HOME)}>
          Reset
        </button>
      </div>
      {hovered ? (
        <div className="nettip" ref={tipBox}>
          {hoveredRow ? (
            <>
              <span className="who withava">
                <Avatar row={hoveredRow} size={36} />
                <span>
                  <b>{hoveredRow.creator.name}</b>
                  <span>{roomStatusText(hoveredRow.creator)}</span>
                </span>
              </span>
              <dl>
                {hoveredRow.creator.category ? (
                  <>
                    <dt>Category</dt>
                    <dd>{hoveredRow.creator.category}</dd>
                  </>
                ) : null}
                <dt>Subscribers</dt>
                <dd>{subsShort(hoveredRow.creator.subscribers) || "No data"}</dd>
                <dt>Median views</dt>
                <dd>{hoveredRow.creator.median_views ? count(hoveredRow.creator.median_views) : "Not measured"}</dd>
                <dt>Source</dt>
                <dd>
                  {hoveredRow.creator.source_detail ||
                    (hoveredRow.creator.source_type ? SOURCE_LABEL[hoveredRow.creator.source_type] : "No source")}
                </dd>
              </dl>
            </>
          ) : (
            <>
              <b>{hovered.label}</b>
              <TallyLine network={network} index={hovered.index} />
            </>
          )}
        </div>
      ) : null}
    </div>
  );
}

function TallyLine({ network, index }: { network: Network; index: number }) {
  const numbers = tally(network, index);
  if (numbers.found === 0) return <span className="tl">No one found yet</span>;
  const parts = [
    `Found ${numbers.found}`,
    numbers.pool ? `candidates ${numbers.pool}` : "",
    numbers.sent ? `waiting for reply ${numbers.sent}` : "",
    numbers.talking ? `in talks ${numbers.talking}` : "",
    numbers.won ? `confirmed ${numbers.won}` : "",
    numbers.live ? `live ${numbers.live}` : "",
    numbers.out ? `dropped or skipped ${numbers.out}` : "",
  ].filter(Boolean);
  return <span className="tl">{parts.join(", ")}</span>;
}

/** The YouTubers behind the pinned direction, field or brand. */
function Members({ network, index, rows, onClose }: { network: Network; index: number; rows: Map<string, Derived>; onClose: () => void }) {
  const node = network.nodes[index];
  const members = node.members
    .map((member) => network.nodes[member])
    .filter((member) => member.creatorId && rows.has(member.creatorId))
    .sort(
      (a, b) =>
        ORDER[a.progress as Progress] - ORDER[b.progress as Progress] || (b.views ?? 0) - (a.views ?? 0),
    );
  return (
    <section>
      <h2 className="sec nethead">
        {node.label}
        <span>{members.length}</span>
        <button type="button" onClick={onClose}>
          Close
        </button>
      </h2>
      <div className="sheet">
        {members.length === 0 ? <div className="empty">No one found yet.</div> : null}
        {members.map((member) => {
          const row = rows.get(member.creatorId as string) as Derived;
          return (
            <Link key={member.key} href={creatorHref(row.creator.id)} className="netrow">
              <span className="who withava">
                <Avatar row={row} />
                <span>
                  <b>{row.creator.name}</b>
                </span>
              </span>
              <span className="cat">{row.creator.category ?? ""}</span>
              <span className="num">{row.creator.median_views ? count(row.creator.median_views) : ""}</span>
              <span className={`st ${member.progress}`}>
                <i />
                {roomStatusText(row.creator)}
              </span>
            </Link>
          );
        })}
      </div>
    </section>
  );
}

/** One line per direction: how many of its fields or brands have led to anyone, how far those people got, and which brands have led to nobody yet. */
function DirectionTable({ network, pinned, onPin }: { network: Network; pinned: number | null; onPin: (index: number | null) => void }) {
  return (
    <div className="sheet nettab">
      <div className="nethd">
        <span>Direction</span>
        <span>With results</span>
        <span>Found</span>
        <span>Candidates</span>
        <span>Waiting for reply</span>
        <span>In talks</span>
        <span>Confirmed</span>
        <span>Live</span>
        <span>Dropped or skipped</span>
        <span>No one found yet</span>
      </div>
      {DIRECTIONS.map((direction) => {
        const hub = network.nodes.find((node) => node.kind === "direction" && node.direction === direction.id);
        if (!hub) return null;
        const subs = network.nodes.filter((node) => node.kind === "sub" && node.direction === direction.id && node.listed);
        const filled = subs.filter((node) => node.members.length > 0);
        const empty = subs.filter((node) => node.members.length === 0);
        const numbers = tally(network, hub.index);
        return (
          <button
            type="button"
            key={direction.id}
            className="netline"
            data-current={pinned === hub.index ? "true" : undefined}
            onClick={() => onPin(pinned === hub.index ? null : hub.index)}
          >
            <b>{direction.label}</b>
            <span>
              {subs.length ? `${filled.length} of ${subs.length} ${direction.id === "field" ? "fields" : "brands"}` : ""}
            </span>
            <span>{numbers.found}</span>
            <span>{numbers.pool}</span>
            <span>{numbers.sent}</span>
            <span>{numbers.talking}</span>
            <span>{numbers.won}</span>
            <span>{numbers.live}</span>
            <span>{numbers.out}</span>
            <span className="none">{empty.map((node) => node.label).join(", ")}</span>
          </button>
        );
      })}
    </div>
  );
}

export function ExpandPage() {
  const { rows, isLoading, isError, error } = useCreators();
  const [hidden, setHidden] = useState<ReadonlySet<Progress>>(new Set());
  const [pinnedKey, setPinnedKey] = useState<string | null>(null);

  const byId = useMemo(() => new Map(rows.map((row) => [row.creator.id, row])), [rows]);
  const network = useMemo(() => {
    const progress = new Map(rows.map((row) => [row.creator.id, progressOf(row.creator)]));
    return buildNetwork(
      rows.map((row) => row.creator),
      (id) => progress.get(id) ?? "pool",
    );
  }, [rows]);
  const layout = useMemo(() => layoutNetwork(network), [network]);

  const totals = useMemo(() => {
    const result: Record<Progress, number> = { pool: 0, sent: 0, talking: 0, won: 0, live: 0, out: 0 };
    for (const node of network.nodes) if (node.progress) result[node.progress] += 1;
    return result;
  }, [network]);

  // Pinned by key, so a refresh of the data keeps the same field or brand open.
  const pinned = useMemo(() => {
    if (!pinnedKey) return null;
    const node = network.nodes.find((item) => item.key === pinnedKey);
    return node ? node.index : null;
  }, [network, pinnedKey]);
  const pin = useCallback(
    (index: number | null) => setPinnedKey(index == null ? null : network.nodes[index].key),
    [network],
  );

  const toggle = (progress: Progress) =>
    setHidden((current) => {
      const next = new Set(current);
      if (next.has(progress)) next.delete(progress);
      else next.add(progress);
      return next;
    });

  return (
    <>
      <PageHead title="Sourcing progress" />
      {isLoading || isError ? (
        <LoadState isLoading={isLoading} isError={isError} error={error} />
      ) : (
        <>
          <div className="netkey">
            {PROGRESS.map((item) => (
              <button
                type="button"
                key={item.id}
                className={`k ${item.id}`}
                aria-pressed={!hidden.has(item.id)}
                onClick={() => toggle(item.id)}
              >
                <i />
                {item.label}
                <b>{totals[item.id]}</b>
              </button>
            ))}
            <span className="note">Bigger dots mean higher median views. Dashed rings are outside the agreed fields and brand lists.</span>
          </div>
          <Graph network={network} layout={layout} rows={byId} hidden={hidden} pinned={pinned} onPin={pin} />
          {pinned != null ? <Members network={network} index={pinned} rows={byId} onClose={() => pin(null)} /> : null}
          <DirectionTable network={network} pinned={pinned} onPin={pin} />
        </>
      )}
    </>
  );
}
