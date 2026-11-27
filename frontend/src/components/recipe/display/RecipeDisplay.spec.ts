import { afterEach, describe, expect, it, vi } from "vitest";
import {
  DOMWrapper,
  flushPromises,
  mount,
  type VueWrapper,
} from "@vue/test-utils";
import type { Recipe } from "@/types/recipe";
import RecipeDisplay from "./RecipeDisplay.vue";

const ing = (name: string, amount: number, unit: string, section: string) => ({
  name,
  amounts: [{ amount, unit }],
  section,
});

function lasagne(extra: Partial<Recipe> = {}): Recipe {
  return {
    recipe_uuid: "r-lasagne",
    recipe_name: "Lasagne",
    yields: [{ value: 6, unit: "Portionen" }],
    sections: [
      { section: "Ragù" },
      { section: "Béchamel" },
      { section: "Schichten" },
    ],
    ingredients: [
      ing("Hackfleisch", 600, "g", "Ragù"),
      ing("Tomaten", 800, "g", "Ragù"),
      ing("Milch", 900, "ml", "Béchamel"),
      ing("Butter", 60, "g", "Béchamel"),
      ing("Parmesan", 100, "g", "Schichten"),
    ],
    steps: [
      { step: "Ragù schmoren", section: "Ragù" },
      { step: "Würzen", section: "Ragù" },
      { step: "Mehlschwitze", section: "Béchamel" },
      { step: "Schichten", section: "Schichten" },
    ],
    lastUpdated: "",
    ...extra,
  };
}

let wrapper: VueWrapper | undefined;

function setWidth(width: number) {
  Object.defineProperty(window, "innerWidth", {
    value: width,
    configurable: true,
  });
}

async function render(recipe: Recipe, width = 1024) {
  setWidth(width);
  wrapper = mount(RecipeDisplay, {
    props: { recipe, imageSrc: "" },
    attachTo: document.body,
  });
  await flushPromises();
  return wrapper;
}

const shownSections = (w: VueWrapper | DOMWrapper<Element>) =>
  w.findAll(".ingredients-section").map((s) => s.attributes("data-section"));
const activeIngredients = (w: VueWrapper) =>
  w.find(".ingredients-section.active").attributes("data-section");
const stepButtons = (w: VueWrapper) => w.findAll(".step-btn");

afterEach(() => {
  wrapper?.unmount();
  wrapper = undefined;
  setWidth(1024);
});

describe("RecipeDisplay: Skelett beim Laden (W.87)", () => {
  // Listenzeile: Kopf ja, Zutaten und Schritte fehlen noch
  const row = () =>
    lasagne({
      ingredients: [],
      steps: [],
      sections: [{ section: "" }],
      yields: undefined,
    });
  const skeletons = () =>
    new DOMWrapper(document.body).findAll("[data-testid=recipe-skeleton]");

  async function renderLoading(width: number) {
    setWidth(width);
    wrapper = mount(RecipeDisplay, {
      props: { recipe: row(), imageSrc: "", loading: true },
      attachTo: document.body,
    });
    await flushPromises();
    return wrapper;
  }

  afterEach(() => {
    vi.useRealTimers();
  });

  it("Tablet/Desktop: Skelett für Zutaten und Schritte erst nach 150 ms, Kopf sofort, verschwindet mit den Daten", async () => {
    vi.useFakeTimers();
    const w = await renderLoading(1024);

    expect(w.find("h1").text()).toBe("Lasagne");
    expect(skeletons()).toHaveLength(0);
    expect(w.findAll("[aria-busy=true]")).toHaveLength(2);
    // Portionen erst mit der vollständigen Fassung (Listenzeile ohne `yields`)
    expect(w.text()).not.toContain("Portion");
    await vi.advanceTimersByTimeAsync(149);
    expect(skeletons()).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(skeletons()).toHaveLength(2);
    // Screenreader: ein Status „lädt“, Balken verborgen
    expect(w.find("[role=status]").text()).toBe("Rezept lädt …");
    expect(w.findAll(".skeleton-line[aria-hidden=true]").length).toBe(11);

    await w.setProps({ recipe: lasagne(), loading: false });
    expect(skeletons()).toHaveLength(0);
    expect(w.findAll("[aria-busy]")).toHaveLength(0);
    expect(shownSections(w)).toEqual(["Ragù", "Béchamel", "Schichten"]);
    expect(stepButtons(w)).toHaveLength(4);
    expect(w.text()).toContain("Portionen");
  });

  it("kurze Ladezeit (Detail-Cache): kein Skelett blitzt auf", async () => {
    vi.useFakeTimers();
    const w = await renderLoading(1024);
    await vi.advanceTimersByTimeAsync(20);
    await w.setProps({ recipe: lasagne(), loading: false });
    await vi.advanceTimersByTimeAsync(500);
    expect(skeletons()).toHaveLength(0);
  });

  it("Smartphone: Schritte und das Zutaten-Sheet zeigen das Skelett", async () => {
    vi.useFakeTimers();
    const w = await renderLoading(390);
    await vi.advanceTimersByTimeAsync(150);
    expect(skeletons()).toHaveLength(1);
    expect(w.find(".bar-portions").exists()).toBe(false);

    await w.find(".bottom-bar-collapsed").trigger("click");
    await vi.advanceTimersByTimeAsync(150);
    const sheet = new DOMWrapper(document.body).find("[role=dialog]");
    expect(sheet.find("[data-testid=recipe-skeleton]").exists()).toBe(true);
    expect(sheet.find("[role=status]").text()).toBe("Zutaten laden …");
  });
});

