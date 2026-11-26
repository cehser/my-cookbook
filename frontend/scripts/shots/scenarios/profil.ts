/** Profil (U.8). */

import type { Scenario } from "../types.ts";
import { adminUser, profileUser } from "./common.ts";

export const scenarios: Scenario[] = [
  {
    name: "profil-editor",
    description:
      "Profil als editor (U.8): Name, E-Mail, Rolle „Bearbeiten“, Darstellung „nur dieses Gerät“",
    route: "/settings",
    seed: { user: profileUser },
    themes: ["hell"],
    waitForText: "lena@example.org",
  },
  {
    name: "profil-admin",
    description:
      "Profil als admin (U.8): Zeile „Verwaltung“ mit Untertitel, Zähler 2 an Zeile und Profil-Tab",
    route: "/settings",
    seed: { user: { ...profileUser, role: "admin" } },
    responses: {
      "GET /admin/users": {
        status: 200,
        body: [
          adminUser("Lena Neumann", "admin"),
          adminUser("Max Neumann", "pending"),
          adminUser("Oma", "pending"),
          adminUser("Tom", "editor"),
        ],
      },
    },
    themes: ["hell"],
    waitForText: "Nutzer, KI, Links, Wartung",
  },
  {
    name: "profil-pending",
    description:
      "Profil als pending (U.8): Rolle „Wartet auf Freigabe“, keine Verwaltung",
    route: "/settings",
    seed: { user: { ...profileUser, role: "pending" } },
    themes: ["hell"],
    waitForText: "Wartet auf Freigabe",
  },
  {
    name: "profil-abmelden-offen",
    description:
      "Abmelden mit offener Vormerkung (12.9): „Trotzdem abmelden?“, „1 Änderung ist noch nicht übertragen …“, Abmelden / Angemeldet bleiben",
    route: "/settings",
    seed: {
      user: profileUser,
      // Löschung mit Frist weit in der Zukunft: wird beim Laden nicht gesendet
      idb: {
        pendingDeletes: [
          { sub: profileUser.sub, uuid: "del-1", dueAt: 4102444800000 },
        ],
      },
    },
    waitForText: "lena@example.org",
    clicks: [".profile-link-item.text-danger", { waitFor: "[role='dialog']" }],
  },
];
