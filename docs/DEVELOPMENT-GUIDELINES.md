# Development Guidelines — my-cookbook Frontend

> **Gültig ab:** 28.03.2026
> **Durchsetzung:** ESLint (`npm run lint:check`), TypeScript (`npm run typecheck`), Pre-Commit Hook (husky + lint-staged), CI
> **Scope:** Alle Dateien unter `frontend/src/`

---

## 1. Komponenten-Stil

### 1.1 Nur `<script setup lang="ts">` — keine Options API

```vue
<!-- ✅ Richtig -->
<script setup lang="ts">
import { ref, computed } from 'vue'
const count = ref(0)
</script>

<!-- ❌ Verboten -->
<script lang="ts">
export default {
  data() { return { count: 0 } }
}
</script>
```

**Regel:** Alle Vue-Komponenten MÜSSEN `<script setup lang="ts">` verwenden.
**ESLint:** `vue/component-api-style: ["error", ["script-setup"]]`

### 1.2 Kein `defineComponent()` in `<script setup>`

`defineComponent()` ist nur für Options API nötig und darf nicht in `<script setup>` verwendet werden.

**Durchsetzung:** Review (keine eigene ESLint-Regel).

---

## 2. State Management

### 2.1 Nur Pinia — kein Vuex, kein globaler State

```ts
// ✅ Richtig
import { useRecipeStore } from '@/store/recipeStore'
const store = useRecipeStore()
await store.loadAll()

// ❌ Verboten
import { useStore } from 'vuex'
this.$store.dispatch('loadRecipes')
```

**Regel:** State Management ausschließlich über Pinia-Stores (`useRecipeStore`, `useUIStore`).
**ESLint:** `no-restricted-imports` für `vuex`

### 2.2 Store-Zugriff über Composables

Stores werden in Komponenten über `useXxxStore()` aufgerufen, nie über `inject()` oder globale Variablen.

---

## 3. TypeScript

### 3.1 Strict Mode — immer aktiv

`tsconfig.json` hat `"strict": true`. Das bedeutet:
- `noImplicitAny` — kein implizites `any`
- `strictNullChecks` — `null`/`undefined` müssen explizit behandelt werden
- `strictFunctionTypes` — Funktionstypen sind kontravariant

### 3.2 Kein `any` — konkrete Typen verwenden

```ts
// ✅ Richtig
function handleError(err: unknown) {
  if (err instanceof Error) console.error(err.message)
}

// ❌ Verboten
function handleError(err: any) {
  console.error(err.message)
}
```

**Regel:** `any` ist verboten. Stattdessen `unknown`, Generics oder konkrete Interfaces verwenden.
**ESLint:** `@typescript-eslint/no-explicit-any: "error"`

### 3.3 Typen für Props und Emits

```vue
<script setup lang="ts">
// ✅ Richtig — typisierte Props
const props = defineProps<{
  recipe: Recipe
  editable?: boolean
}>()

// ✅ Richtig — typisierte Emits
const emit = defineEmits<{
  save: [recipe: Recipe]
  cancel: []
}>()
</script>
```

**Regel:** Props und Emits MÜSSEN TypeScript-Generics verwenden, nicht die Runtime-Deklaration.

---

## 4. Imports & Exports

### 4.1 Nur Named Exports — kein `export default`

```ts
// ✅ Richtig
export function loadRecipe(id: string): Recipe { ... }
export { recipeApi }

// ❌ Verboten (in .ts-Dateien)
export default { loadRecipe }
```

**Regel:** TypeScript-Module (`.ts`) verwenden ausschließlich Named Exports.
**ESLint:** `no-restricted-exports` für `default` in `.ts`-Dateien

### 4.2 Verbotene Imports

Folgende Packages dürfen nicht importiert werden:

| Package | Grund |
|---------|-------|
| `vuex` | Ersetzt durch Pinia |
| `jsonpath` | Sicherheitslücke (Arbitrary Code Injection) |
| `lodash` | Nicht installiert, native JS oder `@vueuse/core` bevorzugen |

### 4.3 Bevorzugte Utility-Quelle: VueUse