describe("RecipeDisplay: Abschnitts-Beobachter (W.82)", () => {
  it("ohne Schritte: eine Wiederholung zur Zeit, nach dem Abbau keine mehr", async () => {
    vi.useFakeTimers();
    try {
      const lookups = () =>
        query.mock.calls.filter(([s]) => s === "[data-step-section]").length;
      const query = vi.spyOn(document, "querySelectorAll");
      const w = await render(lasagne({ steps: [], sections: [] }));
      // Rezeptwechsel startet keine zweite Schleife daneben
      await w.setProps({ recipe: lasagne({ recipe_uuid: "r2", steps: [] }) });
      await vi.advanceTimersByTimeAsync(50);
      query.mockClear();
      await vi.advanceTimersByTimeAsync(1000);
      expect(lookups()).toBe(10);

      w.unmount();
      wrapper = undefined;
      query.mockClear();
      await vi.advanceTimersByTimeAsync(1000);
      expect(lookups()).toBe(0);
    } finally {
      vi.restoreAllMocks();
      vi.useRealTimers();
    }
  });
});

describe("RecipeDisplay am Tablet", () => {
  it("markiert einen angetippten Schritt und zieht den Zutatenabschnitt mit", async () => {
    const w = await render(lasagne());
    await stepButtons(w)[2].trigger("click");

    const li = w.findAll(".step-item")[2];
    expect(li.classes()).toContain("step-active");
    expect(stepButtons(w)[2].attributes("aria-pressed")).toBe("true");
    expect(activeIngredients(w)).toBe("Béchamel");
  });

  it("wechselt die Markierung und hebt sie beim zweiten Tipp auf", async () => {
    const w = await render(lasagne());
    await stepButtons(w)[0].trigger("click");
    expect(activeIngredients(w)).toBe("Ragù");

    await stepButtons(w)[3].trigger("click");
    expect(w.findAll(".step-active")).toHaveLength(1);
    expect(activeIngredients(w)).toBe("Schichten");

    await stepButtons(w)[3].trigger("click");
    expect(w.findAll(".step-active")).toHaveLength(0);
    expect(w.find(".ingredients-section.active").exists()).toBe(false);
  });

  it("zeigt mit „Nur aktuell“ genau den aktiven Abschnitt (R-01)", async () => {
    const w = await render(lasagne());
    expect(shownSections(w)).toEqual(["Ragù", "Béchamel", "Schichten"]);

    await w.findAll(".filter-option")[0].trigger("click");
    // noch kein Abschnitt aktiv: der erste
    expect(shownSections(w)).toEqual(["Ragù"]);

    await stepButtons(w)[2].trigger("click");
    expect(shownSections(w)).toEqual(["Béchamel"]);
    expect(w.text()).not.toContain("Hackfleisch");
  });

  it("zeigt Zutaten unbekannter Abschnitte nur bei „Alle“", async () => {
    const r = lasagne();
    r.ingredients.push(ing("Basilikum", 1, "Bund", "Deko"));
    const w = await render(r);
    expect(shownSections(w)).toEqual(["Deko", "Ragù", "Béchamel", "Schichten"]);

    await w.findAll(".filter-option")[0].trigger("click");
    await stepButtons(w)[3].trigger("click");
    expect(shownSections(w)).toEqual(["Schichten"]);
  });

  it("blendet den Filter bei nur einem Zutatenabschnitt aus", async () => {
    const r = lasagne({
      sections: [{ section: "" }],
      ingredients: [ing("Mehl", 1, "kg", "")],
      steps: [{ step: "Backen", section: "" }],
    });
    const w = await render(r);
    expect(w.find(".filter-toggle").exists()).toBe(false);
  });

  it("rechnet Portionen um, ohne das Rezept zu ändern", async () => {
    const r = lasagne();
    const w = await render(r);
    const amounts = () =>
      w.findAll(".ingredient-amount").map((a) => a.text().replace(/\s+/g, " "));
    expect(amounts()[0]).toBe("600 g");

    await w.find('[aria-label="Portion weniger"]').trigger("click");
    await w.find('[aria-label="Portion weniger"]').trigger("click");
    await w.find('[aria-label="Portion weniger"]').trigger("click");
    expect((w.find(".portion-input").element as HTMLInputElement).value).toBe(
      "3",
    );
    expect(amounts()[0]).toBe("300 g");
    expect(r.yields![0].value).toBe(6);
    expect(r.ingredients[0].amounts[0].amount).toBe(600);
  });

  it("zeigt Brüche, auch umgerechnet, Screenreader lesen die Dezimalzahl (U.26)", async () => {
    const w = await render(
      lasagne({
        yields: [{ value: 2, unit: "Portionen" }],
        ingredients: [
          ing("Zimt", 1, "TL", "Ragù"),
          ing("Salz", 0.3, "TL", "Ragù"),
        ],
      }),
    );
    const amount = (i: number) => w.findAll(".ingredient-amount")[i]!;
    const shown = (i: number) =>
      amount(i).find('[aria-hidden="true"]').exists()
        ? amount(i).find('[aria-hidden="true"]').text()
        : amount(i)
            .text()
            .replace(/\s*TL$/, "");
    expect(shown(0)).toBe("1");
    expect(shown(1)).toBe("0,3");

    await w.find('[aria-label="Portion mehr"]').trigger("click");
    expect(shown(0)).toBe("1½");
    expect(amount(0).find(".visually-hidden").text()).toBe("1,5");
    expect(shown(1)).toBe("0,45");
    expect(amount(1).find(".visually-hidden").exists()).toBe(false);
  });

  it("ohne Bruchzeichen kein zweiter Text, auch gerundet oder negativ (U.26)", async () => {
    const w = await render(
      lasagne({
        ingredients: [
          ing("Zimt", 0.99, "TL", "Ragù"),
          ing("Salz", -0.5, "TL", "Ragù"),
        ],
      }),
    );
    const rows = w.findAll(".ingredient-amount");
    expect(rows.map((r) => r.text().replace(/\s+/g, " "))).toEqual([
      "1 TL",
      "-0,5 TL",
    ]);
    expect(w.findAll(".ingredient-amount .visually-hidden")).toHaveLength(0);
    expect(w.findAll('.ingredient-amount [aria-hidden="true"]')).toHaveLength(
      0,
    );
  });

  it("sperrt − bei 1 und + bei 100, ignoriert ungültige Eingaben", async () => {
    const w = await render(lasagne({ yields: [{ value: 1, unit: "Stück" }] }));
    const minus = w.find('[aria-label="Portion weniger"]');
    const plus = w.find('[aria-label="Portion mehr"]');
    expect(minus.attributes("disabled")).toBeDefined();

    const input = w.find(".portion-input");
    await input.setValue("100");
    expect(plus.attributes("disabled")).toBeDefined();

    await input.setValue("250");
    await input.trigger("change");
    expect((input.element as HTMLInputElement).value).toBe("100");
  });

  it("skaliert ohne Portionsangabe ab 1 Portion (R-10)", async () => {
    const w = await render(lasagne({ yields: undefined }));
    expect(w.find(".portion-unit").text()).toBe("Portion");
    expect(w.text()).not.toContain("Units");

    await w.find('[aria-label="Portion mehr"]').trigger("click");
    expect(w.find(".portion-unit").text()).toBe("Portionen");
    expect(w.findAll(".ingredient-amount")[0].text()).toContain("1.200");
  });
});

