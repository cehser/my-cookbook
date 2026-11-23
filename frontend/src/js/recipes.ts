import * as yaml from "js-yaml";
import { generateUUID } from "./uuid";
import { normalizeRecipeTimes } from "./recipeTime";
import type { Recipe } from "@/types/recipe";

const new_recipe_de = `
ingredients: []
steps: []
sections: []
recipe_name: Neues Rezept
imageurl: 
yields:
  - unit: Portionen
    value: 4
recalc_exp: 1
`;

const sample_recipe = `
sections: []
recipe_name: Beispiel
imageurl: 
yields:
  - unit: Portionen
    value: 4
ingredients:
  - name: apple
    amounts:
      - amount: 1
        unit: each
    section: ""
    notes:
      - Use whole apples
      - Apples may be substituted, but produce a different flavor and mouthfeel
  - name: pear
    amounts:
      - amount: 1
        unit: each
    section: ""
    notes:
      - Use whole pears
      - Pears may be substituted, but produce a different flavor and mouthfeel
steps:
  - step:
        Gather the apples.
    haccp:
        control_point: The apples must be clean
    notes:
        - Some people like green
        - Some people like red
  - step:
        Hand out the apples.
    haccp:
        critical_control_point: Wash hands with soap and warm water before distributing.
`;

/**
 * Coerce a value to a number. Returns null if not possible.
 */
function toNumber(val: unknown): number | null {
  if (val === null || val === undefined || val === "") return null;
  if (typeof val === "number") return val;
  if (typeof val === "string") {
    const n = Number(val);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

/**
 * Initialize a recipe with default values and coerce types
 */
export function initRecipe(recipe: Partial<Recipe>): Recipe {
  // Set default values
  const initialized: Recipe = {
    sections:
      recipe.sections && recipe.sections.length > 0
        ? recipe.sections
        : [{ section: "" }],
    steps: recipe.steps || [],
    ingredients: recipe.ingredients || [],
    recipe_uuid: recipe.recipe_uuid || generateUUID(),
    lastUpdated: recipe.lastUpdated || new Date().toISOString(),
    recipe_name: recipe.recipe_name || "Neues Rezept",
    yields: recipe.yields,
    author: recipe.author,
    source_url: recipe.source_url,
    source_book: recipe.source_book,
    prep_time: recipe.prep_time,
    cook_time: recipe.cook_time,
    bake_time: recipe.bake_time,
    total_time: recipe.total_time,
    notes: recipe.notes,
    subtitle: recipe.subtitle,
    imageurl: recipe.imageurl,
    recalc_exp: recipe.recalc_exp,
    tags: recipe.tags,
  };
  // Zeiten aus YAML-Dateien (Text vor U.20) bzw. KI-Antwort in Minuten;
  // Nicht-Umrechenbares landet in `notes`
  normalizeRecipeTimes(initialized);

  // Ensure all ingredients have required fields and numeric amounts
  initialized.ingredients.forEach((ingredient) => {
    ingredient.name = ingredient.name || "";
    ingredient.section = ingredient.section || "";
    ingredient.amounts = ingredient.amounts || [{ amount: null, unit: "" }];
    ingredient.amounts.forEach((amt) => {
      amt.amount = toNumber(amt.amount);
    });
  });

  // Ensure all steps have a section
  initialized.steps.forEach((step) => {
    step.section = step.section || "";
  });

  // Ensure sections list contains all sections referenced by ingredients/steps
  const existingSections = new Set(initialized.sections.map((s) => s.section));
  const referencedSections = new Set<string>();
  for (const ing of initialized.ingredients) {
    if (ing.section) referencedSections.add(ing.section);
  }
  for (const step of initialized.steps) {
    if (step.section) referencedSections.add(step.section);
  }
  for (const name of referencedSections) {
    if (!existingSections.has(name)) {
      initialized.sections.push({ section: name });
    }
  }
  // If any items have section '' but no '' section exists, ensure one at the start
  const hasEmptySection =
    initialized.ingredients.some((i) => i.section === "") ||
    initialized.steps.some((s) => s.section === "");
  if (hasEmptySection && !existingSections.has("")) {
    initialized.sections.unshift({ section: "" });
  }

  // Coerce yields values to numbers
  if (initialized.yields) {
    initialized.yields.forEach((yld) => {
      yld.unit = yld.unit || "Portionen";
      const num = toNumber(yld.value);
      if (num !== null) yld.value = num;
    });
  }

  return initialized;
}

/**
 * Load multiple recipes from YAML content
 */
export function loadYamlCookbook(content: string): Recipe[] {
  const recipes = yaml.load(content) as Recipe[];
  recipes.forEach((recipe) => initRecipe(recipe));
  return recipes;
}

/**
 * Load the sample recipe
 */
export function loadSample(): Recipe {
  return loadYamlRecipe(sample_recipe);
}

/**
 * Load a new empty recipe
 */
export function loadNewRecipe(): Recipe {
  return loadYamlRecipe(new_recipe_de);
}

/**
 * Load a single recipe from YAML content
 */
export function loadYamlRecipe(content: string): Recipe {
  return initRecipe(yaml.load(content) as Partial<Recipe>);
}

/**
 * Merge local and remote cookbooks
 * Updates local recipes if remote is newer, adds new remote recipes
 */
export function mergeCookbooks(
  local: Recipe[],
  remote: Recipe[],
  dispatch: (action: string, payload: unknown) => void,
): Recipe[] {
  remote.forEach((remoteRecipe) => {
    const localIndex = local.findIndex(
      (x) => x.recipe_uuid === remoteRecipe.recipe_uuid,
    );
    const localRecipe = local[localIndex];

    // Replace if remote is newer or equal (to replace unsaved local changes)
    if (
      localIndex !== -1 &&
      !(localRecipe.lastUpdated > remoteRecipe.lastUpdated)
    ) {
      local.splice(localIndex, 1, remoteRecipe);
      dispatch("downloadSingleRecipePictures", { recipe: remoteRecipe });
    } else if (localIndex === -1) {
      local.push(remoteRecipe);
    }
  });

  return local;
}

/**
 * Compare two files for equality
 */
export function filesEqual(file1: File, file2: File): boolean {
  return (
    file1.name === file2.name &&
    file1.lastModified === file2.lastModified &&
    file1.size === file2.size
  );
}