Bevor eine Utility-Funktion selbst geschrieben wird, prüfen ob `@vueuse/core` ein passendes Composable anbietet (z.B. `useLocalStorage`, `watchDebounced`, `onClickOutside`, `useTextareaAutosize`).

```ts
// ✅ Richtig — VueUse-Composable nutzen
import { useLocalStorage, watchDebounced } from '@vueuse/core'

// ❌ Vermeiden — eigene Implementierung wenn VueUse es schon hat
function useMyLocalStorage(key: string) { /* ... */ }
```

**Regel:** `@vueuse/core` ist die bevorzugte Quelle für reaktive Browser-APIs, DOM-Utilities und Watch-Helfer. Eigene Implementierungen nur, wenn VueUse keine passende Lösung bietet.

**ESLint:** `no-restricted-imports`

---

## 5. Code-Qualität

### 5.1 Keine ungenutzten Variablen

**ESLint:** `@typescript-eslint/no-unused-vars: "error"` (mit `_`-Prefix-Ausnahme für absichtlich ignorierte Werte)

### 5.2 Keine `console.log` in Production Code

```ts
// ✅ Richtig — kein console.log (oder bewusst als warn/error)
console.warn('Recipe not found:', id)

// ❌ Verboten
console.log('debug:', data)
```

**ESLint:** `no-console: ["warn", { allow: ["warn", "error"] }]`

### 5.3 Kein `var` — nur `const` und `let`

**ESLint:** `no-var: "error"`, `prefer-const: "error"`

---

## 6. Vue-spezifische Regeln

### 6.1 Component Names

- Komponenten in `views/` dürfen Single-Word-Namen haben (`Recipe.vue`, `Edit.vue`)
- Alle anderen Komponenten MÜSSEN Multi-Word-Namen verwenden (`RecipeCard.vue`, `AppNavbar.vue`)

**ESLint:** `vue/multi-word-component-names` (mit Ausnahme für `views/`)

### 6.2 Keine `v-html` ohne Sanitization

`v-html` ist ein XSS-Risiko und sollte vermieden werden. Falls nötig, Input vorher sanitizen.

**ESLint:** `vue/no-v-html: "warn"`

### 6.3 Template-Reihenfolge

```vue
<!-- Reihenfolge in .vue-Dateien -->
<script setup lang="ts">...</script>
<template>...</template>
<style scoped lang="scss">...</style>
```

**ESLint:** `vue/block-order: ["error", { order: ["script", "template", "style"] }]`

### 6.4 Overlays und Rückfragen

Sheets und Dialoge nur über `components/common/AppSheet.vue`, Menüs über `AppMenu.vue`, Rückfragen über `useConfirm()` (Details: `.claude/rules/frontend.md`, „Overlays und Rückfragen“). Kein `window.confirm`.

**ESLint:** `no-restricted-globals` / `no-restricted-properties` für `confirm`

### 6.5 Farben und Kontraste