describe("RecipeDisplay am iPhone", () => {
  // Sheets hängen per Teleport an `body`, nicht im Wrapper
  const page = () => new DOMWrapper(document.body);
  const sheet = () => page().find("[role=dialog]");
  const bar = (w: VueWrapper) => w.find(".bottom-bar-collapsed");
  const openSheet = async (w: VueWrapper) => {
    (bar(w).element as HTMLElement).focus();
    await bar(w).trigger("click");
    await flushPromises();
  };

  it("zeigt in der Leiste nur ein Ziel mit den Portionen (R-07)", async () => {
    const w = await render(lasagne(), 390);
    expect(bar(w).text()).toContain("Zutaten");
    expect(bar(w).text()).toContain("6 Portionen");
    expect(bar(w).findAll("button, input")).toHaveLength(0);
  });

  it("zeigt im Sheet mit „Nur aktuell“ nur den Abschnitt des markierten Schritts", async () => {
    const w = await render(lasagne(), 390);
    await stepButtons(w)[2].trigger("click");
    await openSheet(w);

    expect(
      page()
        .findAll(".filter-option")
        .map((b) => b.attributes("aria-pressed")),
    ).toEqual(["true", "false"]);
    expect(shownSections(sheet())).toEqual(["Béchamel"]);
    expect(page().find(".section-chips").exists()).toBe(false);

    await page().findAll(".filter-option")[1].trigger("click");
    expect(shownSections(sheet())).toEqual(["Ragù", "Béchamel", "Schichten"]);
    expect(
      page()
        .findAll(".section-chip")
        .map((c) => c.text()),
    ).toEqual(["Ragù", "Béchamel", "Schichten"]);
  });

  it("schließt das Sheet per Hintergrund und Escape (R-11)", async () => {
    const w = await render(lasagne(), 390);
    await openSheet(w);
    expect(sheet().exists()).toBe(true);
    expect(bar(w).attributes("aria-expanded")).toBe("true");

    await page().find("[data-testid=sheet-backdrop]").trigger("click");
    expect(sheet().exists()).toBe(false);
    expect(bar(w).attributes("aria-expanded")).toBe("false");

    await openSheet(w);
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    await flushPromises();
    expect(sheet().exists()).toBe(false);
  });

  it("Tastatur: Fokus ins Sheet, Escape gibt ihn an die Leiste zurück", async () => {
    const w = await render(lasagne(), 390);
    await openSheet(w);
    expect(sheet().attributes("aria-modal")).toBe("true");
    expect(sheet().text()).toContain("Zutaten");
    expect(sheet().element.contains(document.activeElement)).toBe(true);

    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    await flushPromises();
    expect(document.activeElement).toBe(bar(w).element);
  });

  it("rechnet Portionen im Sheet um und zeigt sie in der Leiste", async () => {
    const w = await render(lasagne(), 390);
    await openSheet(w);
    await page().find('[aria-label="Portion mehr"]').trigger("click");
    expect(sheet().findAll(".ingredient-amount")[0].text()).toContain("700");
    await page().find("[data-testid=sheet-backdrop]").trigger("click");
    expect(bar(w).text()).toContain("7 Portionen");
  });

  it("kein ⓘ und kein Info-Dialog, Autor in der Fußzeile (U.21)", async () => {
    const w = await render(lasagne({ author: "Oma", bake_time: 45 }), 390);
    expect(w.find("button[aria-label='Informationen']").exists()).toBe(false);
    expect(w.find(".bi-info-circle").exists()).toBe(false);
    expect(w.find(".recipe-source").text()).toBe("Autor: Oma");
    expect(page().find("[role=dialog]").exists()).toBe(false);
  });
});
describe("RecipeDisplay: Kennzeichnung im Kopf", () => {
  it.each([
    [1024, "pending", "Nur auf diesem Gerät"],
    [1024, "rejected", "Vom Server abgelehnt"],
    [375, "pending", "Nur auf diesem Gerät"],
    [375, "rejected", "Vom Server abgelehnt"],
  ] as const)("Breite %i, %s: „%s“", async (width, status, text) => {
    setWidth(width);
    wrapper = mount(RecipeDisplay, {
      props: { recipe: lasagne(), imageSrc: "", localStatus: status },
      attachTo: document.body,
    });
    await flushPromises();
    const badge = wrapper.find("#recipe_title .local-badge");
    expect(badge.text()).toBe(text);
    expect(badge.classes("local-badge-rejected")).toBe(status === "rejected");
  });

  it("ohne Status keine Kennzeichnung", async () => {
    const w = await render(lasagne());
    expect(w.find(".local-badge").exists()).toBe(false);
  });

  it.each([
    [1024, "changed", "Geändert auf diesem Gerät", false],
    [375, "conflict", "Konflikt", true],
    [375, "gone", "Auf dem Server gelöscht", true],
    [1024, "updateRejected", "Vom Server abgelehnt: keine Berechtigung", true],
  ] as const)(
    "vorgemerkte Änderung (12.6), Breite %i, %s: „%s“",
    async (width, status, text, alert) => {
      setWidth(width);
      wrapper = mount(RecipeDisplay, {
        props: {
          recipe: lasagne(),
          imageSrc: "",
          localStatus: status,
          localReason: "keine Berechtigung",
        },
        attachTo: document.body,
      });
      await flushPromises();
      const badge = wrapper.find("#recipe_title .local-badge");
      expect(badge.text()).toBe(text);
      expect(badge.classes("local-badge-rejected")).toBe(alert);
      // Ohne `localActionable` nur Text
      expect(badge.element.tagName).toBe("SPAN");
    },
  );

  it("Konflikt mit `localActionable`: Knopf, meldet `decide-local` (12.6)", async () => {
    wrapper = mount(RecipeDisplay, {
      props: {
        recipe: lasagne(),
        imageSrc: "",
        localStatus: "conflict",
        localActionable: true,
      },
      attachTo: document.body,
    });
    await flushPromises();
    const badge = wrapper.find("#recipe_title button.local-badge");
    expect(badge.text()).toBe("Konflikt");
    await badge.trigger("click");
    expect(wrapper.emitted("decide-local")).toHaveLength(1);
  });
});

