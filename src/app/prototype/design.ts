export const concepts = {
  a: { name: "Living Neighborhood", description: "Hangat, editorial, dekat dengan lingkungan." },
  b: { name: "Clear & Civic", description: "Informasi dan layanan utama lebih cepat terbaca." },
  c: { name: "Orbit Warga", description: "Identitas geometris dengan akses layanan yang ringkas." },
} as const;
export type Variant = keyof typeof concepts;
export type Screen = "" | "ipl" | "kas-rt" | "market";
export function isVariant(value: string): value is Variant {
  return Object.prototype.hasOwnProperty.call(concepts, value);
}
export function isScreen(value: string): value is Screen {
  return ["", "ipl", "kas-rt", "market"].includes(value);
}
export function prototypePath(variant: Variant, screen: Screen = "") {
  return "/prototype/" + variant + (screen ? "/" + screen : "");
}

/** Only our known same-origin prototype paths may change the existing login destination. */
export function prototypeLoginDestination(value: string | null): string | null {
  if (!value || !value.startsWith("/prototype") || value.includes("\\") || /[\u0000-\u001f\u007f]/.test(value)) return null;
  const path = value.split("?")[0];
  if (path === "/prototype") return value;
  const parts = path.split("/");
  if (parts.length < 3 || parts.length > 4 || parts[1] !== "prototype" || !isVariant(parts[2]) || !isScreen(parts[3] ?? "")) return null;
  return value;
}
