/*
 * /rondo/:orgSlug — the authenticated, live Rondo experience for a squad (RX2/RX4).
 * Standalone (outside the console shell) so the app is full-screen; resolves the
 * org by slug, loads its real roster + availability + fixtures, and wires the live
 * backend actions (set availability, run the server draft) into RondoApp. Voting /
 * live-scoring / community stay local until their slices land.
 */
"use client";

import * as React from "react";
import { useParams, useRouter } from "next/navigation";
import "../../../styles/rondo-kit.css";
import { PitchsideApp } from "@/components/rondo/pitchside-app";
import {
  buildLiveSeed,
  availabilityMap,
  availabilityAtMap,
  matchRows,
  joinRequestRows,
  nextActionableMatch,
  computePlayerStats,
  matchPhaseOf,
  chatSeedRows,
} from "@saas/rondo-core";
import type { RondoLive } from "@saas/rondo-core";
import type { Availability, PollDeadlineKind } from "@saas/rondo-core";
import type { MatchPollResponse, PublicMatchDropout, PublicChatMessage } from "@saas/sdk";
import { useRequireAuth } from "@/lib/use-async";
import { useSession } from "@/lib/session";
import { useApiQuery, qk } from "@/lib/query";
import { useQuery, useQueries, useQueryClient } from "@tanstack/react-query";
import { wrap } from "@/lib/api";

// Live sync: player-facing surfaces (availability windows, rating rounds,
// match polls) change from manager actions elsewhere, so poll + revalidate on
// focus rather than requiring a manual refresh. Matches the squad chat's
// existing poll cadence (below).
const LIVE_POLL_MS = 8000;

