"use client";

import * as React from "react";

/**
 * Registers the service worker.
 *
 * @serwist/next builds and serves sw.js but does not inject a registration
 * call into the App Router, so without this the worker exists at /sw.js and is
 * never installed — the app looks installable (valid manifest, icons, an
 * offline-capable worker sitting right there) while actually failing to install
 * and never caching anything. Registering explicitly is also easier to reason
 * about than build-time injection.
 */
export function ServiceWorkerRegistration() {
  React.useEffect(() => {
    if (process.env.NODE_ENV !== "production") return;
    if (!("serviceWorker" in navigator)) return;

    // Registering after load keeps the worker's own fetches from competing
    // with the page's critical resources for bandwidth on a first visit.
    const register = () => {
      navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => {
        // A failed registration costs offline support, nothing more — every
        // conversion still runs. Not worth surfacing to the user.
      });
    };

    if (document.readyState === "complete") {
      register();
      return;
    }

    window.addEventListener("load", register, { once: true });
    return () => window.removeEventListener("load", register);
  }, []);

  return null;
}
