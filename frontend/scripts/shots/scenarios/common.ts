/**
 * Bausteine, die mehrere Themendateien der Szenarien nutzen. Was nur ein
 * Thema braucht, bleibt in dessen Datei.
 */

export const SERVER_ID = "8b1e4c7a-2d39-4f56-a0e8-6c3b9d2f7e15";

export const apfelkuchen = {
  id: SERVER_ID,
  recipe_name: "Apfelkuchen",
  tags: ["Kuchen"],
  data: {
    subtitle: "vom Server",
    ingredients: [
      { name: "Äpfel", amounts: [{ amount: 1, unit: "kg" }], section: "" },
    ],
    steps: [{ step: "Äpfel schälen.", section: "" }],
  },
};

export const user = {
  sub: "c0ffee00-0000-4000-8000-000000000001",
  name: "Test",
  role: "editor",
};

export const profileUser = {
  ...user,
  name: "Lena Neumann",
  email: "lena@example.org",
};

export function adminUser(name: string, role: string) {
  return {
    oidc_sub: crypto.randomUUID(),
    display_name: name,
    email: null,
    given_name: null,
    family_name: null,
    role,
    created_at: "2026-11-01T10:00:00Z",
    last_login: null,
  };
}
