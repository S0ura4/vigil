"use client";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";

type Card = { id: string; name: string; search: string; node: ReactNode };
type Group = { id: string; head: ReactNode; foot?: ReactNode; ids: string[] };

const PinIcon = ({ on }: { on: boolean }) => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill={on ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M9 3h6l-1 6 4 4H6l4-4-1-6Z" /><path d="M12 13v8" />
  </svg>
);
const Grip = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
    {[6, 12, 18].flatMap((y) => [9, 15].map((x) => <circle key={`${x}-${y}`} cx={x} cy={y} r="1.6" />))}
  </svg>
);

/**
 * Overview cards with per-user pins and drag-to-reorder.
 * Pinned cards: your order, drag to rearrange. Others: automatic order (worst first).
 * With groups, each group gets its own section: pinned cards come first inside it and there is no dragging.
 * Drag a card into the pinned area to pin it, out of it to unpin. Arrow keys on the handle move it too.
 */
export function SortableGrid({ cards, initialPinned, dragEnabled, groups }: { cards: Card[]; initialPinned: string[]; dragEnabled: boolean; groups?: Group[] }) {
  const byId = new Map(cards.map((c) => [c.id, c]));
  const [pinned, setPinned] = useState(() => initialPinned.filter((id) => byId.has(id)));
  const [dragId, setDragId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [q, setQ] = useState("");
  const searchRef = useRef<HTMLInputElement>(null);
  // "/" jumps to search (unless you're already typing somewhere).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (e.key === "/" && !/input|textarea|select/i.test(t.tagName) && !t.isContentEditable) { e.preventDefault(); searchRef.current?.focus(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
  const matches = (id: string) => !terms.length || terms.every((t) => byId.get(id)!.search.includes(t));
  const canDrag = dragEnabled && !terms.length && !groups;
  const others = cards.filter((c) => !pinned.includes(c.id)).map((c) => c.id); // keep the server's worst-first order

  // ---- FLIP: remember where cards were, animate them to where they land.
  const els = useRef(new Map<string, HTMLElement>());
  const before = useRef(new Map<string, DOMRect>());
  const snapshot = () => { before.current = new Map([...els.current].map(([id, el]) => [id, el.getBoundingClientRect()])); };
  useLayoutEffect(() => {
    if (!before.current.size) return;
    for (const [id, el] of els.current) {
      const a = before.current.get(id);
      if (!a || id === dragId) continue;
      const b = el.getBoundingClientRect();
      const dx = a.left - b.left, dy = a.top - b.top;
      if (dx || dy) el.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }], { duration: 200, easing: "cubic-bezier(.2,.7,.2,1)" });
    }
    before.current = new Map();
  });

  // Pins that exist but aren't on screen (filtered out / another tab) must survive every save.
  const hiddenPins = useRef(initialPinned.filter((id) => !byId.has(id)));
  async function save(next: string[]) {
    setSaving(true);
    const ids = [...next, ...hiddenPins.current.filter((id) => !next.includes(id))];
    await fetch("/api/prefs/pins", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ ids }) }).catch(() => {});
    setSaving(false);
  }
  const apply = (next: string[], persist = true) => { snapshot(); setPinned(next); if (persist) void save(next); };
  const togglePin = (id: string) => apply(pinned.includes(id) ? pinned.filter((x) => x !== id) : [...pinned, id]);

  // ---- Pointer drag (mouse + touch) from the handle.
  const drag = useRef<{ id: string; ghost: HTMLElement; dx: number; dy: number; order: string[] } | null>(null);
  function onPointerDown(e: React.PointerEvent, id: string) {
    if (!canDrag || e.button !== 0) return;
    const el = els.current.get(id);
    if (!el) return;
    e.preventDefault();
    const r = el.getBoundingClientRect();
    const ghost = el.cloneNode(true) as HTMLElement;
    Object.assign(ghost.style, { position: "fixed", left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px`, margin: "0", zIndex: "90", pointerEvents: "none" });
    ghost.classList.add("sort-ghost");
    document.body.appendChild(ghost);
    drag.current = { id, ghost, dx: e.clientX - r.left, dy: e.clientY - r.top, order: pinned };
    setDragId(id);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp, { once: true });
    window.addEventListener("pointercancel", onUp, { once: true });
  }
  function onMove(e: PointerEvent) {
    const d = drag.current;
    if (!d) return;
    d.ghost.style.left = `${e.clientX - d.dx}px`;
    d.ghost.style.top = `${e.clientY - d.dy}px`;
    const under = document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null;
    const zone = under?.closest<HTMLElement>("[data-zone]")?.dataset.zone;
    const overId = under?.closest<HTMLElement>("[data-sort-id]")?.dataset.sortId;
    let next = d.order;
    if (zone === "pinned") {
      const without = d.order.filter((x) => x !== d.id);
      let at = overId && overId !== d.id ? without.indexOf(overId) : without.length;
      if (at < 0) at = without.length;
      if (overId && overId !== d.id) {
        const r = els.current.get(overId)!.getBoundingClientRect();
        if (e.clientX > r.left + r.width / 2 || e.clientY > r.bottom - 4) at += 1; // drop after when past the middle
      }
      next = [...without.slice(0, at), d.id, ...without.slice(at)];
    } else if (zone === "others") {
      next = d.order.filter((x) => x !== d.id);
    }
    if (next.join() !== d.order.join()) { d.order = next; snapshot(); setPinned(next); }
  }
  function onUp() {
    const d = drag.current;
    window.removeEventListener("pointermove", onMove);
    if (!d) return;
    const el = els.current.get(d.id);
    const to = el?.getBoundingClientRect();
    if (to) {
      const a = d.ghost.animate([{ left: d.ghost.style.left, top: d.ghost.style.top }, { left: `${to.left}px`, top: `${to.top}px` }], { duration: 160, easing: "ease-out" });
      a.onfinish = () => d.ghost.remove();
    } else d.ghost.remove();
    drag.current = null;
    setDragId(null);
    if (d.order.join() !== initialPinnedRef.current.join()) { initialPinnedRef.current = d.order; void save(d.order); }
  }
  const initialPinnedRef = useRef(pinned);

  function onKey(e: React.KeyboardEvent, id: string) {
    const i = pinned.indexOf(id);
    if (i < 0) return;
    const dir = e.key === "ArrowUp" || e.key === "ArrowLeft" ? -1 : e.key === "ArrowDown" || e.key === "ArrowRight" ? 1 : 0;
    if (!dir) return;
    e.preventDefault();
    const j = Math.max(0, Math.min(pinned.length - 1, i + dir));
    if (i === j) return;
    const next = [...pinned];
    next.splice(i, 1);
    next.splice(j, 0, id);
    initialPinnedRef.current = next;
    apply(next);
    requestAnimationFrame(() => els.current.get(id)?.querySelector<HTMLButtonElement>(".sort-grip")?.focus());
  }

  const item = (id: string, isPinned: boolean) => {
    const c = byId.get(id)!;
    return (
      <div key={id} data-sort-id={id} className={`sort-item${isPinned ? " pinned" : ""}${dragId === id ? " placeholder" : ""}`}
        ref={(el) => { if (el) els.current.set(id, el); else els.current.delete(id); }}>
        {c.node}
        <div className="sort-tools">
          <button type="button" className={`sort-pin${isPinned ? " on" : ""}`} onClick={() => togglePin(id)} aria-pressed={isPinned}
            aria-label={isPinned ? `Unpin ${c.name}` : `Pin ${c.name}`} title={isPinned ? "Unpin" : "Pin to top"}><PinIcon on={isPinned} /></button>
          {canDrag && (
            <button type="button" className="sort-grip" aria-label={`Move ${c.name}${isPinned ? " (arrow keys)" : ""}`} title="Drag to reorder"
              onPointerDown={(e) => onPointerDown(e, id)} onKeyDown={(e) => onKey(e, id)}><Grip /></button>
          )}
        </div>
      </div>
    );
  };

  const shownPinned = pinned.filter(matches);
  const shownOthers = others.filter(matches);
  const showPinZone = shownPinned.length > 0 || dragId !== null || (pinned.length > 0 && !terms.length);
  return (
    <div className={`sortable${dragId ? " dragging" : ""}`}>
      <div className="site-search">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
        <input ref={searchRef} className="input" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search sites by name, domain or tag" aria-label="Search sites" />
        {q ? <span className="dim site-count">{shownPinned.length + shownOthers.length} of {cards.length}</span> : <span className="kbd" aria-hidden>/</span>}
      </div>
      {groups?.map((g) => {
        const ids = [...shownPinned, ...shownOthers].filter((id) => g.ids.includes(id));
        if (terms.length && !ids.length) return null;
        return (
          <section key={g.id} className="srv-group">
            {g.head}
            {ids.length > 0 && <div className="grid sort-zone">{ids.map((id) => item(id, pinned.includes(id)))}</div>}
            {!terms.length && g.foot}
          </section>
        );
      })}
      {!groups && showPinZone && (
        <>
          <div className="sort-head"><span>Pinned</span>{canDrag && <span className="dim">drag ⋮⋮ to reorder{saving ? " · saving…" : ""}</span>}</div>
          <div className="grid sort-zone pinned-zone" data-zone="pinned">
            {shownPinned.map((id) => item(id, true))}
            {shownPinned.length === 0 && <div className="sort-drop">Drop here to pin</div>}
          </div>
          {shownOthers.length > 0 && <div className="sort-head"><span>All sites</span><span className="dim">worst first</span></div>}
        </>
      )}
      {!groups && <div className="grid sort-zone" data-zone="others">{shownOthers.map((id) => item(id, false))}</div>}
      {terms.length > 0 && shownPinned.length + shownOthers.length === 0 && <div className="card empty">No site matches “{q}”.</div>}
    </div>
  );
}
