/*
 * /rondo/start — kept as a redirect only. This route used to be a second
 * create-or-join fork, separate from the one on the /rondo hub and drawn in a
 * different visual language, so a new user could meet the same choice twice
 * and an existing member could be dropped onto a "welcome, you have no squad"
 * page by a Back button. The fork now lives on /rondo itself (Hub5's first-run
 * state); this path stays alive so old links and bookmarks still land
 * somewhere sensible.
 */
"use client";

import * as React from "react";
import { useRouter } from "next/navigation";

export default function RondoStartPage() {
  const router = useRouter();
  React.useEffect(() => {
    router.replace("/rondo");
  }, [router]);
  return null;
}
