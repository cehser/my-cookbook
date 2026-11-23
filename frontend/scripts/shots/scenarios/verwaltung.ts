/** Verwaltung als Admin (U.9); alle Abschnitte laden ihre Daten. */

import type { Scenario } from "../types.ts";
import { SERVER_ID, adminUser, profileUser, user } from "./common.ts";

const adminSelf = { ...profileUser, role: "admin" };

const adminResponses = {
  "GET /admin/users": {
    status: 200,
    body: [
      {
        ...adminUser("Lena Neumann", "admin"),
        oidc_sub: adminSelf.sub,
        email: "lena@example.org",
        last_login: "2026-11-23T08:00:00Z",
      },
      {
        ...adminUser("Max Neumann", "pending"),
        email: "max@example.org",
        created_at: "2026-11-21T18:30:00Z",
      },
      { ...adminUser("Tom", "editor"), email: "tom@example.org" },
      { ...adminUser("Oma", "readonly"), email: "oma@example.org" },
    ],
  },
  "GET /admin/settings": {
    status: 200,
    body: {
      max_share_days: 30,
      ai_model_text: "gpt-6-luna",
      ai_model_image: "gpt-6-luna",
      openai_key_configured: true,
    },
  },
  "GET /admin/shares": {
    status: 200,
    body: [
      {
        id: "s1",
        recipe_id: SERVER_ID,
        recipe_name: "Apfelkuchen",
        token: "a1b2c3d4e5f6",
        created_by: user.sub,
        created_by_name: "Lena Neumann",
        created_at: "2026-11-20T09:15:00Z",
        expires_at: "2027-12-12T09:15:00Z",
        is_active: true,
      },
      {
        id: "s2",
        recipe_id: SERVER_ID,
        recipe_name: "Zwetschgendatschi",
        token: "f6e5d4c3b2a1",
        created_by: user.sub,
        created_by_name: "Tom",
        created_at: "2026-09-01T09:15:00Z",
        expires_at: "2026-10-01T09:15:00Z",
        is_active: true,
      },
      {
        id: "s3",
        recipe_id: SERVER_ID,
        recipe_name: "Linsensuppe",
        token: "0a1b2c3d4e5f",
        created_by: user.sub,
        created_by_name: "Tom",
        created_at: "2026-10-01T09:15:00Z",
        expires_at: null,
        is_active: false,
      },
    ],
  },
  "GET /admin/external-images": { status: 200, body: { count: 3 } },
  "POST /admin/ai/test": {
    status: 200,
    body: {
      ok: true,
      models: [
        { purpose: "Text/URL", model: "gpt-6-luna", available: true },
        { purpose: "Foto", model: "gpt-6-luna", available: true },
      ],
    },
  },
};

export const scenarios: Scenario[] = [
  {
    name: "verwaltung-nutzer",
    description:
      "Verwaltung als admin (U.9): Kopfzeile, Sprungleiste, ein Wartender mit „Freischalten als …“, Mitglieder",
    route: "/administration#nutzer",
    seed: { user: adminSelf },
    responses: adminResponses,
    waitForText: "Max Neumann",
  },
  {
    name: "verwaltung-links",
    description:
      "Verwaltung › Geteilte Links (U.9, U.10): Max. Laufzeit, Karte mit „Link kopieren“/„Widerrufen“, inaktive eingeklappt",
    route: "/administration#links",
    seed: { user: adminSelf },
    responses: adminResponses,
    waitForText: "Link kopieren",
  },
  {
    name: "verwaltung-ki",
    description:
      "Verwaltung › KI-Import (U.9) nach „Speichern und prüfen“: Ergebnis je Modell; darunter Wartung mit Anzahl",
    route: "/administration#ki-import",
    seed: { user: adminSelf },
    responses: adminResponses,
    waitForText: "OpenAI-Schlüssel",
    clicks: ["button:has-text('Speichern und prüfen')"],
  },
];
