<script setup lang="ts">
import { computed } from "vue";
import type { Recipe } from "@/types/recipe";

/**
 * Fußzeile am Ende des Rezepts (U.21): Quelle (Link und/oder Buch) und
 * Autor, klein. Ohne beides keine Fußzeile.
 */
const props = defineProps<{ recipe: Recipe }>();

/** Nur http(s) als Link; Text ist der Host ohne „www.“ */
const link = computed(() => {
  const raw = props.recipe.source_url?.trim();
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== "http:" && url.protocol !== "https:") {
      return { href: null, text: raw };
    }
    return { href: url.href, text: url.hostname.replace(/^www\./, "") };
  } catch {
    return { href: null, text: raw };
  }
});

const book = computed(() => props.recipe.source_book?.trim() || "");
const author = computed(() => props.recipe.author?.trim() || "");
</script>

<template>
  <p v-if="link || book || author" class="recipe-source">
    <span v-if="link || book" class="recipe-source-item">
      Quelle:
      <template v-if="link">
        <a v-if="link.href" :href="link.href" target="_blank" rel="noopener">{{
          link.text
        }}</a>
        <template v-else>{{ link.text }}</template>
      </template>
      <template v-if="link && book">, </template>
      <template v-if="book">{{ book }}</template>
    </span>
    <template v-if="(link || book) && author">{{ " · " }}</template>
    <span v-if="author" class="recipe-source-item">Autor: {{ author }}</span>
  </p>
</template>

<style scoped>
.recipe-source {
  margin: var(--space-4) 0 0;
  padding-top: var(--space-3);
  border-top: 1px solid var(--color-divider);
  font-size: var(--font-size-sm);
  color: var(--color-text-muted);
  overflow-wrap: anywhere;
}
</style>
