import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DOMWrapper, flushPromises, mount } from "@vue/test-utils";
import { nextTick } from "vue";
import { LocalReadError } from "@/store/pendingCreates";
import { ConflictError } from "@/api/client";
import type { RecipeDetail } from "@/api/recipes";
import { canEdit } from "@/auth/role";
import type { Settings } from "@/types/settings";
import type { Recipe } from "@/types/recipe";
import type { LocalStatus } from "@/js/localStatus";

const store = vi.hoisted(() => ({
  settings: {} as Settings,
  favorites: [] as string[],
  recipes: [] as Recipe[],
  canEdit: false,
  canDelete: (() => false) as (r: Recipe) => boolean,
  localStatus: (() => null) as (uuid: string) => LocalStatus | null,
  updateReason: (() => "") as (uuid: string) => string,
  addFavorite: vi.fn(),
  removeFavorite: vi.fn(),
  setRecipeTags: vi.fn(),
}));

vi.mock("@/store/recipeStore", () => ({ useRecipeStore: () => store }));
const push = vi.hoisted(() => vi.fn());
vi.mock("vue-router", () => ({ useRouter: () => ({ push }) }));
const toast = vi.hoisted(() => vi.fn());
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ toast }) }));
const decide = vi.hoisted(() => vi.fn(async () => null));
vi.mock("@/composables/useLocalChange", () => ({
  useLocalChange: () => ({ decide }),
}));
vi.mock("@/composables/useDraftIndex", () => ({
  useDraftIndex: () => ({ hasDraft: () => false }),
}));

import RecipeCard from "./RecipeCard.vue";

const recipe = {
  recipe_uuid: "r1",
  recipe_name: "Apfelkuchen",
  ingredients: [],
  steps: [],
  sections: [],
  tags: ["Herbst"],
} as unknown as Recipe;

const other = {
  recipe_uuid: "r2",
  tags: ["Kuchen", "Pasta"],
} as unknown as Recipe;

let mounted: ReturnType<typeof mount> | null = null;

function render(
  settings: Settings,
  {
    canDelete = false,
    local = null as LocalStatus | null,
    compact = false,
    favorites = [] as string[],
  } = {},
) {
  store.settings = settings;
  store.canEdit = canEdit(settings.role);
  store.canDelete = () => canDelete;
  store.localStatus = () => local;
  store.recipes = [recipe, other];
  store.favorites = favorites;
  mounted = mount(RecipeCard, {
    attachTo: document.body,
    props: {
      recipe: structuredClone(recipe),
      picture_src: "/bild.jpg",
      index: 0,
      compact,
    },
    global: {
      stubs: { RouterLink: { template: "<a href='#'><slot /></a>" } },
    },
  });
  return mounted;
}

const body = () => new DOMWrapper(document.body);
const star = (w: ReturnType<typeof render>) => w.find(".favorite-star");
const toggle = (w: ReturnType<typeof render>) =>
  w.find("button[aria-haspopup='menu']");
const menuItems = () =>
  body()
    .findAll("[role='menuitem']")
    .map((b) => b.text());

async function openMenu(w: ReturnType<typeof render>) {
  await toggle(w).trigger("click");
}

async function openTags(w: ReturnType<typeof render>) {
  await openMenu(w);
  const item = body()
    .findAll("[role='menuitem']")
    .find((b) => b.text() === "Tags");
  await item!.trigger("click");
  await nextTick();
}

const option = (name: string) =>
  body()
    .findAll("[role='dialog'] [role='checkbox']")
    .find((b) => b.text() === name)!;
const shownChips = (w: ReturnType<typeof render>) =>
  w.findAll(".recipe-tags-floating .badge").map((c) => c.text());

