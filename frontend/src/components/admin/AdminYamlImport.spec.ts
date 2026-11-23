import { beforeEach, describe, expect, it, vi } from "vitest";
import { mount } from "@vue/test-utils";

const { store, toast, confirm, get } = vi.hoisted(() => ({
  store: { appendRecipe: vi.fn(), setRecipe: vi.fn() },
  toast: vi.fn(),
  confirm: vi.fn(),
  get: vi.fn(),
}));

vi.mock("@/store/recipeStore", () => ({ useRecipeStore: () => store }));
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ toast }) }));
vi.mock("@/composables/useConfirm", () => ({
  useConfirm: () => ({ confirm }),
}));
vi.mock("@/api/recipes", () => ({ recipeApi: { get } }));

import { ApiError } from "@/api/client";
import AdminYamlImport from "./AdminYamlImport.vue";

const ID = "11111111-1111-4111-8111-111111111111";

const render = () =>
  mount({
    components: { AdminYamlImport },
    template: "<ul><AdminYamlImport /></ul>",
  });

async function pick(w: ReturnType<typeof render>, yaml: string) {
  const input = w.find("[data-testid=yaml-input]");
  Object.defineProperty(input.element, "files", {
    value: [new File([yaml], "rezept.yaml")],
    configurable: true,
  });
  await input.trigger("change");
  await vi.waitFor(() => expect(toast).toHaveBeenCalled());
}

describe("AdminYamlImport", () => {
  beforeEach(() => vi.resetAllMocks());

  it("ohne gültige UUID: neues Rezept mit frischer ID, ohne Abfrage", async () => {
    store.appendRecipe.mockResolvedValue({ status: "created" });
    const w = render();
    await pick(w, "recipe_uuid: alt\nrecipe_name: Apfelkuchen\n");

    const recipe = store.appendRecipe.mock.calls[0]![0];
    expect(recipe.recipe_name).toBe("Apfelkuchen");
    expect(recipe.recipe_uuid).not.toBe("alt");
    expect(get).not.toHaveBeenCalled();
    expect(toast).toHaveBeenCalledWith(
      "Rezept „Apfelkuchen“ importiert.",
      "success",
    );
    w.unmount();
  });

  it("unbekannte UUID: angelegt mit dieser ID", async () => {
    get.mockRejectedValue(new ApiError(404, "nicht gefunden"));
    store.appendRecipe.mockResolvedValue({ status: "created" });
    const w = render();
    await pick(w, `recipe_uuid: ${ID}\nrecipe_name: Neu\n`);
    expect(store.appendRecipe.mock.calls[0]![0].recipe_uuid).toBe(ID);
    expect(confirm).not.toHaveBeenCalled();
    w.unmount();
  });

  it("vorhandene UUID: Rückfrage, Überspringen ändert nichts", async () => {
    get.mockResolvedValue({ id: ID });
    confirm.mockResolvedValue(false);
    const w = render();
    await pick(w, `recipe_uuid: ${ID}\nrecipe_name: Da\n`);
    expect(confirm).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "Rezept „Da“ gibt es schon",
        confirmLabel: "Überschreiben",
        cancelLabel: "Überspringen",
      }),
    );
    expect(store.setRecipe).not.toHaveBeenCalled();
    expect(store.appendRecipe).not.toHaveBeenCalled();
    expect(toast).toHaveBeenCalledWith("Rezept „Da“ übersprungen.", "info");
    w.unmount();
  });

  it("vorhandene UUID: Überschreiben speichert unter derselben ID", async () => {
    get.mockResolvedValue({ id: ID });
    confirm.mockResolvedValue(true);
    store.setRecipe.mockResolvedValue({ status: "saved" });
    const w = render();
    await pick(w, `recipe_uuid: ${ID}\nrecipe_name: Da\n`);
    expect(store.setRecipe.mock.calls[0]![0].recipe_uuid).toBe(ID);
    expect(store.appendRecipe).not.toHaveBeenCalled();
    expect(toast).toHaveBeenCalledWith("Rezept „Da“ überschrieben.", "success");
    w.unmount();
  });

  it("leere Datei: Meldung von js-yaml, nichts angelegt", async () => {
    // js-yaml 5 wirft bei leerer Eingabe (auch nur Kommentare) selbst
    const w = render();
    await pick(w, "# nur Kommentar\n");
    expect(toast).toHaveBeenCalledWith(
      expect.stringMatching(/^Fehler beim Importieren: /),
      "danger",
    );
    expect(store.appendRecipe).not.toHaveBeenCalled();
    w.unmount();
  });

  it.each([
    ["null", "~\n"],
    ["nur Text", "hallo\n"],
    ["Liste", "- a\n- b\n"],
  ])("Datei %s: Meldung, nichts angelegt", async (_label, yaml) => {
    const w = render();
    await pick(w, yaml);
    expect(toast).toHaveBeenCalledWith(
      "Fehler beim Importieren: Die Datei enthält kein Rezept.",
      "danger",
    );
    expect(get).not.toHaveBeenCalled();
    expect(store.appendRecipe).not.toHaveBeenCalled();
    w.unmount();
  });

  it("Server nicht erreichbar: Meldung, nichts angelegt", async () => {
    get.mockRejectedValue(new TypeError("Failed to fetch"));
    const w = render();
    await pick(w, `recipe_uuid: ${ID}\nrecipe_name: Da\n`);
    expect(store.appendRecipe).not.toHaveBeenCalled();
    expect(toast).toHaveBeenCalledWith(
      "Rezept nicht angelegt: keine Verbindung zum Server.",
      "danger",
    );
    w.unmount();
  });
});
