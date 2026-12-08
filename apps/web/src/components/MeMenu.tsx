"use client";
import { useEffect, useRef, useState } from "react";
import { IconLogout, IconUser } from "./Icons";

/** Phones only (CSS hides it on desktop): the avatar in the bottom dock opens Account + Sign out. */
export function MeMenu({ username, role }: { username: string; role: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("pointerdown", close); document.removeEventListener("keydown", esc); };
  }, [open]);
  return (
    <div className={`me-menu${open ? " open" : ""}`} ref={ref}>
      <button type="button" className="me-btn" aria-haspopup="menu" aria-expanded={open} aria-label="Profile" onClick={() => setOpen((v) => !v)}>
        <span className="avatar" aria-hidden>{username.slice(0, 1).toUpperCase()}</span>
      </button>
      {open && (
        <div className="me-pop" role="menu">
          <div className="me-id">
            <span className="avatar" aria-hidden>{username.slice(0, 1).toUpperCase()}</span>
            <div style={{ minWidth: 0 }}><div className="me-name">{username}</div><span className={`pill role-${role}`}>{role}</span></div>
          </div>
          <a href="/account" role="menuitem"><IconUser className="nav-icon" />Account</a>
          <form method="post" action="/api/auth/logout">
            <button type="submit" role="menuitem"><IconLogout className="nav-icon" />Sign out</button>
          </form>
        </div>
      )}
    </div>
  );
}
