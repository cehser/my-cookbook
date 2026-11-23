<script setup lang="ts">
import { computed, ref, useId, watch } from "vue";
import AppSheet from "@/components/common/AppSheet.vue";
import { useRecipeStore } from "@/store/recipeStore";
import { collectTags, findTag, pickerList, toggleTag } from "@/js/tags";

/**
 * Tag-Auswahl als Sheet (Konzept 4.3, Skizze 5.4): Suche, vorhandene Tags
 * mit Häkchen, „neu anlegen“, ausgewählte als Chips. Vorschläge aus den
 * geladenen Rezepten (`store.recipes`, auch offline). Gleiche Schreibung
 * wird ohne Rücksicht auf Groß-/Kleinschreibung erkannt, die vorhandene
 * Schreibweise gilt.
 *
 * Meldet jede Änderung sofort über `v-model:selected`; der Aufrufer
 * entscheidet, wann gespeichert wird (Editor: mit „Speichern“; Karte, U.14:
 * z. B. beim Schließen per `setRecipeTags`).
 */
const props = withDefaults(
  defineProps<{
    /** Vorschläge; ohne Angabe die Tags aller geladenen Rezepte */
    suggestions?: string[];
  }>(),
  { suggestions: undefined },
);

const open = defineModel<boolean>("open", { required: true });
const selected = defineModel<string[]>("selected", { required: true });

const store = useRecipeStore();
const query = ref("");
const searchId = useId();

const known = computed(() => props.suggestions ?? collectTags(store.recipes));
const list = computed(() =>
  pickerList(known.value, selected.value, query.value),
);
const isSelected = (tag: string) => !!findTag(selected.value, tag);

/** „‚…‘ neu anlegen“ nur ohne gleichnamigen Treffer */
const newTag = computed(() => {
  const q = query.value.trim();
  if (!q) return "";
  return findTag(known.value, q) || findTag(selected.value, q) ? "" : q;
});

// Jedes Öffnen beginnt ohne Suchtext
watch(open, (value) => {
  if (value) query.value = "";
});

function toggle(tag: string) {
  selected.value = toggleTag(selected.value, tag, known.value);
}

function create() {
  if (!newTag.value) return;
  toggle(newTag.value);
  query.value = "";
}

/** Enter: gleichnamigen Tag umschalten, sonst neu anlegen */
function onEnter() {
  const exact = findTag(list.value, query.value);
  if (exact) {
    toggle(exact);
    query.value = "";
  } else create();
}
</script>

<template>
  <AppSheet
    v-model:open="open"
    title="Tags"
    icon="bi-tags"
    :initial-focus="`#${searchId}`"
  >
    <label :for="searchId" class="visually-hidden">Tag suchen</label>
    <div class="tag-search">
      <i class="bi bi-search" aria-hidden="true"></i>
      <input
        :id="searchId"
        v-model="query"
        type="search"
        class="form-control"
        placeholder="Suchen oder neu anlegen"
        autocomplete="off"
        enterkeyhint="done"
        @keydown.enter.prevent="onEnter"
      />
    </div>

    <ul class="tag-list" aria-label="Tags">
      <li v-for="tag in list" :key="tag">
        <button
          type="button"
          class="tag-option"
          role="checkbox"
          :aria-checked="isSelected(tag)"
          @click="toggle(tag)"
        >
          <i
            class="bi tag-check"
            :class="isSelected(tag) ? 'bi-check-lg' : ''"
            aria-hidden="true"
          ></i>
          <span>{{ tag }}</span>
        </button>
      </li>
      <li v-if="newTag">
        <button type="button" class="tag-option tag-new" @click="create">
          <i class="bi bi-plus-lg tag-check" aria-hidden="true"></i>
          <span>„{{ newTag }}“ als neuen Tag anlegen</span>
        </button>
      </li>
      <li v-if="!list.length && !newTag" class="tag-empty">
        Noch keine Tags. Namen eingeben, um einen anzulegen.
      </li>
    </ul>

    <template #footer>
      <div v-if="selected.length" class="tag-selected">
        <span class="tag-selected-label">Ausgewählt</span>
        <div class="tag-chips">
          <button
            v-for="tag in selected"
            :key="tag"
            type="button"
            class="tag-chip"
            :aria-label="`Tag ${tag} entfernen`"
            @click="toggle(tag)"
          >
            {{ tag }} <i class="bi bi-x" aria-hidden="true"></i>
          </button>
        </div>
      </div>
      <button
        type="button"
        class="btn btn-primary w-100 tag-done"
        @click="open = false"
      >
        Fertig
      </button>
    </template>
  </AppSheet>
</template>

<style scoped>
.tag-search {
  position: relative;
  flex-shrink: 0;
  margin-bottom: var(--space-2);
}

.tag-search .bi-search {
  position: absolute;
  left: var(--space-3);
  top: 50%;
  transform: translateY(-50%);
  color: var(--color-text-muted);
  pointer-events: none;
}

.tag-search input {
  min-height: var(--action-btn-size);
  padding-left: calc(var(--space-3) * 2 + 1em);
  font-size: var(--font-size-md);
}

.tag-list {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  list-style: none;
  margin: 0;
  padding: 0;
}

.tag-option {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  width: 100%;
  min-height: var(--action-btn-size);
  padding: var(--space-2) var(--space-1);
  border: none;
  border-bottom: 1px solid var(--color-divider);
  background: none;
  color: var(--color-text);
  font-size: var(--font-size-md);
  text-align: left;
}

.tag-check {
  width: 1.25em;
  flex-shrink: 0;
  color: var(--color-primary);
}

.tag-new {
  color: var(--color-primary);
}

.tag-empty {
  padding: var(--space-3) var(--space-1);
  color: var(--color-text-muted);
}

.tag-selected {
  margin-bottom: var(--space-3);
}

.tag-selected-label {
  display: block;
  margin-bottom: var(--space-1);
  font-size: var(--font-size-sm);
  font-weight: var(--font-weight-semibold);
  text-transform: uppercase;
  color: var(--color-text-muted);
}

.tag-chips {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
}

.tag-chip {
  display: inline-flex;
  align-items: center;
  gap: var(--space-1);
  min-height: var(--action-btn-size);
  padding: 0 var(--space-3);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-pill);
  background: var(--color-primary-subtle);
  color: var(--color-text);
  font-size: var(--font-size-base);
}

.tag-done {
  min-height: var(--action-btn-size);
  font-size: var(--font-size-md);
}
</style>