export default function ConnectedRondoPage() {
  const params = useParams<{ orgSlug: string }>();
  const router = useRouter();
  const slug = params?.orgSlug ?? "";
  const ready = useRequireAuth();
  const { client } = useSession();
  const qc = useQueryClient();

  const orgs = useApiQuery(
    qk.orgs(),
    () => wrap(async () => (await client.organizations.list()).organizations),
    { enabled: ready },
  );
  const org = orgs.data?.find((o) => o.slug === slug);
  const orgId = org?.id;

  const roster = useApiQuery(
    orgId ? qk.roster(orgId) : ["roster", "pending"],
    () => wrap(async () => (await client.roster.list(orgId!)).players),
    { enabled: !!orgId, refetchInterval: LIVE_POLL_MS, refetchOnWindowFocus: true },
  );
  const availability = useApiQuery(
    orgId ? ["availability", orgId] : ["availability", "pending"],
    () => wrap(async () => (await client.availability.list(orgId!)).availability),
    { enabled: !!orgId, refetchInterval: LIVE_POLL_MS, refetchOnWindowFocus: true },
  );
  const fixtures = useApiQuery(
    orgId ? qk.fixtures(orgId) : ["fixtures", "pending"],
    () => wrap(async () => (await client.fixtures.list(orgId!)).matches),
    { enabled: !!orgId, refetchInterval: LIVE_POLL_MS, refetchOnWindowFocus: true },
  );
  // Manager-only surfaces — viewers get 404, so failures stay silent (no gate).
  const joinCode = useApiQuery(
    orgId ? ["join-code", orgId] : ["join-code", "pending"],
    () => wrap(async () => (await client.memberships.getJoinCode(orgId!)).code),
    { enabled: !!orgId },
  );
  const joinReqs = useApiQuery(
    orgId ? ["join-requests", orgId] : ["join-requests", "pending"],
    () => wrap(async () => (await client.memberships.listJoinRequests(orgId!)).joinRequests),
    { enabled: !!orgId, refetchInterval: LIVE_POLL_MS, refetchOnWindowFocus: true },
  );
  // v5: Rating Window v2 — deadline-aware open/close plus the latest closed
  // round's settled per-player deltas (docs/design/rondo-rating-window-spec.md).
  const ratingRound = useApiQuery(
    orgId ? ["rating-round", orgId] : ["rating-round", "pending"],
    () => wrap(async () => client.ratingRound.get(orgId!)),
    { enabled: !!orgId, refetchInterval: LIVE_POLL_MS, refetchOnWindowFocus: true },
  );
  // The caller's own claimed player (self-service availability); null when unclaimed.
  const myPlayer = useApiQuery(
    orgId ? ["my-player", orgId] : ["my-player", "pending"],
    () => wrap(async () => (await client.roster.mine(orgId!)).player),
    { enabled: !!orgId },
  );
  const myPlayerId = myPlayer.data?.id ?? null;
  const nextMatchId = nextActionableMatch(fixtures.data ?? [])?.id ?? null;
  // Pitch-fee ledger for the current match (manager-only; viewers get 404 → empty).
  const paymentsQuery = useApiQuery(
    nextMatchId ? ["payments", orgId, nextMatchId] : ["payments", "pending"],
    () => wrap(async () => (await client.fixtures.listPayments(orgId!, nextMatchId!)).payments),
    { enabled: !!orgId && !!nextMatchId },
  );
  const paymentsMap: Record<string, boolean> = {};
  for (const p of paymentsQuery.data ?? []) paymentsMap[p.playerId] = p.paid;

  // The caller's own account (v5 chat `mine` fallback for unclaimed accounts).
  // Same query key as the profile menu's own fetch (profile-menu.tsx) so the
  // two share a single cached request instead of double-fetching.
  const profile = useApiQuery(
    ["auth-profile"],
    () => wrap(async () => (await client.auth.getProfile()).user),
    { enabled: ready },
  );
  const mySubjectId = profile.data?.id ?? null;

  // v5: squad chat — polled like a live feed so new messages/reactions show
  // up without a manual refresh.
  const chatQuery = useQuery({
    queryKey: orgId ? ["chat", orgId] : ["chat", "pending"],
    queryFn: async () => {
      const r = await wrap(() => client.chat.listChat(orgId!));
      if (!r.ok) throw r.error;
      return r.data.messages;
    },
    enabled: !!orgId,
    refetchInterval: 5000,
  });

  // v5: org-wide settings (currently just the WhatsApp mirror toggle).
  const orgSettingsQuery = useApiQuery(
    orgId ? ["org-settings", orgId] : ["org-settings", "pending"],
    () => wrap(() => client.orgSettings.getSettings(orgId!)),
    { enabled: !!orgId, refetchInterval: LIVE_POLL_MS, refetchOnWindowFocus: true },
  );

  // v5: per-match polls, one query per match currently in `poll`/`finalizing`
  // (a dynamic list, so `useQueries` rather than a fixed set of `useApiQuery`
  // calls — the roster/count of such matches varies fixture to fixture).
  const fixturesData = fixtures.data ?? [];
  const pollMatchIds = fixturesData
    .filter((m) => matchPhaseOf(m.status) === "poll" || matchPhaseOf(m.status) === "finalizing")
    .map((m) => m.id);
  const pollQueries = useQueries({
    queries: pollMatchIds.map((matchId) => ({
      queryKey: ["poll", orgId, matchId] as const,
      queryFn: async () => {
        const r = await wrap(() => client.polls.getMatchPoll(orgId!, matchId));
        if (!r.ok) throw r.error;
        return r.data;
      },
      enabled: !!orgId,
      refetchInterval: LIVE_POLL_MS,
      refetchOnWindowFocus: true,
    })),
  });
  const pollsMap: Record<string, MatchPollResponse> = {};
  pollMatchIds.forEach((matchId, i) => {
    const data = pollQueries[i]?.data;
    if (data) pollsMap[matchId] = data;
  });

  // v5: drop-outs for matches still open to them (`scheduled`/`draft`) — same
  // dynamic-list shape as the poll queries above.
  const dropoutMatchIds = fixturesData
    .filter((m) => matchPhaseOf(m.status) === "scheduled" || matchPhaseOf(m.status) === "draft")
    .map((m) => m.id);
  const dropoutQueries = useQueries({
    queries: dropoutMatchIds.map((matchId) => ({
      queryKey: ["dropouts", orgId, matchId] as const,
      queryFn: async () => {
        const r = await wrap(() => client.dropouts.listDropouts(orgId!, matchId));
        if (!r.ok) throw r.error;
        return r.data.dropouts;
      },
      enabled: !!orgId,
      refetchInterval: LIVE_POLL_MS,
      refetchOnWindowFocus: true,
    })),
  });
  const dropoutsFlat: PublicMatchDropout[] = dropoutQueries.flatMap((q) => q.data ?? []);

  // Live backend handlers — memoised so RondoApp's hook keeps a stable reference.
  const live = React.useMemo<RondoLive>(() => {
    if (!orgId) return {};
    return {
      setAvailability: (playerId: string, state: Availability) => {
        void wrap(() => client.availability.set(orgId, playerId, { state })).then(() =>
          qc.invalidateQueries({ queryKey: ["availability", orgId] }),
        );
      },
      draft: async (playerIds: string[]) => {
        const res = await wrap(() => client.draft.run(orgId, { playerIds, teamCount: 2 }));
        if (!res.ok || res.data.teams.length < 2) return null;
        const [home, away] = res.data.teams;
        return {
          homeIds: home!.players.map((p) => p.id),
          awayIds: away!.players.map((p) => p.id),
        };
      },
      setCaptain: (playerId: string) => {
        void wrap(() => client.roster.setCaptain(orgId, playerId)).then(() =>
          qc.invalidateQueries({ queryKey: qk.roster(orgId) }),
        );
      },
      releasePlayer: (playerId: string) => {
        void wrap(() => client.roster.release(orgId, playerId)).then(() =>
          qc.invalidateQueries({ queryKey: qk.roster(orgId) }),
        );
      },
      approveJoin: (requestId: string) => {
        void wrap(() => client.memberships.approveJoinRequest(orgId, requestId)).then(() => {
          void qc.invalidateQueries({ queryKey: ["join-requests", orgId] });
          void qc.invalidateQueries({ queryKey: qk.roster(orgId) });
        });
      },
      declineJoin: (requestId: string) => {
        void wrap(() => client.memberships.declineJoinRequest(orgId, requestId)).then(() =>
          qc.invalidateQueries({ queryKey: ["join-requests", orgId] }),
        );
      },
      castVotes: (playerId: string, votes: Record<string, number>) => {
        void wrap(() => client.roster.castVotes(orgId, playerId, { votes })).then(() =>
          qc.invalidateQueries({ queryKey: qk.roster(orgId) }),
        );
      },
      addPlayer: async (input: { name: string; position: string; email?: string | null; phone?: string | null }) => {
        // Attributes omitted → the server seeds a default OVR-60 strength.
        const r = await wrap(() =>
          client.roster.scout(orgId, {
            name: input.name,
            position: input.position as "GK" | "DEF" | "MID" | "FWD" | "ALL",
            ...(input.email ? { email: input.email } : {}),
            ...(input.phone ? { phone: input.phone } : {}),
          }),
        );
        if (r.ok) {
          await qc.invalidateQueries({ queryKey: qk.roster(orgId) });
          return { ok: true };
        }
        return { ok: false, message: r.error.message || "Couldn't add the player. Try again." };
      },
      leaveTeam: () => {
        void wrap(() => client.memberships.leave(orgId)).then((r) => {
          if (!r.ok) return;
          void qc.invalidateQueries({ queryKey: qk.orgs() });
          router.replace("/rondo");
        });
      },
      openRound: (resetScores: boolean, deadline?: PollDeadlineKind) => {
        void wrap(() => client.ratingRound.open(orgId, { resetScores, ...(deadline ? { deadline } : {}) })).then(() => {
          void qc.invalidateQueries({ queryKey: ["rating-round", orgId] });
          if (resetScores) void qc.invalidateQueries({ queryKey: qk.roster(orgId) });
        });
      },
      closeRound: () => {
        void wrap(() => client.ratingRound.close(orgId)).then(() =>
          qc.invalidateQueries({ queryKey: ["rating-round", orgId] }),
        );
      },
      rotateCode: () => {
        void wrap(() => client.memberships.rotateJoinCode(orgId)).then(() =>
          qc.invalidateQueries({ queryKey: ["join-code", orgId] }),
        );
      },
      setPlayerScore: (playerId: string, attributes: Record<string, number>) => {
        void wrap(() => client.roster.update(orgId, playerId, { attributes })).then(() =>
          qc.invalidateQueries({ queryKey: qk.roster(orgId) }),
        );
      },
      startMatch: (matchId: string) => {
        void wrap(() => client.fixtures.update(orgId, matchId, { status: "live" })).then(() =>
          qc.invalidateQueries({ queryKey: qk.fixtures(orgId) }),
        );
      },
      saveTeams: (matchId, teamA, teamB, opts) => {
        const toTeam = (t: { name: string; players: { id: string; name: string; position: string; rating: number }[] }) => ({
          name: t.name,
          players: t.players.map((p) => ({
            id: p.id,
            name: p.name,
            position: p.position as "GK" | "DEF" | "MID" | "FWD" | "ALL",
            rating: p.rating,
          })),
        });
        void wrap(() =>
          client.fixtures.update(orgId, matchId, {
            teamA: toTeam(teamA),
            teamB: toTeam(teamB),
            ...(opts?.status ? { status: opts.status } : {}),
          }),
        ).then(() => qc.invalidateQueries({ queryKey: qk.fixtures(orgId) }));
      },
      recordResult: (matchId: string, scoreA: number, scoreB: number) => {
        void wrap(() => client.fixtures.update(orgId, matchId, { scoreA, scoreB, status: "played" })).then(() =>
          qc.invalidateQueries({ queryKey: qk.fixtures(orgId) }),
        );
      },
      claimPlayer: async (playerId: string) => {
        const r = await wrap(() => client.roster.claim(orgId, playerId));
        if (r.ok) {
          await qc.invalidateQueries({ queryKey: ["my-player", orgId] });
          await qc.invalidateQueries({ queryKey: qk.roster(orgId) });
        }
        return r.ok;
      },
      claimMine: async () => {
        const r = await wrap(() => client.roster.claimMine(orgId));
        if (r.ok) {
          await qc.invalidateQueries({ queryKey: ["my-player", orgId] });
          await qc.invalidateQueries({ queryKey: qk.roster(orgId) });
          return { ok: true };
        }
        return { ok: false, message: r.error.message || "Couldn't set up your profile. Try again." };
      },
      setMyAvailability: (state: Availability) => {
        if (!myPlayerId) return;
        void wrap(() => client.availability.set(orgId, myPlayerId, { state })).then(() =>
          qc.invalidateQueries({ queryKey: ["availability", orgId] }),
        );
      },
      setPayment: (playerId: string, paid: boolean) => {
        if (!nextMatchId) return;
        void wrap(() => client.fixtures.setPayment(orgId, nextMatchId, playerId, { paid })).then(() =>
          qc.invalidateQueries({ queryKey: ["payments", orgId, nextMatchId] }),
        );
      },
      schedule: async ({ scheduledAt, venue }) => {
        // Auto-balance the available squad into two sides, then persist the
        // fixture with the chosen venue. Voting-blended ratings drive the draft.
        const draftRes = await wrap(() => client.draft.run(orgId, { teamCount: 2 }));
        if (!draftRes.ok || draftRes.data.teams.length < 2) return false;
        const [a, b] = draftRes.data.teams;
        const res = await wrap(() =>
          client.fixtures.schedule(orgId, {
            scheduledAt,
            teamA: { name: a!.name, players: a!.players },
            teamB: { name: b!.name, players: b!.players },
            venue,
          }),
        );
        if (res.ok) await qc.invalidateQueries({ queryKey: qk.fixtures(orgId) });
        return res.ok;
      },
      // ── v5 additions ──
      scheduleWithPoll: async ({ times, turfs, deadline }) => {
        const res = await wrap(() => client.fixtures.schedule(orgId, { poll: { times, turfs, deadline } }));
        if (res.ok) await qc.invalidateQueries({ queryKey: qk.fixtures(orgId) });
        return res.ok ? { ok: true } : { ok: false, message: res.error.message || "Couldn't publish the poll. Try again." };
      },
      votePoll: async (matchId: string, optionIds: string[]) => {
        const res = await wrap(() => client.polls.setPollVotes(orgId, matchId, { optionIds }));
        if (res.ok) await qc.invalidateQueries({ queryKey: ["poll", orgId, matchId] });
        return res.ok ? { ok: true } : { ok: false, message: res.error.message || "Couldn't save your vote. Try again." };
      },
      closePoll: async (matchId: string) => {
        const res = await wrap(() => client.polls.closePoll(orgId, matchId));
        if (res.ok) {
          await qc.invalidateQueries({ queryKey: ["poll", orgId, matchId] });
          await qc.invalidateQueries({ queryKey: qk.fixtures(orgId) });
        }
        return res.ok ? { ok: true } : { ok: false, message: res.error.message || "Couldn't close the poll. Try again." };
      },
      finalizeMatch: async (matchId: string, timeOptionId: string, turfOptionId: string) => {
        const res = await wrap(() => client.polls.finalizeMatch(orgId, matchId, { timeOptionId, turfOptionId }));
        if (res.ok) {
          await qc.invalidateQueries({ queryKey: ["poll", orgId, matchId] });
          await qc.invalidateQueries({ queryKey: qk.fixtures(orgId) });
        }
        return res.ok ? { ok: true } : { ok: false, message: res.error.message || "Couldn't finalize the match. Try again." };
      },
      sendChat: async (body: string) => {
        // Optimistic: paint the bubble instantly, then reconcile with the
        // POST response — no waiting on the 5s poll round-trip. cancelQueries
        // stops an in-flight poll refetch from clobbering the optimistic row.
        const tempId = `temp-${crypto.randomUUID()}`;
        const optimistic: PublicChatMessage = {
          id: tempId,
          kind: "text",
          body,
          matchId: null,
          authorPlayerId: myPlayerId,
          authorSubjectId: mySubjectId,
          authorName: null,
          reactions: {},
          createdAt: new Date().toISOString(),
        };
        await qc.cancelQueries({ queryKey: ["chat", orgId] });
        qc.setQueryData<PublicChatMessage[]>(["chat", orgId], (old) => [optimistic, ...(old ?? [])]);
        const res = await wrap(() => client.chat.postChat(orgId, { body }));
        if (res.ok) {
          const real = res.data.message;
          // Upsert: drop the temp (and any duplicate of the real row a poll may
          // have raced in) and prepend the confirmed message.
          qc.setQueryData<PublicChatMessage[]>(["chat", orgId], (old) => [
            real,
            ...(old ?? []).filter((m) => m.id !== tempId && m.id !== real.id),
          ]);
        } else {
          qc.setQueryData<PublicChatMessage[]>(["chat", orgId], (old) => (old ?? []).filter((m) => m.id !== tempId));
        }
        return res.ok ? { ok: true } : { ok: false, message: res.error.message || "Couldn't send. Try again." };
      },
      reactChat: async (messageId: string, emoji: string) => {
        // Optimistic toggle keyed on the subject id (what the backend stores),
        // reconciled with the server's canonical reactions on success.
        const meKey = mySubjectId ?? myPlayerId ?? "me";
        await qc.cancelQueries({ queryKey: ["chat", orgId] });
        qc.setQueryData<PublicChatMessage[]>(["chat", orgId], (old) =>
          (old ?? []).map((m) => {
            if (m.id !== messageId) return m;
            const list = m.reactions[emoji] ?? [];
            const nextList = list.includes(meKey) ? list.filter((k) => k !== meKey) : [...list, meKey];
            const reactions = { ...m.reactions, [emoji]: nextList };
            if (nextList.length === 0) delete reactions[emoji];
            return { ...m, reactions };
          }),
        );
        const res = await wrap(() => client.chat.reactChat(orgId, messageId, { emoji }));
        if (res.ok) {
          const real = res.data.message;
          qc.setQueryData<PublicChatMessage[]>(["chat", orgId], (old) =>
            (old ?? []).map((m) => (m.id === messageId ? real : m)),
          );
        } else {
          await qc.invalidateQueries({ queryKey: ["chat", orgId] });
        }
        return res.ok ? { ok: true } : { ok: false, message: res.error.message || "Couldn't react. Try again." };
      },
      loadOlderChat: async (before: string, beforeId: string) => {
        const res = await wrap(() => client.chat.listChat(orgId, { before, beforeId }));
        return res.ok ? chatSeedRows(res.data.messages) : [];
      },
      dropOut: async (matchId: string, reason: string) => {
        const res = await wrap(() => client.dropouts.setDropout(orgId, matchId, { reason }));
        if (res.ok) await qc.invalidateQueries({ queryKey: ["dropouts", orgId, matchId] });
        return res.ok ? { ok: true } : { ok: false, message: res.error.message || "Couldn't record the drop-out. Try again." };
      },
      undoDropout: async (matchId: string) => {
        const res = await wrap(() => client.dropouts.undoDropout(orgId, matchId));
        if (res.ok) await qc.invalidateQueries({ queryKey: ["dropouts", orgId, matchId] });
        return res.ok ? { ok: true } : { ok: false, message: res.error.message || "Couldn't undo the drop-out. Try again." };
      },
      resolveDropout: async (matchId: string, playerId: string, replacementPlayerId?: string) => {
        const res = await wrap(() =>
          client.dropouts.resolveDropout(orgId, matchId, playerId, replacementPlayerId ? { replacementPlayerId } : {}),
        );
        if (res.ok) {
          await qc.invalidateQueries({ queryKey: ["dropouts", orgId, matchId] });
          if (res.data.match) await qc.invalidateQueries({ queryKey: qk.fixtures(orgId) });
        }
        return res.ok ? { ok: true } : { ok: false, message: res.error.message || "Couldn't resolve the drop-out. Try again." };
      },
      setWhatsappBridge: async (on: boolean) => {
        const res = await wrap(() => client.orgSettings.setSettings(orgId, { whatsappBridge: on }));
        if (res.ok) await qc.invalidateQueries({ queryKey: ["org-settings", orgId] });
        return res.ok ? { ok: true } : { ok: false, message: res.error.message || "Couldn't update settings. Try again." };
      },
      setMemberRole: async (memberId: string, role: "admin" | "viewer") => {
        const res = await wrap(() => client.memberships.setMemberRole(orgId, memberId, { role }));
        if (res.ok) await qc.invalidateQueries({ queryKey: qk.members(orgId) });
        return res.ok ? { ok: true } : { ok: false, message: res.error.message || "Couldn't update their role. Try again." };
      },
    };
  }, [orgId, client, qc, router, myPlayerId, mySubjectId, nextMatchId]);

  const loading =
    !ready ||
    orgs.loading ||
    (orgId != null && (roster.loading || availability.loading || fixtures.loading));

  if (loading) return <RondoBoot label="Loading your squad…" />;
  // A stale bookmark, a squad the caller left, or a typo'd slug. This used to
  // render a label and nothing else — no dock, no header, no link — so the
  // only way out was the browser's Back button or editing the URL.
  if (!org || !orgId) {
    return (
      <RondoBoot label={`No squad found for “${slug}”.`}>
        <button
          type="button"
          onClick={() => router.replace("/rondo")}
          className="rk-press"
          style={{ height: 46, padding: "0 20px", borderRadius: 14, background: "var(--rk-green)", border: "none", color: "var(--rk-on-brand)", fontFamily: "inherit", fontSize: 14, fontWeight: 700, cursor: "pointer" }}
        >
          Back to your teams
        </button>
      </RondoBoot>
    );
  }

  // Role comes from the backend: the org list carries the caller's org-scoped
  // role. owner/admin manage the squad; everyone else is a player. (Falls back
  // to the manager-only join-code probe if an older API omits the role.)
  const roleFromList = (org as { role?: string } | undefined)?.role?.toLowerCase();
  const isManager = roleFromList
    ? ["owner", "admin", "manager"].includes(roleFromList)
    : joinCode.data != null;

  const seed = buildLiveSeed({
    orgName: org.name,
    players: roster.data ?? [],
    isManager,
    availability: availabilityMap(availability.data ?? []),
    availabilityAt: availabilityAtMap(availability.data ?? []),
    matches: matchRows(fixtures.data ?? []),
    nextMatch: nextActionableMatch(fixtures.data ?? []),
    playerStats: computePlayerStats(fixtures.data ?? []),
    myPlayerId,
    mySubjectId,
    payments: paymentsMap,
    ...(joinCode.data ? { joinCode: joinCode.data } : {}),
    joinRequests: joinRequestRows(joinReqs.data ?? []),
    votingOpen: ratingRound.data?.status === "open",
    ...(ratingRound.data ? { ratingRound: ratingRound.data } : {}),
    chat: chatQuery.data ?? [],
    polls: pollsMap,
    dropouts: dropoutsFlat,
    dropoutMatches: fixturesData,
    ...(orgSettingsQuery.data ? { orgSettings: orgSettingsQuery.data } : {}),
    live,
  });

  const teamNav = {
    teams: (orgs.data ?? []).map((o) => ({ slug: o.slug, name: o.name, crest: (o.name.trim()[0] ?? "R").toUpperCase(), role: o.role })),
    currentSlug: slug,
    onSelect: (s: string) => router.push(`/rondo/${s}`),
    onCreate: () => router.push("/rondo/new"),
    onJoin: () => router.push("/rondo/join"),
  };

  return <PitchsideApp seed={seed} role={isManager ? "manager" : "player"} teamNav={teamNav} />;
}

function RondoBoot({ label, children }: { label: string; children?: React.ReactNode }) {
  return (
    <div className="rk" style={{ minHeight: "100dvh", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 16, padding: 24, textAlign: "center", background: "var(--rk-surface)" }}>
      <div style={{ width: 56, height: 56, borderRadius: 17, background: "var(--rk-ink)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 26, fontWeight: 700, color: "var(--rk-on-ink)" }}>R</div>
      <div style={{ fontFamily: "var(--font-jbmono), ui-monospace, monospace", fontSize: 12, color: "rgba(var(--rk-ink-rgb),.5)", letterSpacing: ".5px" }}>{label}</div>
      {children}
    </div>
  );
}
