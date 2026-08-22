/*
 * Hub5 — the v5 "Your teams" screen. A slim account header (profile photo,
 * name, email, sign out) sits above the real focus of the page: a clean,
 * tappable list of every squad the member belongs to with a MANAGER/PLAYER
 * chip, then a compact New-team / Join row. Used full-screen by the /rondo
 * entry page and in-shell by RondoApp5's "switch team" hub — the account
 * header only renders when an `account` is supplied (the /rondo entry).
 *
 * With no squads yet it *is* the first-run screen: the same two choices,
 * opened out into the full create/join fork with the role each one puts you in
 * ("you'll be the manager" / "you'll join as a player"). There used to be a
 * second page at /rondo/start doing exactly this in a different visual
 * language; the fork lives here now so there is one create-or-join screen in
 * the product rather than two.
 */
"use client";

import * as React from "react";
import { initials } from "@saas/rondo-core";
import { C5, ink, Icon, MONO } from "./kit5";
import { Pressable, Stagger } from "./anim5";

export interface HubTeam {
  slug: string;
  name: string;
  role?: string | undefined;
  /** Mono meta line under the name, e.g. "42 MEMBERS · 2 MATCHES LIVE".
   *  Optional: the /rondo org list has no counts to build it from. */
  meta?: string | undefined;
}

/** The signed-in account shown in the hub header. */
export interface AccountInfo {
  name: string;
  email: string | null;
  onSignOut: () => void;
}

const CREST_COLORS = [C5.green, C5.rust, C5.blue, "#7C3AED", "#0EA5E9"];

function crestOf(name: string): string {
  return (name.trim()[0] ?? "R").toUpperCase();
}

function isManagerRole(role?: string): boolean {
  return role === "owner" || role === "admin";
}

function AccountHeader({ name, email, onSignOut }: AccountInfo) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "4px 0 2px" }}>
      <div
        style={{
          width: 44,
          height: 44,
          borderRadius: "50%",
          background: C5.sage,
          border: `2.5px solid ${C5.gold}`,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          fontSize: 14,
          fontWeight: 700,
          color: C5.ink,
          flex: "none",
        }}
      >
        {initials(name)}
      </div>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: 15, fontWeight: 700, color: C5.ink, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          {name}
        </div>
        {email && (
          <div style={{ fontFamily: MONO, fontSize: 9, color: ink(0.45), marginTop: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            {email}
          </div>
        )}
      </div>
      <Pressable
        onClick={onSignOut}
        title="Sign out"
        style={{
          display: "flex",
          alignItems: "center",
          gap: 6,
          height: 34,
          padding: "0 12px",
          borderRadius: 12,
          background: "rgba(var(--rk-rust-rgb),.08)",
          border: "1px solid rgba(var(--rk-rust-rgb),.28)",
          color: C5.rust,
          cursor: "pointer",
          flex: "none",
        }}
      >
        <Icon name="logout" size={14} color={C5.rust} />
        <span style={{ fontSize: 11.5, fontWeight: 700 }}>Sign out</span>
      </Pressable>
    </div>
  );
}

