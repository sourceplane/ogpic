/*
 * NativeBoot — a render-null client component mounted once in the Rondo route
 * layout. It applies setup that should span every Rondo page (login, hub, the
 * app): edge-to-edge full-screen via the Capacitor StatusBar overlay (no-op in
 * a normal browser / PWA), and the theme.
 *
 * The theme part matters in the browser too: the layout's inline boot script
 * only tints the browser chrome when a theme has been *stored*, so a viewer on
 * the default "system" setting got the generic console's theme-color above a
 * Rondo surface. Applying it on mount fixes that, and the watcher keeps it
 * right when the OS flips light↔dark mid-session.
 */
"use client";

import * as React from "react";
import { useFullscreen } from "./v5/native5";
import { initTheme, watchSystemTheme } from "./theme";

export function NativeBoot(): null {
  useFullscreen();
  React.useEffect(() => {
    initTheme();
    return watchSystemTheme();
  }, []);
  return null;
}