describe("RecipeDisplay: Rezeptinhalt (U.4)", () => {
  const page = () => new DOMWrapper(document.body);

  function withContent(extra: Partial<Recipe> = {}): Recipe {
    const r = lasagne(extra);
    r.ingredients[0] = {
      ...r.ingredients[0],
      processing: ["fein gewürfelt"],
      notes: ["vom Metzger"],
    };
    r.steps[0] = {
      ...r.steps[0],
      notes: ["Wird es zu dick, etwas Wasser angießen."],
      haccp: { critical_control_point: "Kerntemperatur mindestens 75 °C" },
    };
    return r;
  }

  it.each([1024, 390])(
    "Breite %i: Schritt-Notiz und HACCP unter dem Schritt, außerhalb des Knopfs",
    async (width) => {
      const w = await render(withContent(), width);
      const first = w.findAll(".step-item")[0];
      expect(first.find(".item-notes").text()).toBe(
        "Wird es zu dick, etwas Wasser angießen.",
      );
      const haccp = first.find(".haccp-hint");
      expect(haccp.attributes("role")).toBe("note");
      expect(haccp.text()).toContain("HACCP");
      expect(haccp.text()).toContain(
        "Kritischer Kontrollpunkt: Kerntemperatur mindestens 75 °C",
      );
      // Name des Knopfs bleibt der Schritt; Antippen markiert weiter
      expect(stepButtons(w)[0].text()).toBe("Ragù schmoren");
      await stepButtons(w)[0].trigger("click");
      expect(first.classes()).toContain("step-active");
    },
  );

  it("leeres HACCP-Objekt und leere Notizen zeigen nichts, Text-HACCP aus Altbestand schon", async () => {
    const r = lasagne();
    r.steps[0] = { ...r.steps[0], haccp: {}, notes: [] };
    r.steps[1] = {
      ...r.steps[1],
      haccp: "Hände waschen" as unknown as Record<string, string>,
    };
    const w = await render(r);
    const items = w.findAll(".step-item");
    expect(items[0].find(".haccp-hint").exists()).toBe(false);
    expect(items[0].find(".item-notes").exists()).toBe(false);
    expect(items[1].find(".haccp-hint").text()).toContain("Hände waschen");
  });

  it("Tablet: Verarbeitung hinter dem Namen, Zutat-Notiz darunter", async () => {
    const w = await render(withContent());
    const name = w.findAll(".ingredient-name")[0];
    expect(name.text()).toMatch(/^Hackfleisch, fein gewürfelt/);
    expect(name.find(".item-notes").text()).toBe("vom Metzger");
  });

  it("iPhone: Zutaten-Sheet mit „Nur aktuell“ zeigt Verarbeitung und Notiz", async () => {
    const w = await render(withContent(), 390);
    await stepButtons(w)[0].trigger("click");
    await w.find(".bottom-bar-collapsed").trigger("click");
    await flushPromises();
    const sheet = page().find("[role=dialog]");
    expect(shownSections(sheet)).toEqual(["Ragù"]);
    expect(sheet.find(".ingredient-processing").text()).toBe(
      ", fein gewürfelt",
    );
    expect(sheet.find(".item-notes").text()).toBe("vom Metzger");
  });

  it("Infozeile nur mit vorhandenen Werten", async () => {
    const w = await render(lasagne({ total_time: 210, difficulty: "medium" }));
    const items = () =>
      w.findAll(".info-line li").map((li) => li.text().replace(/\s+/g, " "));
    expect(items()).toEqual([
      "Gesamtzeit: 3 Std. 30 Min.",
      "Menge: 6 Portionen",
      "Schwierigkeit: Mittel",
    ]);

    await w.setProps({ recipe: lasagne({ yields: undefined }) });
    expect(w.find(".info-line").exists()).toBe(false);
  });

  it("Notizen als aufklappbarer Block vor „Zubereitung“, zugeklappt mit erster Zeile", async () => {
    const w = await render(
      lasagne({ notes: "Ragù am Vortag kochen.\nSchmeckt aufgewärmt besser." }),
    );
    const block = w.find("details.recipe-notes");
    const body = block.element.parentElement!;
    expect(body.querySelector("h2")?.previousElementSibling).toBe(
      block.element,
    );
    expect(block.attributes("open")).toBeUndefined();
    expect(block.find(".notes-preview").text()).toBe("Ragù am Vortag kochen.");

    (block.element as HTMLDetailsElement).open = true;
    await block.trigger("toggle");
    expect(block.find(".notes-preview").exists()).toBe(false);
    expect(block.find(".notes-text").text()).toContain(
      "Schmeckt aufgewärmt besser.",
    );
  });

  it("ohne Notizen kein Block", async () => {
    const w = await render(lasagne({ notes: "  " }));
    expect(w.find(".recipe-notes").exists()).toBe(false);
  });

  /** Text je Eintrag ohne die Teile, die `drop` trifft */
  const infoText = (w: VueWrapper, drop: string) =>
    w.findAll(".info-line > li").map((li) => {
      const el = li.element.cloneNode(true) as HTMLElement;
      el.querySelectorAll(drop).forEach((n) => n.remove());
      return el.textContent!.replace(/\s+/g, " ").replace(/ ,/g, ",").trim();
    });
  /** Was Screenreader lesen (ohne `aria-hidden`) */
  const infoItems = (w: VueWrapper) => infoText(w, "[aria-hidden=true]");
  /** Was zu sehen ist (ohne `visually-hidden`) */
  const infoSeen = (w: VueWrapper) => infoText(w, ".visually-hidden");

  it("Infozeile mit Gesamtzeit: Zeitgruppe mit einer Uhr, Trennpunkt (W.64)", async () => {
    const w = await render(
      lasagne({ prep_time: 45, bake_time: 60, total_time: 90 }),
      390,
    );
    expect(infoSeen(w)).toEqual([
      "1 Std. 30 Min. · Vorbereitung 45 Min. · Backen 1 Std.",
      "6 Portionen",
    ]);
    // Screenreader: Bezeichnung der Gesamtzeit, Komma statt Punkt
    expect(infoItems(w)).toEqual([
      "Gesamtzeit: 1 Std. 30 Min., Vorbereitung 45 Min., Backen 1 Std.",
      "Menge: 6 Portionen",
    ]);
    expect(w.findAll(".info-line .bi-clock")).toHaveLength(1);
    expect(
      w.find(".info-times").element.firstElementChild!.className,
    ).toContain("bi-clock");
    expect(w.find(".info-line").text()).not.toMatch(/Min\s+Min|Minuten Min/);
  });

  it("Infozeile mit vier Zeiten: Umbruch nur nach dem „·“, nie davor (W.67)", async () => {
    const w = await render(
      lasagne({ prep_time: 20, cook_time: 15, bake_time: 45, total_time: 100 }),
      375,
    );
    // Umbruchpunkte liegen nur zwischen den `.info-time`-Blöcken (je `nowrap`,
    // scoped CSS wirkt in happy-dom nicht; Layout prüft der Shot
    // `rezept-alle-zeiten`)
    const blocks = w.findAll(".info-times > .info-time");
    expect(blocks).toHaveLength(4);
    const seen = blocks.map((b) => {
      const el = b.element.cloneNode(true) as HTMLElement;
      el.querySelectorAll(".visually-hidden").forEach((n) => n.remove());
      return el.textContent!.replace(/\s+/g, " ").trim();
    });
    // Nach jedem Umbruchpunkt beginnt eine Zeit, der Punkt hängt am Ende davor
    expect(seen).toEqual([
      "1 Std. 40 Min. ·",
      "Vorbereitung 20 Min. ·",
      "Kochen 15 Min. ·",
      "Backen 45 Min.",
    ]);
    blocks
      .slice(0, 3)
      .forEach((b) => expect(b.find(".info-sep").exists()).toBe(true));
    expect(blocks[3].find(".info-sep").exists()).toBe(false);
    // Screenreader unverändert: Komma statt Punkt
    expect(infoItems(w)[0]).toBe(
      "Gesamtzeit: 1 Std. 40 Min., Vorbereitung 20 Min., Kochen 15 Min., Backen 45 Min.",
    );
  });

  it("Infozeile ohne Gesamtzeit: alle Einzelzeiten mit Kurzbezeichnung (U.21)", async () => {
    const w = await render(
      lasagne({ prep_time: 20, cook_time: null, bake_time: 75 }),
    );
    expect(infoSeen(w)).toEqual([
      "Vorbereitung 20 Min. · Backen 1 Std. 15 Min.",
      "6 Portionen",
    ]);
    expect(infoItems(w)).toEqual([
      "Vorbereitung 20 Min., Backen 1 Std. 15 Min.",
      "Menge: 6 Portionen",
    ]);
    // Uhr nur einmal, vor der Zeitgruppe
    expect(w.findAll(".info-line .bi-clock")).toHaveLength(1);

    await w.setProps({
      recipe: lasagne({
        bake_time: 45,
        yields: [{ value: 12, unit: "Stück" }],
      }),
    });
    expect(infoItems(w)).toEqual(["Backen 45 Min.", "Menge: 12 Stück"]);
    expect(w.find(".info-sep").exists()).toBe(false);
  });
  it("Infozeile ganz ohne Zeiten: keine Uhr", async () => {
    const w = await render(lasagne({ difficulty: "easy" }));
    expect(infoItems(w)).toEqual([
      "Menge: 6 Portionen",
      "Schwierigkeit: Einfach",
    ]);
    expect(w.find(".info-line .bi-clock").exists()).toBe(false);
  });

  describe("Fußzeile mit Autor und Quelle (U.21)", () => {
    const footer = (w: VueWrapper) => w.find(".recipe-source");
    const text = (w: VueWrapper) => footer(w).text().replace(/\s+/g, " ");

    it.each([1024, 390])(
      "Breite %i: unter der Zubereitung, Quelle als Link in neuem Tab",
      async (width) => {
        const w = await render(
          lasagne({
            author: "Oma Erna",
            source_url: "https://www.chefkoch.de/rezepte/123",
          }),
          width,
        );
        expect(text(w)).toBe("Quelle: chefkoch.de · Autor: Oma Erna");
        const a = footer(w).find("a");
        expect(a.attributes("href")).toBe(
          "https://www.chefkoch.de/rezepte/123",
        );
        expect(a.attributes("target")).toBe("_blank");
        expect(a.attributes("rel")).toContain("noopener");
        // nach dem letzten Schritt
        const last = w.findAll(".step-item").at(-1)!.element;
        expect(
          last.compareDocumentPosition(footer(w).element) &
            Node.DOCUMENT_POSITION_FOLLOWING,
        ).toBeTruthy();
      },
    );

    it("nur Autor", async () => {
      const w = await render(lasagne({ author: "Oma" }));
      expect(text(w)).toBe("Autor: Oma");
    });

    it("Buch als Quelle, mit Link zusammen", async () => {
      const w = await render(lasagne({ source_book: "Dr. Oetker Backbuch" }));
      expect(text(w)).toBe("Quelle: Dr. Oetker Backbuch");
      expect(footer(w).find("a").exists()).toBe(false);

      await w.setProps({
        recipe: lasagne({
          source_url: "https://example.org/x",
          source_book: "Backbuch",
        }),
      });
      expect(text(w)).toBe("Quelle: example.org, Backbuch");
    });

    it("kein Link für andere Protokolle, Text unverändert", async () => {
      const w = await render(lasagne({ source_url: "javascript:alert(1)" }));
      expect(footer(w).find("a").exists()).toBe(false);
      expect(text(w)).toBe("Quelle: javascript:alert(1)");
    });

    it("ohne Autor und Quelle keine Fußzeile", async () => {
      const w = await render(
        lasagne({ author: " ", source_url: null, source_book: "" }),
      );
      expect(footer(w).exists()).toBe(false);
    });
  });

  it.each([1024, 390])(
    "Breite %i: ohne Bild kompakter Kopf ohne Bildfläche, mit Bild wie bisher",
    async (width) => {
      const w = await render(lasagne(), width);
      expect(w.find("#recipe_img").exists()).toBe(false);
      expect(w.find(".recipe-header").classes()).toContain("without-image");
      expect(w.find("#recipe_title h1").text()).toBe("Lasagne");
      // Seitenstruktur (X-09): genau ein h1, kein eigenes <main>
      expect(w.findAll("h1")).toHaveLength(1);
      expect(w.find("main").exists()).toBe(false);
      expect(w.find("button[aria-label='Informationen']").exists()).toBe(false);

      await w.setProps({ imageSrc: "/api/v1/images/abc" });
      expect(w.find("#recipe_img").attributes("src")).toBe(
        "/api/v1/images/abc",
      );
      expect(w.find(".recipe-header").classes()).toContain("with-image");
    },
  );
});

