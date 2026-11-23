<script setup lang="ts">
import { computed, ref } from "vue";
import TagPicker from "@/components/common/TagPicker.vue";

/**
 * Tags im Editor (Konzept 4.3, D8): Chips mit ✕ und „＋ Tag“, das den
 * `TagPicker` öffnet. Ändert nur das Rezept; gespeichert wird mit „Speichern“.
 */
const tags = defineModel<string[] | undefined>("tags", { required: true });

const open = ref(false);
const list = computed({
  get: () => tags.value ?? [],
  set: (value: string[]) => (tags.value = value),
});

function remove(tag: string) {
  list.value = list.value.filter((t) => t !== tag);
}
</script>

<template>
  <div class="edit-tags">
    <span id="edit-tags-label" class="form-label d-block mb-1">Tags</span>
    <ul class="edit-tags-list" aria-labelledby="edit-tags-label">
      <li v-for="tag in list" :key="tag" class="edit-tag">
        <span class="edit-tag-name">{{ tag }}</span>
        <button
          type="button"
          class="edit-tag-remove"
          :aria-label="`Tag ${tag} entfernen`"
          :title="`Tag ${tag} entfernen`"
          @click="remove(tag)"
        >
          <i class="bi bi-x-lg" aria-hidden="true"></i>
        </button>
      </li>
      <li>
        <button type="button" class="edit-tag-add" @click="open = true">
          <i class="bi bi-plus-lg" aria-hidden="true"></i> Tag
        </button>
      </li>
    </ul>
    <TagPicker v-model:open="open" v-model:selected="list" />
  </div>
</template>

<style scoped>
.edit-tags-list {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
  list-style: none;
  margin: 0;
  padding: 0;
}

.edit-tag,
.edit-tag-add {
  display: inline-flex;
  align-items: center;
  min-height: var(--action-btn-size);
  border-radius: var(--radius-pill);
  font-size: var(--font-size-base);
}

.edit-tag {
  padding-left: var(--space-3);
  background: var(--color-primary-subtle);
  border: 1px solid var(--color-border);
  color: var(--color-text);
}

.edit-tag-remove {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: var(--action-btn-size);
  height: var(--action-btn-size);
  border: none;
  border-radius: var(--radius-pill);
  background: none;
  color: var(--color-text-muted);
}

.edit-tag-add {
  gap: var(--space-1);
  padding: 0 var(--space-3);
  border: 1px dashed var(--color-border);
  background: none;
  color: var(--color-primary);
}
</style>
