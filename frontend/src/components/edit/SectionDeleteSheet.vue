<script setup lang="ts">
import { computed } from "vue";
import AppActionSheet from "@/components/common/AppActionSheet.vue";
import { sectionLabel } from "@/js/recipeSections";
import type { SheetAction } from "@/composables/useConfirm";

/**
 * Abschnitt löschen (Konzept Editor 4.1 B, D4, Skizze 5.2): Inhalt in einen
 * anderen Abschnitt übernehmen (je Ziel ein Knopf, das bevorzugte zuerst) oder
 * mit Inhalt löschen. Meldet `delete` mit dem Ziel bzw. `null` (mit Inhalt);
 * Abbrechen meldet nichts.
 */
const props = defineProps<{
  name: string;
  ingredientCount: number;
  stepCount: number;
  /** Ziele für „Inhalt übernehmen“, das bevorzugte (vorheriger) zuerst */
  targets: string[];
  /** Bleibt danach nur dieser Abschnitt, verliert er seine Überschrift */
  remaining: string | null;
}>();

const open = defineModel<boolean>("open", { required: true });

const emit = defineEmits<{ delete: [target: string | null] }>();

const plural = (n: number, one: string, many: string) =>
  `${n} ${n === 1 ? one : many}`;

/** „3 Zutaten und 4 Schritten“ (Dativ), nur vorhandene Teile */
const contentDative = computed(() =>
  [
    props.ingredientCount
      ? plural(props.ingredientCount, "Zutat", "Zutaten")
      : "",
    props.stepCount ? plural(props.stepCount, "Schritt", "Schritten") : "",
  ]
    .filter(Boolean)
    .join(" und "),
);

const hasContent = computed(() => props.ingredientCount + props.stepCount > 0);

const text = computed(() => {
  const parts = [
    hasContent.value
      ? [
          props.ingredientCount
            ? plural(props.ingredientCount, "Zutat", "Zutaten")
            : "",
          props.stepCount ? plural(props.stepCount, "Schritt", "Schritte") : "",
        ]
          .filter(Boolean)
          .join(" und ") + "."
      : "Der Abschnitt ist leer.",
  ];
  if (props.remaining !== null) {
    parts.push(
      `Danach bleibt nur „${sectionLabel(props.remaining)}“, die Gliederung entfällt.`,
    );
  }
  return parts.join(" ");
});

const actions = computed<SheetAction[]>(() => [
  ...(hasContent.value
    ? props.targets.map((t, i) => ({
        key: `merge:${i}`,
        label: `Inhalt in „${sectionLabel(t)}“ übernehmen`,
        variant: (i === 0 ? "primary" : "default") as SheetAction["variant"],
      }))
    : []),
  {
    key: "drop",
    label: hasContent.value
      ? `Abschnitt mit ${contentDative.value} löschen`
      : "Abschnitt löschen",
    variant: "danger",
  },
]);

function onSelect(key: string | null) {
  if (key === "drop") emit("delete", null);
  else if (key?.startsWith("merge:")) {
    const target = props.targets[Number(key.slice(6))];
    if (target !== undefined) emit("delete", target);
  }
}
</script>

<template>
  <AppActionSheet
    v-model:open="open"
    :title="`„${sectionLabel(name)}“ löschen?`"
    :text="text"
    :actions="actions"
    @select="onSelect"
  />
</template>
