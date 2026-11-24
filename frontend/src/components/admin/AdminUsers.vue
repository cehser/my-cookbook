<script setup lang="ts">
import { ref, computed, onMounted } from "vue";
import { adminApi, type AdminUser } from "@/api/admin";
import { apiDetail } from "@/components/admin/apiDetail";
import { roleLabel, sameUser, storeRole } from "@/auth/role";
import { writeSettings } from "@/js/offlineCache";
import { useConfirm } from "@/composables/useConfirm";
import { useToast } from "@/composables/useToast";
import { useRecipeStore } from "@/store/recipeStore";
import { formatDate } from "@/js/formatDate";

type UserEntry = AdminUser & { saving: boolean };

/** Rangfolge für „Herabstufen“: niedriger Index = weniger Rechte. */
const ROLE_ORDER = ["pending", "readonly", "editor", "admin"] as const;
/** Rollen zum Freischalten (ohne `pending`). */
const GRANT_ROLES = ["readonly", "editor", "admin"] as const;

const store = useRecipeStore();
const { toast } = useToast();
const { confirm } = useConfirm();

const users = ref<UserEntry[]>([]);
const usersLoading = ref(false);
const usersError = ref<string | null>(null);

const pendingUsers = computed(() =>
  users.value.filter((u) => u.role === "pending"),
);
const members = computed(() => users.value.filter((u) => u.role !== "pending"));

onMounted(loadUsers);

async function loadUsers() {
  usersLoading.value = true;
  usersError.value = null;
  try {
    users.value = (await adminApi.listUsers()).map((u) => ({
      ...u,
      saving: false,
    }));
  } catch {
    usersError.value = "Nutzer konnten nicht geladen werden.";
  } finally {
    usersLoading.value = false;
  }
}

function fullName(u: AdminUser): string {
  return (
    [u.given_name, u.family_name].filter(Boolean).join(" ") || u.display_name
  );
}

function isSelf(u: AdminUser): boolean {
  return sameUser(u.oidc_sub, store.userSub);
}

function isDowngrade(from: string, to: string): boolean {
  return (
    ROLE_ORDER.indexOf(to as (typeof ROLE_ORDER)[number]) <
    ROLE_ORDER.indexOf(from as (typeof ROLE_ORDER)[number])
  );
}

/** Rückfrage bei Herabstufung und beim eigenen Konto; sonst sofort. */
async function confirmChange(user: UserEntry, newRole: string) {
  const self = isSelf(user);
  if (!self && !isDowngrade(user.role, newRole)) return true;
  const name = fullName(user);
  return confirm({
    title: self
      ? `Eigene Rolle auf „${roleLabel(newRole)}“ ändern?`
      : `${name} auf „${roleLabel(newRole)}“ herabstufen?`,
    text: self
      ? "Du verlierst danach den Zugang zur Verwaltung. Zurückstufen kann dich nur jemand anderes mit der Rolle „Verwalten“."
      : `${name} verliert Rechte, die „${roleLabel(user.role)}“ erlaubt.`,
    confirmLabel: self ? "Rolle ändern" : "Herabstufen",
    cancelLabel: "Rolle behalten",
    danger: true,
  });
}

async function changeRole(user: UserEntry, newRole: string, ev?: Event) {
  const select = ev?.target as HTMLSelectElement | undefined;
  const oldRole = user.role;
  // Auswahl zurücksetzen (das Select hat schon den neuen Wert); das Select
  // der Wartenden steht dann wieder auf „Freischalten als …“
  const resetSelect = () => {
    if (select) select.value = oldRole === "pending" ? "" : oldRole;
  };
  if (newRole === oldRole) return;
  if (!(await confirmChange(user, newRole))) {
    resetSelect();
    return;
  }
  user.role = newRole;
  user.saving = true;
  try {
    await adminApi.updateRole(user.oidc_sub, newRole);
  } catch (e) {
    user.role = oldRole;
    resetSelect();
    // Klartext des Servers, etwa 409 beim letzten Admin
    toast(
      "Rolle nicht geändert: " + apiDetail(e, (e as Error).message || "Fehler"),
      "danger",
    );
    return;
  } finally {
    user.saving = false;
  }
  toast(`${fullName(user)}: ${roleLabel(newRole)}`, "success");
  if (isSelf(user)) applyOwnRole(newRole);
}

/**
 * Eigene Rolle nach bestätigtem `PUT` verbindlich übernehmen: Store (Oberfläche),
 * IDB-Cache und localStorage (Guards). Kein Neuladen über `/me/settings`: Fällt
 * das aus, käme aus dem Cache wieder die alte Rolle. Die Verwaltung verlässt
 * die Seite selbst, sobald `store.settings.role` nicht mehr admin ist.
 */
function applyOwnRole(role: string) {
  store.settings = { ...store.settings, role };
  writeSettings(store.settings).catch(() => {
    /* Cache nicht schreibbar: die nächste Server-Antwort gilt */
  });
  if (store.userSub) storeRole(store.userSub, role);
}
</script>

<template>
  <div>
    <div v-if="usersLoading" class="admin-hint">Lade Nutzer…</div>
    <div v-else-if="usersError" class="admin-error">{{ usersError }}</div>
    <template v-else>
      <template v-if="pendingUsers.length">
        <h3 class="section-label">Wartet auf Freigabe</h3>
        <ul class="admin-card admin-list admin-pending mb-3">
          <li v-for="u in pendingUsers" :key="u.oidc_sub" class="admin-row">
            <div class="admin-row-main">
              <div class="admin-row-title">{{ fullName(u) }}</div>
              <div class="admin-row-sub">
                {{ u.email || u.display_name }} · seit
                {{ formatDate(u.created_at) }}
              </div>
            </div>
            <!-- Natives Select: auf dem iPhone die Systemauswahl -->
            <select
              class="form-select admin-select admin-select-primary"
              :aria-label="`${fullName(u)} freischalten als`"
              value=""
              :disabled="u.saving"
              @change="
                changeRole(
                  u,
                  ($event.target as HTMLSelectElement).value,
                  $event,
                )
              "
            >
              <option value="" disabled>Freischalten als …</option>
              <option v-for="r in GRANT_ROLES" :key="r" :value="r">
                {{ roleLabel(r) }}
              </option>
            </select>
          </li>
        </ul>
      </template>

      <h3 class="section-label">Mitglieder</h3>
      <p v-if="!members.length" class="admin-hint">Noch keine Mitglieder.</p>
      <ul v-else class="admin-card admin-list">
        <li v-for="u in members" :key="u.oidc_sub" class="admin-row">
          <div class="admin-row-main">
            <div class="admin-row-title">
              {{ fullName(u) }}
              <span v-if="isSelf(u)" class="admin-row-sub">(du)</span>
            </div>
            <div class="admin-row-sub">
              {{ u.email || u.display_name }}
              <template v-if="u.last_login">
                · zuletzt {{ formatDate(u.last_login) }}</template
              >
            </div>
          </div>
          <select
            class="form-select admin-select"
            :aria-label="`Rolle von ${fullName(u)}`"
            :value="u.role"
            :disabled="u.saving"
            @change="
              changeRole(u, ($event.target as HTMLSelectElement).value, $event)
            "
          >
            <option v-for="r in ROLE_ORDER" :key="r" :value="r">
              {{ roleLabel(r) }}
            </option>
          </select>
        </li>
      </ul>
    </template>
  </div>
</template>
