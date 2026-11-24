import { ref, watch, type Ref } from "vue";
import {
  DRAFT_PREFIX,
  draftUuidOf,
  draftVisibleTo,
  parseDraft,
} from "@/composables/useDraft";

/** Entwurf auf Home (Abschnitt „Entwürfe“). */
export interface DraftInfo {
  uuid: string;
  /** Neues, noch nie gespeichertes Rezept (7.1) */
  isNew: boolean;
  /** Titel im Entwurf (leer bei neuem Rezept ohne Titel) */
  name: string;
}

/** Zähler für Entwürfe, die außerhalb des Editors entstehen (KI-Import, W.66). */
const revision = ref(0);

/**
 * Ein Entwurf entstand ohne Editor (KI-Import bei geschlossenem Dialog):
 * offene Übersichten lesen neu. Der Editor meldet seine Entwürfe nicht, Home
 * ist währenddessen nicht offen.
 */
export function notifyDraftsChanged() {
  revision.value++;
}

/**
 * Entwürfe in localStorage (`draft:…`), nur die des angemeldeten Nutzers
 * (`sub`) und Altbestand ohne Nutzer. Je Rezept ein Eintrag. `refresh()`
 * liest neu; ein später bekannter Nutzer (Kaltstart: `store.userSub` erst nach
 * `loadAllOnce`) und `notifyDraftsChanged` lesen ebenfalls neu.
 */
export function useDraftIndex(sub: Ref<string | null | undefined>): {
  drafts: Ref<DraftInfo[]>;
  hasDraft: (uuid: string) => boolean;
  refresh: () => void;
} {
  const drafts = ref<DraftInfo[]>(scan());

  function scan(): DraftInfo[] {
    const byUuid = new Map<string, DraftInfo>();
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (!key?.startsWith(DRAFT_PREFIX)) continue;
        const uuid = draftUuidOf(key);
        const stored = localStorage.getItem(key);
        if (!uuid || stored === null) continue;
        const entry = parseDraft(stored);
        if (entry && !draftVisibleTo(entry, sub.value)) continue;
        // Der eigene Schlüssel geht dem Altschlüssel vor
        if (byUuid.has(uuid) && !entry?.sub) continue;
        byUuid.set(uuid, {
          uuid,
          isNew: entry?.isNew === true,
          name: entry?.recipe.recipe_name?.trim() ?? "",
        });
      }
    } catch {
      // localStorage unavailable
    }
    return [...byUuid.values()];
  }

  watch([sub, revision], refresh);

  function hasDraft(uuid: string): boolean {
    return drafts.value.some((d) => d.uuid === uuid);
  }

  function refresh() {
    drafts.value = scan();
  }

  return { drafts, hasDraft, refresh };
}
