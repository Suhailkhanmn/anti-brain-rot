/** Built-in color themes from Microsoft VS Code 1.149.0; see LICENSES/microsoft-vscode.txt. */
type ThemeOption = { readonly id: string; readonly label: string; readonly group: "Dark" | "Light" | "High contrast" };
export const themes = [
  {
    "id": "dark-2026",
    "label": "Dark 2026",
    "group": "Dark"
  },
  {
    "id": "dark-modern",
    "label": "Dark Modern",
    "group": "Dark"
  },
  {
    "id": "dark-plus",
    "label": "Dark+",
    "group": "Dark"
  },
  {
    "id": "dark-visual-studio",
    "label": "Dark (Visual Studio)",
    "group": "Dark"
  },
  {
    "id": "light-2026",
    "label": "Light 2026",
    "group": "Light"
  },
  {
    "id": "light-modern",
    "label": "Light Modern",
    "group": "Light"
  },
  {
    "id": "light-plus",
    "label": "Light+",
    "group": "Light"
  },
  {
    "id": "light-visual-studio",
    "label": "Light (Visual Studio)",
    "group": "Light"
  },
  {
    "id": "abyss",
    "label": "Abyss",
    "group": "Dark"
  },
  {
    "id": "dark-high-contrast",
    "label": "Dark High Contrast",
    "group": "High contrast"
  },
  {
    "id": "kimbie-dark",
    "label": "Kimbie Dark",
    "group": "Dark"
  },
  {
    "id": "light-high-contrast",
    "label": "Light High Contrast",
    "group": "High contrast"
  },
  {
    "id": "monokai",
    "label": "Monokai",
    "group": "Dark"
  },
  {
    "id": "monokai-dimmed",
    "label": "Monokai Dimmed",
    "group": "Dark"
  },
  {
    "id": "quiet-light",
    "label": "Quiet Light",
    "group": "Light"
  },
  {
    "id": "red",
    "label": "Red",
    "group": "Dark"
  },
  {
    "id": "solarized-dark",
    "label": "Solarized Dark",
    "group": "Dark"
  },
  {
    "id": "solarized-light",
    "label": "Solarized Light",
    "group": "Light"
  },
  {
    "id": "tomorrow-night-blue",
    "label": "Tomorrow Night Blue",
    "group": "Dark"
  }
] as const satisfies readonly ThemeOption[];

export type ThemeSelection = "system" | (typeof themes)[number]["id"];

export function parseThemeSelection(value: string | null): ThemeSelection {
    if (value === null || value === "system") return "system";
    const theme = themes.find(option => option.id === value);
    if (!theme) throw new Error("The saved theme is unavailable. Choose a built-in VS Code theme.");
    return theme.id;
}