describe("RecipeDisplay: Bildfläche im Kopf (W.94)", () => {
  const frame = (w: VueWrapper) => w.find(".recipe-image-frame");
  const header = (w: VueWrapper) => w.find(".recipe-header");

  it.each([1024, 390])(
    "Breite %i: vor dem Laden 4:3 mit Platzhalter, nach `load` sichtbar",
    async (width) => {
      const w = await render(lasagne(), width);
      await w.setProps({ imageSrc: "/api/v1/images/abc" });
      // Fläche reserviert, Bild noch verborgen, Titel liegt darüber
      expect(frame(w).exists()).toBe(true);
      expect(frame(w).attributes("style")).toContain("aspect-ratio: 4 / 3");
      expect(frame(w).classes()).not.toContain("loaded");
      expect(header(w).classes()).toContain("with-image");
      expect(w.find("#recipe_title h1").text()).toBe("Lasagne");

      await w.find("#recipe_img").trigger("load");
      expect(frame(w).classes()).toContain("loaded");
    },
  );

  it("neues Bild beginnt wieder verborgen", async () => {
    const w = await render(lasagne());
    await w.setProps({ imageSrc: "/api/v1/images/abc" });
    await w.find("#recipe_img").trigger("load");
    await w.setProps({ imageSrc: "/api/v1/images/def" });
    expect(frame(w).classes()).not.toContain("loaded");
  });

  it("`error`: Kopf fällt auf „ohne Bild“ zurück, neue URL versucht es erneut", async () => {
    const w = await render(lasagne());
    await w.setProps({ imageSrc: "https://bilder.example/weg.jpg" });
    await w.find("#recipe_img").trigger("error");
    expect(frame(w).exists()).toBe(false);
    expect(header(w).classes()).toContain("without-image");
    expect(w.find("#recipe_title h1").text()).toBe("Lasagne");

    await w.setProps({ imageSrc: "/api/v1/images/abc" });
    expect(frame(w).exists()).toBe(true);
    expect(header(w).classes()).toContain("with-image");
  });

  it("ohne Bild keine Bildfläche", async () => {
    const w = await render(lasagne());
    expect(frame(w).exists()).toBe(false);
    expect(w.find("#recipe_img").exists()).toBe(false);
  });
});

