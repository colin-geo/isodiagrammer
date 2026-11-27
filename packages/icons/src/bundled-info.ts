/** Licence and attribution of the bundled packs (PLAN.md §8.3), shown on the Credits page. */
import type { IconPackInfo } from "@isodiagrammer/core";

export const BUNDLED_INFO = {
  "fontawesome-free": {
    name: "Font Awesome Free",
    version: "7.3.1",
    license: "CC BY 4.0",
    attribution: "Icons by Fonticons, Inc., CC BY 4.0",
    homepage: "https://fontawesome.com",
  },
  kubernetes: {
    name: "Kubernetes icons",
    version: "f9a2228",
    license: "Apache-2.0",
    attribution: "Kubernetes icons by The Kubernetes Authors, Apache-2.0",
    homepage: "https://github.com/kubernetes/community/tree/master/icons",
  },
} satisfies Record<string, IconPackInfo>;

export type BundledPackName = keyof typeof BUNDLED_INFO;
