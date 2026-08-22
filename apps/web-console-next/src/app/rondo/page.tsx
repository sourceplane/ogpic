/*
 * /rondo — the Rondo entry gate (Feature 1). Signed out → the Rondo-branded
 * sign-in / sign-up (Google + email). Signed in → the teams hub, which lists
 * every squad the caller belongs to and, when they belong to none, *is* the
 * first-run create-or-join fork (Feature 2). That fork used to live on a
 * second page at /rondo/start in a different visual language; there is one
 * create-or-join screen now, and /rondo/start redirects here. The token-free
 * preview is at /rondo/demo.
 */
"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import "../../styles/rondo-kit.css";
import { RondoLogin } from "@/components/rondo/rondo-login";
import { Hub5 } from "@/components/rondo/v5/hub5";
import { useSession } from "@/lib/session";
import { qk } from "@/lib/query";
import { wrap } from "@/lib/api";

export default function RondoEntryPage() {
  const router = useRouter();
  const { token, client, setToken } = useSession();
  const qc = useQueryClient();
  const [ready, setReady] = React.useState(false);

  // Avoid a flash of the login while the stored token hydrates.
  React.useEffect(() => setReady(true), []);

  // Raw useQuery (not useApiQuery) so we can read `isFetching`/`isSuccess` and
  // force a fresh fetch on every mount: returning to this page must re-check
  // membership rather than trust a possibly-stale cache. That stale-cache read
  // was what flashed the create/join fork at members who already had a squad.
  const orgsQuery = useQuery({
    queryKey: qk.orgs(),
    queryFn: async () => {
      const r = await wrap(async () => (await client.organizations.list()).organizations);
      if (!r.ok) throw r.error;
      return r.data;
    },
    enabled: !!token,
    refetchOnMount: "always",
    refetchOnWindowFocus: true,
    staleTime: 0,
  });

  const teams = orgsQuery.data ?? [];

  // The signed-in account panel for the hub (profile photo, name, email,
  // settings, sign out) — the piece the teams page was missing.
  const profileQuery = useQuery({
    queryKey: ["auth-profile"],
    queryFn: async () => {
      const r = await wrap(async () => (await client.auth.getProfile()).user);
      if (!r.ok) throw r.error;
      return r.data;
    },
    enabled: !!token,
  });

  const onSignOut = React.useCallback(async () => {
    try {
      await client.auth.logout();
    } catch {
      /* session may already be gone */
    }
    setToken(null);
    qc.clear();
    router.replace("/rondo");
  }, [client, setToken, qc, router]);

  // Latch: once we've seen at least one squad this session, never show the
  // first-run fork again — a later transient empty/stale read (app resume,
  // revalidation) must not greet a member with "welcome to Rondo".
  const hadTeamsRef = React.useRef(false);
  if (teams.length > 0) hadTeamsRef.current = true;

  if (!ready) return <RondoBoot />;
  if (!token) return <RondoLogin />;
  // An empty list only means "no squads yet" once the fetch has settled at
  // least once; until then (or if we've seen squads before and this read came
  // back empty) hold the boot screen rather than flash the first-run fork.
  if (teams.length === 0 && (!orgsQuery.isSuccess || hadTeamsRef.current)) {
    return <RondoBoot label="Finding your squad…" />;
  }

  // Signed in: the teams hub (design 2a) — every squad the member belongs to,
  // their account panel on top, and the create/join fork, which opens out into
  // the full first-run screen when the list is empty.
  const email = profileQuery.data?.email ?? null;
  const name = profileQuery.data?.displayName || (email ? email.split("@")[0]! : "You");
  return (
    <div className="rk" style={{ minHeight: "100dvh", background: "var(--rk-surface)", maxWidth: 430, margin: "0 auto", position: "relative", paddingTop: "env(safe-area-inset-top)", boxSizing: "border-box" }}>
      <Hub5
        teams={teams.map((o) => ({ slug: o.slug, name: o.name, role: o.role }))}
        onOpen={(slug) => router.replace(`/rondo/${slug}`)}
        onCreate={() => router.push("/rondo/new")}
        onJoin={() => router.push("/rondo/join")}
        account={{ name, email, onSignOut }}
      />
    </div>
  );
}

function RondoBoot({ label = "" }: { label?: string }) {
  return (
    <div className="rk" style={{ minHeight: "100dvh", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 16, background: "var(--rk-surface)" }}>
      <div style={{ width: 56, height: 56, borderRadius: 17, background: "var(--rk-ink)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 26, fontWeight: 700, color: "var(--rk-on-ink)" }}>R</div>
      {label && <div style={{ fontFamily: "var(--font-jbmono), ui-monospace, monospace", fontSize: 12, color: "rgba(var(--rk-ink-rgb),.5)", letterSpacing: ".5px" }}>{label}</div>}
    </div>
  );
}