describe("RecipeDisplay: Nährwerte (13.2)", () => {
  const nutrition = (
    extra: Partial<NonNullable<Recipe["nutrition"]>> = {},
  ) => ({
    per_portion: { kcal: 418, protein_g: 15, fat_g: 25, carbs_g: 39 },
    portions: 6,
    items: [
      {
        ingredient: "Hackfleisch",
        grams: 600,
        kcal: 1500,
        protein_g: 1,
        fat_g: 1,
        carbs_g: 0,
      },
    ],
    basis: "b",
    model: "m",
    estimated_at: "2026-11-24T12:00:00+00:00",
    stale: false,
    ...extra,
  });

  it.each([1024, 375])(
    "zeigt die kompakte Zeile mit Annahmen (%i px)",
    async (width) => {
      const w = await render(lasagne({ nutrition: nutrition() }), width);
      const block = w.find(".recipe-nutrition");
      expect(block.find("summary").text()).toContain(
        "≈ 420 kcal · 15 g Eiweiß · 25 g Fett · 39 g KH je Portion (geschätzt)",
      );
      expect(block.find("summary .visually-hidden").text()).toContain(
        "420 Kilokalorien",
      );
      expect(block.find(".nutrition-items").text()).toContain("Hackfleisch");
      expect(block.find(".nutrition-items").text()).toContain(
        "600 g · 1.500 kcal",
      );
      expect(block.text()).not.toContain("veraltet");
    },
  );

  it("ohne yields bei der Schätzung: je Rezept", async () => {
    const w = await render(
      lasagne({ nutrition: nutrition({ portions: null }) }),
    );
    expect(w.find(".recipe-nutrition summary").text()).toContain(
      "je Rezept (geschätzt)",
    );
  });

  it("ohne Nährwerte, in der Editor-Vorschau und im Bearbeiten-Modus nichts", async () => {
    let w = await render(lasagne());
    expect(w.find(".recipe-nutrition").exists()).toBe(false);
    w.unmount();

    w = mount(RecipeDisplay, {
      props: {
        recipe: lasagne({ nutrition: nutrition() }),
        imageSrc: "",
        withNutrition: false,
      },
    });
    expect(w.find(".recipe-nutrition").exists()).toBe(false);
    await w.setProps({ withNutrition: true, editMode: true });
    expect(w.find(".recipe-nutrition").exists()).toBe(false);
    w.unmount();
  });

  it("veraltet: Hinweis, „Neu schätzen“ nur mit Aktion", async () => {
    const w = await render(lasagne({ nutrition: nutrition({ stale: true }) }));
    expect(w.find(".nutrition-stale").text()).toContain("veraltet");
    // Screenreader hören „veraltet“ nur einmal (Nacharbeit 1)
    expect(w.find(".recipe-nutrition").text().split("veraltet")).toHaveLength(
      2,
    );
    expect(w.find(".nutrition-stale button").exists()).toBe(false);

    await w.setProps({ nutritionAction: { busy: false, disabled: false } });
    await w.find(".nutrition-stale button").trigger("click");
    expect(w.emitted("estimate-nutrition")).toHaveLength(1);

    await w.setProps({ nutritionAction: { busy: false, disabled: true } });
    expect(
      w.find(".nutrition-stale button").attributes("disabled"),
    ).toBeDefined();
  });
});