- Farben nur aus den Design-Tokens (`--color-*` in `App.vue`, hell und dunkel). Komponenten setzen keine eigenen Farbwerte, auch kein `#fff` oder `rgba(…)` außer in Schatten.
- Bootstrap liest die Tokens über `src/assets/bootstrap-theme.css` (in `main.ts` nach `bootstrap.css` eingebunden): `btn-primary`/`outline-primary` Olivgrün, `btn-secondary`/`btn-light` neutral, `btn-outline-secondary` mit kräftigem Rand, `btn-danger`, Reiter, Fokusringe, Formular-Auswahl, `alert-info`/`alert-warning`, Fortschritt, Toasts (`app-toast-<art>` aus `useToast`, nie `text-bg-*`, W.84). Neue Bootstrap-Komponenten dort abbilden, nicht je Komponente. Bootstrap-Blau kommt nicht vor.
- Tags als `badge tag-badge` (gewählt: `is-selected`), kleine Kennzahlen als `badge info-badge`.
- Favoriten-Stern gefüllt als `favorite-icon` (auf Chrome und Bildern zusätzlich `favorite-on-dark`), nie `text-warning`. `text-warning` ist Hinweis-Schrift (`--color-warning-text`), `alert-success` und `--color-success` sind Erfolg aus Tokens.
- Symbole auf Bildern weiß mit Schatten; auf dem Platzhalter ohne Bild in Textfarbe (`.no-image` an der Karte).
- Statusleiste iOS: `apple-mobile-web-app-status-bar-style` `black` (Inhalt unter der Leiste, dunkle Leiste zur dunklen Kopfzeile), `theme-color` je Farbschema per `media` (folgt dem System, nicht der Darstellungswahl im Profil).
- Schrift auf Primär bzw. Gefahr immer über `--color-text-on-primary`/`--color-text-on-danger` (hell Weiß, dunkel dunkel).
- Ziel: Text ≥ 4,5:1, Bedienelemente und Ränder ≥ 3:1 (WCAG 1.4.3, 1.4.11), in beiden Themes. Nachgerechnet (U.10):

  | Paar | hell | dunkel |
  |---|---|---|
  | Text / Fläche (`surface`, `surface-raised`) | 13,40 / 14,72 | 13,84 / 12,12 |
  | Grau (`text-muted`) / Fläche, erhöhte Fläche | 5,63 / 6,18 | 6,38 / 5,58 |
  | Grau / `primary-subtle`, `divider` | 5,30 / 5,24 | 4,78 / 5,06 |
  | Primär als Text / Fläche, erhöhte Fläche | 5,15 / 5,65 | 6,47 / 5,66 |
  | Primär (Tag-Text) / `primary-subtle` (Tag) | 4,85 | 4,85 |
  | Schrift auf Primär (normal / Hover) | 5,79 / 7,52 | 6,47 / 8,15 |
  | Chrome-Text / Chrome | 10,66 | 14,39 |
  | Chrome-muted (inaktive Tabs) / Chrome | 6,13 | 7,48 |
  | Gefahr als Text / Fläche, erhöhte Fläche | 4,83 / 5,31 | 5,94 / 5,21 |
  | Schrift auf Gefahr | 5,44 | 5,94 |
  | Hinweis (`warning-text` / `warning-bg`) | 7,28 | 8,22 |
  | Text auf neutralem Knopf | 11,89 | 9,46 |
  | Rand Umrissknopf (Grau) / erhöhte Fläche | 6,18 | 5,58 |
  | Rand Eingabefeld (`border-strong`) / Fläche, erhöhte Fläche, `surface-dim`, `primary-subtle` (U.24) | 3,68 / 4,04 / 3,26 / 3,46 | 4,19 / 3,67 / 3,67 / 3,14 |
  | Fehlerrand (Bootstrap `form-invalid`, #dc3545 / #ea868f) / Fläche, erhöhte Fläche | 4,02 / 4,42 | 6,78 / 5,94 |
  | Platzhalter-Symbol / Platzhalter-Fläche | 5,00 | 5,58 |
  | Stern und ⋮ auf Karte ohne Bild (Text / Platzhalter) | 11,89 | 12,12 |
  | Hinweis-Schrift (`text-warning`, „Läuft ab“) / erhöhte Fläche | 7,80 | 9,32 |
  | Erfolg (`success`) / `success-bg`, erhöhte Fläche | 5,32 / 6,15 | 7,69 / 8,47 |
  | Favorit (`favorite`) / Fläche, erhöhte Fläche, Platzhalter | 3,91 / 4,29 / 3,47 | 10,64 / 9,32 / 9,32 |
  | Favorit hell (`favorite-bright`) / Chrome | 7,41 | 11,35 |
  | Fokusring (Primär, Alpha 0,8) / Fläche, erhöhte Fläche | 3,45 / 3,68 | 4,62 / 4,17 |
  | deaktiviert (Grau mit Deckkraft 0,65) / erhöhte Fläche | 2,88 | 3,23 |
  | Toast Hinweis: Text / erhöhte Fläche; Rand (`border-strong`) / Fläche; Fortschritt (Primär) / erhöhte Fläche (W.84) | 14,72 / 3,68 / 5,65 | 12,12 / 4,19 / 5,66 |
  | Toast Erfolg: Text, Rand, Fortschritt (`success`) / `success-bg`; Rand / Fläche | 5,32 / 5,60 | 7,69 / 9,67 |
  | Toast Warnung: Text, Rand, Fortschritt (`warning-text`) / `warning-bg`; Rand / Fläche | 7,28 / 7,10 | 8,22 / 10,64 |
  | Toast Fehler: Text, Fortschritt (`text-on-danger`) / `danger`; Fläche / Fläche der Seite | 5,44 / 4,83 | 5,94 / 5,94 |
  | Toast-Kreuz (deckend; hell schwarz, dunkel weiß, auf Rot hell weiß, dunkel schwarz) / Hinweis, Erfolg, Warnung, Fehler | 20,49 / 17,74 / 19,14 / 5,44 | 15,01 / 13,62 / 13,24 / 7,28 |

  Eingabefelder (`.form-control`, `.form-select`, `.form-check-input`) bekommen ihren Rand zentral aus `--color-border-strong` (`bootstrap-theme.css`, über `--bs-border-color` am Feld); Komponenten setzen keine eigene Randfarbe für Felder, nur ggf. die Breite. `--color-border` bleibt für Trennlinien und Karten (Schmuck, nicht 1.4.11). Fokus: Rand in Primär plus Ring (Zeile „Fokusring“), Fehler: roter Rand mit Symbol und Text; beide unterscheiden sich vom grauen Ruhezustand durch Farbton und Ring bzw. Symbol, nicht durch Helligkeit (Grau zu Primär 1,40 / 1,54, zu Rot 1,09 / 1,62).

  Deaktivierte Elemente sind von 1.4.3 ausgenommen; sie sollen sich sichtbar von aktiven unterscheiden (blasser Rand, graue Schrift), nicht 4,5:1 erreichen. Neue Token-Paare nachrechnen und hier eintragen.

### 6.6 Begriffe (Glossar)

Verbindlich für alle Texte in `src`, auch `aria-label`, Toasts, Fehlermeldungen und das PDF, sowie Backend-Meldungen, die das Frontend zeigt (freigegeben 2026-11-23):

| Bereich | Begriff | ersetzt |
|---|---|---|
| Import | **KI-Import**, Verb **Erkennen** | „AI-Import“, „AI-Rezept-Import“ |
| Rollen | **Wartet auf Freigabe / Lesen / Bearbeiten / Verwalten** (`roleLabel`) | englische Rollennamen |
| Teilen | Aktion **Teilen**, Objekt **Link**; in der Verwaltung Abschnitt **Geteilte Links** (Anker `#links`) | „Share-Link“, „Token“, „Freigaben“ für Links |
| Freigabe | nur für das Freischalten wartender Nutzer („Wartet auf Freigabe“, „Freischalten als …“) | — |
| Menge | Editor **Ergibt**; Ansicht Zahl + Einheit des Rezepts; fehlt die Einheit: **Portionen** | „Units“ |
| Editor | **Speichern, Schließen, Entwurf, Verwerfen, Abschnitt, Weitere Angaben** | — |
| Zeiten | **Std.**, **Min.** | „h“, „Minuten“ in Anzeigen |
| Rückfragen | Verb auf dem Knopf (**Löschen/Behalten**, **Abmelden/Angemeldet bleiben**); mit offenen Vormerkungen (12.9) **„Trotzdem abmelden?“**, „**N Änderungen sind noch nicht übertragen. Sie bleiben auf diesem Gerät erhalten.**“ (Einzahl „1 Änderung ist … Sie bleibt …“; kein „wird übertragen“: Konflikte und Ablehnungen warten auf eine Entscheidung) | „OK/Abbrechen“ |
| Nährwerte | **Nährwerte** (schätzen, neu schätzen), **geschätzt**, **veraltet**; **Eiweiß / Fett / Kohlenhydrate**, kompakt **KH**; Einheiten **kcal**, **g**, für Screenreader „Kilokalorien“, „Gramm“ | „Protein(e)“, „Kalorien“, „Kohlehydrate“ |
| Speichern und Konflikt (12.4, O11) | **inzwischen geändert** (Server hat eine andere Fassung), bei Basis ohne Revision **Stand auf dem Server weicht ab** (keine fremde Änderung behaupten), Rückfrage **Meine übernehmen / Meine verwerfen / Abbrechen**; **auf diesem Gerät** für lokal, **übertragen** für den Weg zum Server, **Konflikt** für die Entscheidung | „Synchronisieren“, „synchronisiert“ |
| Auffrischen (W.87) | Toast **„Rezept wurde aktualisiert.“** (neutral, nur bei anderem Inhalt), Status beim Laden **„Rezept lädt …“** bzw. **„Zutaten laden …“** | — |
| Offline-Bearbeitung (12.6, O11) | Kennzeichen **Geändert auf diesem Gerät**, **Konflikt**, **Auf dem Server gelöscht**, **Vom Server abgelehnt** (mit Grund), an der Karte kurz **Geändert / Konflikt / Gelöscht / Abgelehnt**, **Nur auf diesem Gerät** nur für nie übertragene Rezepte; Rückfragen **Meine übernehmen / Meine als Kopie behalten / Meine verwerfen**, **Wieder anlegen / Verwerfen**; Kopie heißt **„<Titel> (meine Fassung)“**; Toasts **„N Änderungen übertragen.“**, **„… braucht deine Entscheidung.“** mit **Ansehen**; „wird übertragen, **sobald eine Verbindung besteht**“, online **„wird jetzt übertragen“**, anderer Tab **„wird gleich übertragen“** | „lokal gespeichert“, „offline gespeichert“, „beim nächsten Online-Start“ |

`src/glossary.spec.ts` sucht nach den ersetzten Begriffen („AI-Import“, „Share-Link“, „Units“, „Freigaben“, „Protein(e)“, „Kalorien“, „Kohlehydrate“, „Synchronisier…“, „lokal/offline gespeichert“, „Online-Start“); neue ersetzte Begriffe dort ergänzen.

---

## 7. Dateistruktur

```
src/
├── api/          # API-Client-Module (ein File pro Ressource)
├── assets/       # Statische Assets (Bilder, Samples)
├── auth/         # OIDC Auth (Guards, Client)
├── components/   # Vue-Komponenten (nach Feature gruppiert)
│   ├── admin/    # Verwaltung
│   ├── common/   # Wiederverwendbare UI-Bausteine
│   ├── edit/     # Edit-spezifische Komponenten
│   ├── features/ # Feature-Komponenten (AI Import, etc.)
│   ├── layout/   # App-Shell (Navbar, etc.)
│   └── recipe/   # Rezept-Anzeige-Komponenten
├── composables/  # Vue Composables (useXxx.ts)
├── js/           # Reine Utility-Funktionen (kein Vue)
├── router/       # Vue Router Config
├── store/        # Pinia Stores (xxxStore.ts) und Store-Helfer
├── types/        # TypeScript Interfaces & Types
└── views/        # Routen-Views (1:1 mit Router)
```

### 7.1 Benennungskonventionen

| Typ | Konvention | Beispiel |
|-----|-----------|----------|
| Vue-Komponente | PascalCase | `RecipeCard.vue` |
| Composable | camelCase mit `use`-Prefix | `useRecipeHelper.ts` |
| Pinia Store | Datei camelCase mit `Store`-Suffix, Export `use…Store` | `recipeStore.ts` → `useRecipeStore` |
| TypeScript-Modul | camelCase | `deepCopy.ts` |
| Interface/Type | PascalCase | `Recipe`, `UserSettings` |

---

## 8. Abhängigkeiten

### 8.1 Keine neuen Dependencies ohne Review

Vor dem Hinzufügen einer neuen Dependency:
1. Prüfen ob native JS/TS oder `@vueuse/core` ausreicht
2. Bundle-Size-Impact prüfen (`npm pack --dry-run` oder bundlephobia.com)
3. Maintenance-Status prüfen (letzte Updates, open Issues)
4. `npm audit` nach Installation ausführen

### 8.2 Approved Dependencies

Folgende Packages sind geprüft und dürfen verwendet werden:

| Package | Zweck |
|---------|-------|
| `@vueuse/core` | Reaktive Composables (LocalStorage, DOM, Watch-Helfer, etc.) |
| `sortablejs` | Drag & Drop Engine |
| `bootstrap-vue-next` | UI-Komponenten |
| `pinia` | State Management |
| `vue-router` | Routing |
| `js-yaml` | YAML Parsing |
| `oidc-client-ts` | OIDC Authentication |
| `bootstrap`, `bootstrap-icons` | Styles und Icons (Basis für bootstrap-vue-next) |
| `idb-keyval` | IndexedDB-Cache (offline) |
| `workbox-window` | Service-Worker-Registrierung (PWA) |
| `@vue/devtools-api` | Pinia-Devtools-Anbindung |

### 8.3 Regelmäßiger Dependency-Audit

- `npm outdated` und `npm audit` mindestens monatlich ausführen
- Patch/Minor-Updates zeitnah einspielen
- Major-Updates einzeln mit Changelog-Review

---

## 9. Git-Konventionen

Commit-Bereiche und Branch-Modell stehen in der [CLAUDE.md](../CLAUDE.md) (Abschnitte „Konventionen“ und „Branches“). Format: `<typ>(<bereich>): <Betreff>`, Deutsch, Imperativ, ≤ 72 Zeichen.

---

## 10. Qualitätssicherung

### 10.1 Pre-Commit Hook (automatisch)

Jeder `git commit` durchläuft automatisch lint-staged via husky:
- **Geänderte `.vue`, `.ts`, `.js` Dateien** werden mit `eslint --fix` geprüft
- Commit wird blockiert, wenn ESLint-Errors bestehen
- Warnings werden angezeigt, blockieren aber nicht
- Danach läuft `npm run typecheck` (`vue-tsc --noEmit` über das ganze Frontend und `tsc -p scripts/shots`), derselbe Typecheck wie in CI

```bash
# Hook wird bei `npm ci` automatisch eingerichtet (prepare-Script)
# Manuell: cd frontend && npm run prepare
```

### 10.2 Vor jedem Commit (manuell empfohlen)

```bash
npm run lint:check    # ESLint ohne Fix
npm run typecheck     # vue-tsc und Screenshot-Harness
npm test              # Vitest
npm run build         # Build-Verifizierung
```

### 10.3 CI-Pipeline

GitHub Actions (`.github/workflows/ci.yml`): Frontend (`lint:check`, `typecheck`, `npm test`, `build`, `npm audit --audit-level=high`), Backend (`uv audit`, ruff, pytest), DB-Tests und Image-Build. Details: [CLAUDE.md](../CLAUDE.md), Abschnitt „Verifikation“.

---

## 11. Tests

- **Werkzeug:** Vitest mit `@vue/test-utils` und happy-dom, Konfiguration in `vitest.config.ts` (bewusst getrennt von `vite.config.js`: kein SSL-, kein PWA-Plugin). Lauf: `npm test`. Der Pre-Commit-Hook führt keine Tests aus, die CI schon.
- **Ort und Name:** `*.spec.ts` neben dem getesteten Modul (`src/js/deepCopy.spec.ts`). Imports aus `vitest` explizit, keine Globals.
- **Was getestet wird:** reine Funktionen (`src/js`), API-Module, Composables und Komponenten mit Logik. Reine Darstellung braucht keinen Test.
- **Was gemockt wird (`vi.mock`):**
  - Netz und Sitzung: `@/api/client`, `@/auth/session`, `@/auth/oidc` (kein echter Redirect, kein `oidc-client-ts`).
  - IndexedDB: `@/js/offlineCache` bzw. `idb-keyval` (happy-dom hat keine).
  - Router und Store, wenn nur die Schnittstelle zur Komponente zählt (`vue-router`, `@/store/recipeStore`).
- **Komponenten:** bootstrap-vue-next wird in `vitest.config.ts` wie im Build per Resolver aufgelöst; Komponenten, die nicht Gegenstand des Tests sind, per `stubs` ersetzen. Mit `mount` erzeugte Komponenten nach dem Test mit `unmount()` abräumen, sonst bleiben globale Listener (z. B. `visibilitychange`) aktiv.
- **Neue Abhängigkeiten für Tests** (`msw`, `fake-indexeddb`, Coverage) nur nach Review (8.1).
