import { ref, watch, type Ref } from "vue";
import { currentUserSub } from "@/auth/userManager";
import { useRecipeStore } from "@/store/recipeStore";

/**
 * `sub` der Sitzung für Entwürfe und Fotos je Nutzer (7.1): `undefined`,
 * solange er noch nicht gelesen ist, `null` ohne Sitzung. Nimmt
 * `store.userSub`, sobald `loadAllOnce` ihn setzt (Kaltstart: anfangs `null`);
 * bis dahin liest es die gespeicherte Sitzung selbst.
 */
export function useSessionSub(): Ref<string | null | undefined> {
  const store = useRecipeStore();
  const sub = ref<string | null | undefined>(store.userSub ?? undefined);
  if (sub.value === undefined) {
    void currentUserSub()
      .catch(() => null)
      .then((s) => {
        // Inzwischen aus dem Store gesetzt: der gilt
        if (sub.value === undefined) sub.value = s ?? null;
      });
  }
  watch(
    () => store.userSub,
    (s) => {
      if (s) sub.value = s;
    },
  );
  return sub;
}
