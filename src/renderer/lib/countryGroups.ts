/** Shared by categories, search, recent items and startup. Keep persisted country codes. */
const countryAliases: Record<string, string> = {
  UK: "GB", USA: "US", AUS: "AU", IND: "IN", AFG: "AF", ISL: "IS",
  GER: "DE", DEU: "DE", NLD: "NL", BEL: "BE", FRA: "FR", ESP: "ES", PRT: "PT", EX: "EX-YU"
};
export const canonicalCountryCode = (code: string): string => countryAliases[code] ?? code;

export function countryCodeFromText(value: string): string | null {
  const text = value.normalize("NFKC").trim().toUpperCase().replace(/^[^\p{L}\p{N}]+/u, "");
  const quality = text.match(/^([248]K)(?=$|[\s\p{P}\p{S}])/u);
  if (quality) return quality[1];
  if (/^(?:ASIA|ASIAN|AZI[EË])(?=$|[\s\p{P}\p{S}])/u.test(text)) return "ASIA";
  if (/^(?:EX[\s_-]*(?:YU|U|YUGOSLAVIA)|EXXIU|EXXU)(?=$|[\s\p{P}\p{S}])/u.test(text)) return "EX-YU";
  const match = text.match(/^([A-Z]{2,3})(?=$|[\s\p{P}\p{S}])/u);
  return match ? canonicalCountryCode(match[1]) : null;
}

/** Preserve a restrictive selection as an allowlist, including previously unrecognised groups. */
export function restoreCountrySelection(names: string[], hidden: string[], version = 0, allowed?: string[]): { hidden: string[]; allowed?: string[] } {
  const disabled = new Set(hidden.map(canonicalCountryCode));
  const codes = [...new Set(names.map((name) => countryCodeFromText(name) ?? "OTHER"))];
  let enabled = allowed?.map(canonicalCountryCode);
  if (!enabled && version < 3 && hidden.length >= 4) {
    const countries = codes.filter((code) => /^[A-Z]{2,3}$/.test(code) && code !== "ASIA" && code !== "OTHER");
    if (countries.length && countries.filter((code) => disabled.has(code)).length / countries.length >= 0.75) {
      enabled = countries.filter((code) => !disabled.has(code));
    }
  }
  if (enabled) {
    for (const code of codes) if (enabled.includes(code)) disabled.delete(code); else disabled.add(code);
  }
  return { hidden: [...disabled].sort(), allowed: enabled };
}

/** Upgrade a legacy "hide almost every country" selection without changing an explicit new choice. */
export function migrateRegionFilters(names: string[], hidden: string[], version = 0): string[] {
  if (version >= 2 || hidden.length < 4) return hidden;
  const all = new Set(names.map(countryCodeFromText).filter((x): x is string => Boolean(x)));
  const legacy = [...all].filter((x) => x !== "ASIA" && x !== "EX-YU");
  if (legacy.length === 0 || legacy.filter((x) => hidden.includes(x)).length / legacy.length < 0.75) return hidden;
  return [...new Set([...hidden, ...["ASIA", "EX-YU"].filter((x) => all.has(x))])].sort();
}
