/**
 * Dauerhaften Speicher erst für angemeldete Nutzer anfragen (12.8,
 * Nacharbeit 1): sobald der `sub` bekannt ist und die aktuelle Route nicht
 * öffentlich ist (`meta.public`: Callback, geteilte Rezepte). Anonyme
 * Besucher eines geteilten Links legen nichts ab; Firefox fragt bei
 * `persist()` nach (unbestätigt). Einmal je Seitenladen und nur ohne
 * `persisted()` sorgt `requestPersistentStorage`.
 */

import { watch, type Ref } from "vue";
import type { RouteLocationNormalizedLoaded } from "vue-router";
import { requestPersistentStorage } from "@/js/storageQuota";

export function usePersistentStorage(
  sub: Ref<string | null>,
  route: RouteLocationNormalizedLoaded,
): void {
  let asked = false;
  watch(
    () =>
      !!sub.value &&
      // Erst eine aufgelöste Route zählt (beim Kaltstart noch keine)
      route.matched.length > 0 &&
      !route.meta.public,
    (ready) => {
      if (!ready || asked) return;
      asked = true;
      void requestPersistentStorage();
    },
    { immediate: true },
  );
}