describe("RecipeCard", () => {
  beforeEach(() => vi.resetAllMocks());
  afterEach(() => {
    mounted?.unmount();
    mounted = null;
    document.body.innerHTML = "";
  });

  it("Stern für readonly, ohne Aktionsmenü", () => {
    const w = render({ role: "readonly" });
    expect(star(w).exists()).toBe(true);
    expect(toggle(w).exists()).toBe(false);
  });

  it("ohne Bild Platzhalter aus Tokens statt Bilddatei (H-07)", async () => {
    const w = render({ role: "readonly" });
    expect(w.find("img").attributes("src")).toBe("/bild.jpg");
    await w.setProps({ picture_src: "" });
    expect(w.find("img").exists()).toBe(false);
    expect(w.find(".card-img-placeholder .bi-image").exists()).toBe(true);
    // Symbole in Textfarbe statt Weiß (Klasse steuert das CSS)
    expect(w.classes()).toContain("no-image");
  });

  it("Bild erst nach dem Laden sichtbar, neues Bild beginnt wieder verborgen (W.79)", async () => {
    const w = render({ role: "readonly" });
    expect(w.find("img").classes()).not.toContain("loaded");
    await w.find("img").trigger("load");
    expect(w.find("img").classes()).toContain("loaded");
    await w.setProps({ picture_src: "/anderes.jpg" });
    expect(w.find("img").classes()).not.toContain("loaded");
  });

  it("gefüllter Stern: Bernstein ohne Bild, helles Gelb auf dem Bild", async () => {
    const w = render({ role: "readonly" }, { favorites: ["r1"] });
    const icon = () => star(w).find("i");
    expect(icon().classes()).toEqual(
      expect.arrayContaining([
        "bi-star-fill",
        "favorite-icon",
        "favorite-on-dark",
      ]),
    );
    expect(w.classes()).not.toContain("no-image");
    await w.setProps({ picture_src: "" });
    expect(icon().classes()).toContain("favorite-icon");
    expect(icon().classes()).not.toContain("favorite-on-dark");
  });

  it("kein Stern für pending", () => {
    const w = render({ role: "pending" });
    expect(star(w).exists()).toBe(false);
  });

  it("Stern setzt den Favoriten", async () => {
    const w = render({ role: "readonly" });
    await star(w).trigger("click");
    expect(store.addFavorite).toHaveBeenCalledWith("r1");
  });

  it("Semantik: Bild ohne Alt-Text, Stern und ⋮ als Knöpfe außerhalb des Links", () => {
    const w = render({ role: "editor" });
    const link = w.find("a");
    expect(link.find("img").attributes("alt")).toBe("");
    expect(star(w).element.tagName).toBe("BUTTON");
    expect(toggle(w).element.tagName).toBe("BUTTON");
    expect(star(w).element.closest("a")).toBeNull();
    expect(toggle(w).element.closest("a")).toBeNull();
    expect(link.find("button").exists()).toBe(false);
    expect(toggle(w).attributes("aria-label")).toBe("Aktionen für Apfelkuchen");
  });

  it("Menü nach Recht: Editor ohne Löschen, mit Recht mit Löschen", async () => {
    const without = render({ role: "editor" }, { canDelete: false });
    await openMenu(without);
    expect(menuItems()).toEqual(["Tags", "Bearbeiten"]);
    without.unmount();

    const allowed = render({ role: "admin" }, { canDelete: true });
    await openMenu(allowed);
    expect(menuItems()).toEqual(["Tags", "Bearbeiten", "Löschen"]);
  });

  it("kompakt: kein Menü und kein Stern", () => {
    const w = render({ role: "admin" }, { compact: true });
    expect(toggle(w).exists()).toBe(false);
    expect(star(w).exists()).toBe(false);
  });

  it("Löschen meldet sofort, ohne Rückfrage (Rückgängig im Toast, U.18)", async () => {
    const w = render({ role: "admin" }, { canDelete: true });
    await openMenu(w);
    const item = body()
      .findAll("[role='menuitem']")
      .find((b) => b.text() === "Löschen");
    await item!.trigger("click");
    await flushPromises();
    expect(w.emitted("delete")).toHaveLength(1);
    expect(body().find("[role='dialog']").exists()).toBe(false);
  });

  it("Tags: Menü öffnet den TagPicker, Änderung sofort gespeichert", async () => {
    store.setRecipeTags.mockResolvedValue({ status: "saved" });
    const w = render({ role: "editor" });
    await openTags(w);

    const dialog = body().find("[role='dialog']");
    expect(dialog.text()).toContain("Tags");
    expect(option("Herbst").attributes("aria-checked")).toBe("true");

    await option("Kuchen").trigger("click");
    expect(store.setRecipeTags).toHaveBeenCalledWith("r1", [
      "Herbst",
      "Kuchen",
    ]);
    await flushPromises();
    expect(toast).not.toHaveBeenCalled();
  });

  it("Tags nicht gespeichert: Meldung, alte Tags gelten wieder", async () => {
    const answer = deferredResult();
    store.setRecipeTags.mockReturnValueOnce(answer.promise);
    const w = render({ role: "editor" });
    await openTags(w);
    await option("Kuchen").trigger("click");
    // Sofort an der Karte und im Sheet sichtbar
    expect(shownChips(w)).toEqual(["Herbst", "Kuchen"]);
    expect(option("Kuchen").attributes("aria-checked")).toBe("true");

    answer.resolve({
      status: "failed",
      error: new LocalReadError(new Error("idb")),
    });
    await flushPromises();
    expect(toast).toHaveBeenCalledWith(
      "Rezept nicht gespeichert: auf diesem Gerät nicht lesbar.",
      "danger",
    );
    expect(shownChips(w)).toEqual(["Herbst"]);
    expect(option("Kuchen").attributes("aria-checked")).toBe("false");
  });

  it("Tags 409 (12.4): „inzwischen geändert“, Serverstand, gesammelte Änderung entfällt, kein Sheet", async () => {
    const answer = deferredResult();
    store.setRecipeTags.mockReturnValueOnce(answer.promise);
    const w = render({ role: "editor" });
    await openTags(w);
    await option("Kuchen").trigger("click"); // PUT läuft
    await option("Pasta").trigger("click"); // gesammelt

    const current = {
      id: "r1",
      recipe_name: "Apfelkuchen",
      tags: ["Sommer"],
      revision: "rev-fremd",
    } as unknown as RecipeDetail;
    answer.resolve({
      status: "failed",
      error: new ConflictError(null, current),
    });
    // Der Store hat die Listenzeile auf den Serverstand gesetzt
    await w.setProps({ recipe: { ...recipe, tags: ["Sommer"] } });
    await flushPromises();

    expect(toast).toHaveBeenCalledWith(
      "Rezept nicht gespeichert: Es wurde inzwischen geändert, angezeigt ist jetzt der aktuelle Stand.",
      "warning",
    );
    expect(store.setRecipeTags).toHaveBeenCalledTimes(1);
    expect(shownChips(w)).toEqual(["Sommer"]);
    // Kein Konflikt-Sheet an der Karte (nur das Tag-Sheet ist offen)
    expect(body().text()).not.toContain("Meine übernehmen");
  });

  it("Tags schnell nacheinander: ein PUT zur Zeit, danach der letzte Stand", async () => {
    const first = deferredResult();
    store.setRecipeTags
      .mockReturnValueOnce(first.promise)
      .mockResolvedValue({ status: "saved" });
    const w = render({ role: "editor" });
    await openTags(w);

    await option("Kuchen").trigger("click"); // PUT 1 läuft
    await option("Herbst").trigger("click"); // wartet
    expect(store.setRecipeTags).toHaveBeenCalledTimes(1);
    expect(shownChips(w)).toEqual(["Kuchen"]);

    first.resolve({ status: "saved" });
    await flushPromises();
    expect(store.setRecipeTags).toHaveBeenCalledTimes(2);
    expect(store.setRecipeTags).toHaveBeenLastCalledWith("r1", ["Kuchen"]);
  });

  it("setRecipeTags wirft: Meldung, alte Tags, nächste Änderung speichert wieder", async () => {
    store.setRecipeTags
      .mockRejectedValueOnce(new Error("kaputt"))
      .mockResolvedValue({ status: "saved" });
    const w = render({ role: "editor" });
    await openTags(w);

    await option("Kuchen").trigger("click");
    await flushPromises();
    expect(toast).toHaveBeenCalledWith(expect.any(String), "danger");
    expect(shownChips(w)).toEqual(["Herbst"]);

    await option("Pasta").trigger("click");
    expect(store.setRecipeTags).toHaveBeenCalledTimes(2);
    expect(store.setRecipeTags).toHaveBeenLastCalledWith("r1", [
      "Herbst",
      "Pasta",
    ]);
  });

  it("Tags eines vorgemerkten Rezepts: lokal gespeichert, keine Fehlermeldung", async () => {
    store.setRecipeTags.mockResolvedValue({ status: "local" });
    const w = render({ role: "editor" }, { local: "pending" });
    await openTags(w);
    await option("Kuchen").trigger("click");
    await flushPromises();
    expect(store.setRecipeTags).toHaveBeenCalledWith("r1", [
      "Herbst",
      "Kuchen",
    ]);
    expect(toast).not.toHaveBeenCalled();
  });

  it("Tag offline vorgemerkt (12.9): Tag bleibt mit Kennzeichen „Geändert“, keine Meldung", async () => {
    let status: LocalStatus | null = null;
    store.setRecipeTags.mockImplementation(async () => {
      // Store: Eintrag angelegt, Zeile zeigt die Vormerkung
      status = "changed";
      return { status: "local", update: { changeId: "c1", queued: "added" } };
    });
    const w = render({ role: "editor" });
    store.localStatus = () => status;
    await openTags(w);
    await option("Kuchen").trigger("click");
    await w.setProps({ recipe: { ...recipe, tags: ["Herbst", "Kuchen"] } });
    await flushPromises();

    expect(toast).not.toHaveBeenCalled();
    expect(shownChips(w)).toEqual(["Herbst", "Kuchen"]);
    expect(option("Kuchen").attributes("aria-checked")).toBe("true");
    expect(w.find(".local-badge").text()).toBe("Geändert");
  });

  it.each([
    ["pending", "Nur auf diesem Gerät"],
    // Kurztexte an der Karte (12.6 Nacharbeit 1), voller Text im Kopf
    ["rejected", "Abgelehnt"],
    ["changed", "Geändert"],
    ["conflict", "Konflikt"],
    ["gone", "Gelöscht"],
    ["updateRejected", "Abgelehnt"],
  ] as const)(
    "Kennzeichnung %s: Text an der Karte, auch kompakt",
    (local, text) => {
      const settings: Settings = {
        role: "editor",
      };
      store.updateReason = () => "keine Berechtigung";
      const full = render(settings, { local });
      expect(full.find(".local-badge").text()).toBe(text);
      full.unmount();
      const compact = render(settings, { local, compact: true });
      expect(compact.find(".local-badge").text()).toBe(text);
      compact.unmount();
      expect(render(settings).find(".local-badge").exists()).toBe(false);
    },
  );

  it.each(["conflict", "gone", "updateRejected"] as const)(
    "Kennzeichen %s: für Bearbeiter ein Knopf außerhalb des Links, öffnet das Sheet (12.6)",
    async (local) => {
      store.updateReason = () => "keine Berechtigung";
      const w = render({ role: "editor" }, { local });
      const button = w.find("button.local-badge");
      expect(button.exists()).toBe(true);
      // Pfeil immer da; voller Text samt Grund im `title`
      expect(button.find(".bi-chevron-right").exists()).toBe(true);
      if (local === "updateRejected") {
        expect(button.attributes("title")).toBe(
          "Vom Server abgelehnt: keine Berechtigung – entscheiden",
        );
      }
      expect(w.find(".recipe-card-link .local-badge").exists()).toBe(false);
      await button.trigger("click");
      expect(decide).toHaveBeenCalledExactlyOnceWith("r1");
      expect(push).not.toHaveBeenCalled();
      decide.mockClear();
    },
  );

  it("Kennzeichen ohne Entscheidung bzw. für Leser: nur Text im Link", () => {
    const changed = render({ role: "editor" }, { local: "changed" });
    expect(changed.find("button.local-badge").exists()).toBe(false);
    expect(changed.find(".recipe-card-link .local-badge").exists()).toBe(true);
    changed.unmount();
    const reader = render({ role: "readonly" }, { local: "conflict" });
    expect(reader.find("button.local-badge").exists()).toBe(false);
    expect(reader.find(".recipe-card-link .local-badge").text()).toBe(
      "Konflikt",
    );
  });
});

function deferredResult() {
  let resolve!: (v: unknown) => void;
  const promise = new Promise((res) => (resolve = res));
  return { promise, resolve };
}