export function Hub5({
  teams,
  currentSlug,
  onOpen,
  onCreate,
  onJoin,
  account,
}: {
  teams: HubTeam[];
  currentSlug?: string | undefined;
  onOpen: (slug: string) => void;
  onCreate: () => void;
  onJoin: () => void;
  /** When set, renders the account header (profile photo, name, email, sign
   *  out) — used by the standalone /rondo entry page. */
  account?: AccountInfo | undefined;
}) {
  // No squads yet — the hub becomes the first-run create-or-join fork.
  const first = teams.length === 0;
  return (
    <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column", overflow: "hidden", background: C5.surface }}>
      <div style={{ flex: 1, minHeight: 0, overflowY: "auto", padding: "18px 22px calc(20px + env(safe-area-inset-bottom))" }}>
        {account && <AccountHeader {...account} />}

        <div style={{ marginTop: account ? 18 : 4 }}>
          {first ? (
            <>
              <div style={{ fontFamily: MONO, fontSize: 10, letterSpacing: 1.5, color: ink(0.45) }}>WELCOME TO RONDO</div>
              <div style={{ marginTop: 10, fontSize: 30, fontWeight: 700, letterSpacing: -0.9, color: C5.ink, lineHeight: 1.12 }}>
                How do you want
                <br />
                to start?
              </div>
              <div style={{ marginTop: 8, fontSize: 13.5, color: ink(0.55) }}>You can always do both later.</div>
            </>
          ) : (
            <>
              <div style={{ fontSize: 26, fontWeight: 700, letterSpacing: -0.9, color: C5.ink }}>Your teams</div>
              <div style={{ marginTop: 4, fontSize: 12.5, color: ink(0.58) }}>Pick a team, create one, or join with a code.</div>
            </>
          )}
        </div>

        <div style={{ marginTop: 16, display: "flex", flexDirection: "column", gap: 10 }}>
          <Stagger style={{ flex: "none" }}>
            {teams.map((t, i) => {
              const manager = isManagerRole(t.role);
              const current = t.slug === currentSlug;
              // The canvas gives the manager's own club the brand crest and
              // tints the rest from the palette, so a list of squads still
              // reads apart at a glance.
              const crest = manager ? "var(--rk-crest-team)" : CREST_COLORS[i % CREST_COLORS.length]!;
              // The canvas's mono meta line ("42 MEMBERS · 2 MATCHES LIVE").
              // Only a caller with a loaded VM can supply real counts, so the
              // line falls back to marking the open team and is otherwise
              // omitted rather than showing invented numbers.
              const metaLine = t.meta ?? (current ? "CURRENT TEAM" : null);
              return (
                <Pressable
                  key={t.slug}
                  onClick={() => onOpen(t.slug)}
                  style={{
                    borderRadius: 20,
                    background: "var(--rk-row-grad)",
                    border: current ? `1.5px solid ${C5.green}` : `1px solid ${ink(0.1)}`,
                    boxShadow: current ? "0 6px 18px -10px rgba(var(--rk-green-rgb),.5)" : "var(--rk-row-sheen)",
                    padding: 16,
                    display: "flex",
                    alignItems: "center",
                    gap: 13,
                    cursor: "pointer",
                  }}
                >
                  <div
                    style={{
                      width: 48,
                      height: 48,
                      borderRadius: 15,
                      background: crest,
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      fontSize: 17,
                      fontWeight: 700,
                      color: C5.onBrand,
                      flex: "none",
                    }}
                  >
                    {crestOf(t.name)}
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 16, fontWeight: 700, color: C5.ink, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                      {t.name}
                    </div>
                    {metaLine && <div style={{ fontFamily: MONO, fontSize: 9, color: ink(0.58), marginTop: 2 }}>{metaLine}</div>}
                  </div>
                  <span
                    style={{
                      fontFamily: MONO,
                      fontSize: 8.5,
                      fontWeight: 700,
                      padding: "4px 9px",
                      borderRadius: 10,
                      background: manager ? "rgba(var(--rk-gold-rgb),.18)" : "rgba(var(--rk-green-rgb),.12)",
                      color: manager ? C5.goldText : C5.green,
                      flex: "none",
                    }}
                  >
                    {manager ? "MANAGER" : "PLAYER"}
                  </span>
                  <span style={{ fontSize: 13, color: ink(0.42), flex: "none" }}>›</span>
                </Pressable>
              );
            })}
          </Stagger>

          {first ? (
            <FirstRunFork onCreate={onCreate} onJoin={onJoin} />
          ) : (
            <div style={{ display: "flex", gap: 10, marginTop: 6 }}>
              <Pressable
                onClick={onCreate}
                ariaLabel="Create a team — you'll be its manager"
                style={{ flex: 1, borderRadius: 20, background: "var(--rk-crest-team)", padding: "18px 16px", cursor: "pointer", position: "relative", overflow: "hidden" }}
              >
                <div aria-hidden style={{ position: "absolute", right: -30, top: -30, width: 110, height: 110, border: "2px solid rgba(255,255,255,.18)", borderRadius: "50%" }} />
                <Icon name="plus" size={20} color={C5.onBrand} stroke={2.2} />
                <div style={{ fontSize: 15, fontWeight: 700, color: C5.onBrand, marginTop: 10 }}>Create a team</div>
                <div style={{ fontSize: 11, color: "rgba(255,255,255,.65)", marginTop: 3 }}>You&rsquo;ll be its manager</div>
              </Pressable>
              <Pressable
                onClick={onJoin}
                ariaLabel="Join a team with a code or invite link"
                style={{ flex: 1, borderRadius: 20, background: C5.card, border: `2px dashed ${ink(0.15)}`, padding: "18px 16px", cursor: "pointer" }}
              >
                <Icon name="link" size={20} color={C5.ink} stroke={2} />
                <div style={{ fontSize: 15, fontWeight: 700, color: C5.ink, marginTop: 10 }}>Join a team</div>
                <div style={{ fontSize: 11, color: ink(0.58), marginTop: 3 }}>Code or invite link</div>
              </Pressable>
            </div>
          )}
        </div>

        {first && (
          <div style={{ paddingTop: 22, textAlign: "center", fontFamily: MONO, fontSize: 9.5, color: ink(0.4) }}>
            YOU CAN BE IN SEVERAL SQUADS AT ONCE
          </div>
        )}
      </div>
    </div>
  );
}

