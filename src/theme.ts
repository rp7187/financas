/** Tema escolhido neste aparelho: "auto" segue o aparelho. Preferência local (não sincroniza). */
export type Theme = "auto" | "light" | "dark";
const KEY = "financas-tema";

export function getTheme(): Theme {
  try {
    const v = localStorage.getItem(KEY);
    return v === "light" || v === "dark" ? v : "auto";
  } catch {
    return "auto";
  }
}

export function applyTheme(t: Theme = getTheme()) {
  const root = document.documentElement;
  if (t === "auto") root.removeAttribute("data-theme");
  else root.setAttribute("data-theme", t);
  // cor da barra de status do navegador/app = fundo do tema
  const dark = t === "dark" || (t === "auto" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  const bg = getComputedStyle(root).getPropertyValue("--bg").trim() || (dark ? "#12100e" : "#f4f1eb");
  document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.setAttribute("content", bg));
}


export function setTheme(t: Theme) {
  try {
    if (t === "auto") localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, t);
  } catch { /* sem armazenamento: vale só nesta sessão */ }
  applyTheme(t);
}
