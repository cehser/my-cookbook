/**
 * Szenarien des Screenshot-Harness, eine Datei je Thema. Neues Thema: eigene
 * Datei mit `export const scenarios` und hier eintragen. Aufruf per
 * `npm run shots -- <name|all> [ausgabeordner]`.
 */

import type { Scenario } from "../types.ts";
import { scenarios as abstand } from "./abstand.ts";
import { scenarios as editor } from "./editor.ts";
import { scenarios as fotos } from "./fotos.ts";
import { scenarios as home } from "./home.ts";
import { scenarios as kiImport } from "./ki-import.ts";
import { scenarios as laden } from "./laden.ts";
import { scenarios as offline } from "./offline.ts";
import { scenarios as profil } from "./profil.ts";
import { scenarios as rezept } from "./rezept.ts";
import { scenarios as toast } from "./toast.ts";
import { scenarios as verwaltung } from "./verwaltung.ts";
import { scenarios as vormerkung } from "./vormerkung.ts";

export const scenarios: Scenario[] = [
  ...vormerkung,
  ...home,
  ...rezept,
  ...editor,
  ...profil,
  ...verwaltung,
  ...kiImport,
  ...offline,
  ...fotos,
  ...toast,
  ...laden,
  ...abstand,
];