/* ── first run ────────────────────────────────────────────────────────────
 * The two choices, opened out. This is the screen a brand-new account lands
 * on, so each card leads with the role it puts you in rather than the action —
 * "manager" and "player" are what a new user is actually choosing between.
 */
function FirstRunFork({ onCreate, onJoin }: { onCreate: () => void; onJoin: () => void }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14, marginTop: 6 }}>
      {/* create — manager */}
      <Pressable
        onClick={onCreate}
        ariaLabel="Create a team — you'll be the manager"
        style={{ borderRadius: 22, background: "var(--rk-crest-team)", padding: "22px 20px", color: C5.onBrand, position: "relative", overflow: "hidden", cursor: "pointer" }}
      >
        <div aria-hidden style={{ position: "absolute", right: -40, top: -40, width: 140, height: 140, border: "2px solid rgba(255,255,255,.16)", borderRadius: "50%" }} />
        <div aria-hidden style={{ position: "absolute", right: 4, top: 4, width: 66, height: 66, border: "2px solid rgba(255,255,255,.12)", borderRadius: "50%" }} />
        <div style={{ display: "flex", alignItems: "center", gap: 9 }}>
          <div style={{ width: 34, height: 34, borderRadius: 11, background: "rgba(255,255,255,.16)", display: "flex", alignItems: "center", justifyContent: "center", flex: "none" }}>
            <Icon name="plus" size={18} color={C5.onBrand} stroke={2.4} />
          </div>
          <span style={{ fontFamily: MONO, fontSize: 8.5, fontWeight: 700, letterSpacing: 1.4, padding: "4px 9px", borderRadius: 9, background: "rgba(255,255,255,.16)" }}>
            YOU&rsquo;LL BE THE MANAGER
          </span>
        </div>
        <div style={{ fontSize: 21, fontWeight: 700, letterSpacing: -0.4, marginTop: 14 }}>Create a team</div>
        <div style={{ fontSize: 12.5, color: "rgba(255,255,255,.78)", lineHeight: 1.45, marginTop: 6, maxWidth: 260 }}>
          Name your club, set the format, invite players. You schedule matches and draft the sides.
        </div>
        <div style={{ marginTop: 16, display: "inline-flex", alignItems: "center", gap: 7, height: 40, padding: "0 16px", borderRadius: 20, background: C5.surface, color: C5.ink, fontSize: 13, fontWeight: 700 }}>
          Set up my club →
        </div>
      </Pressable>

      {/* join — player */}
      <Pressable
        onClick={onJoin}
        ariaLabel="Join a team with a code — you'll join as a player"
        style={{ borderRadius: 22, background: C5.card, border: `1px solid ${ink(0.12)}`, padding: "22px 20px", cursor: "pointer" }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 9 }}>
          <div style={{ width: 34, height: 34, borderRadius: 11, background: "rgba(var(--rk-green-rgb),.12)", display: "flex", alignItems: "center", justifyContent: "center", flex: "none" }}>
            <Icon name="link" size={17} color={C5.green} stroke={2.2} />
          </div>
          <span style={{ fontFamily: MONO, fontSize: 8.5, fontWeight: 700, letterSpacing: 1.4, padding: "4px 9px", borderRadius: 9, background: ink(0.06), color: ink(0.6) }}>
            YOU&rsquo;LL JOIN AS A PLAYER
          </span>
        </div>
        <div style={{ fontSize: 21, fontWeight: 700, letterSpacing: -0.4, marginTop: 14, color: C5.ink }}>Join with a code</div>
        <div style={{ fontSize: 12.5, color: ink(0.55), lineHeight: 1.45, marginTop: 6, maxWidth: 260 }}>
          Got an invite from your captain? Enter the code and you&rsquo;re on the pitch.
        </div>
        <div style={{ marginTop: 16, display: "inline-flex", alignItems: "center", gap: 7, height: 40, padding: "0 16px", borderRadius: 20, border: `1.5px solid ${C5.ink}`, color: C5.ink, fontSize: 13, fontWeight: 700 }}>
          Enter code →
        </div>
      </Pressable>
    </div>
  );
}
