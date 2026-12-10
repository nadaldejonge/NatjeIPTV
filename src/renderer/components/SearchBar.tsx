import type { ReactElement } from "react";
import { useRef } from "react";
import { AlertCircle, CheckCircle2, Filter, Loader2, Search } from "lucide-react";
import type { SearchProgress } from "../lib/progressiveSearch";

type Props = {
  value: string;
  total: number;
  isLoading: boolean;
  progress?: SearchProgress | null;
  scopeLabel: string;
  countries: string[];
  hiddenCountries: string[];
  onChange: (value: string) => void;
  onSearch: (query?: string) => void;
  onToggleCountry: (country: string) => void;
};

export default function SearchBar({
  value,
  total,
  isLoading,
  progress,
  scopeLabel,
  countries,
  hiddenCountries,
  onChange,
  onSearch,
  onToggleCountry
}: Props): ReactElement {
  const inputRef = useRef<HTMLInputElement>(null);
  return (
    <div className="search-row">
      <label className="search-box">
        <Search size={18} />
        <input
          ref={inputRef}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              onSearch(event.currentTarget.value);
            }
          }}
          placeholder={`Zoek ${scopeLabel}`}
          enterKeyHint="search"
        />
      </label>
      <button className="search-action" onClick={() => onSearch(inputRef.current?.value ?? value)} disabled={!value.trim()}>
        {isLoading ? <Loader2 className="spin" size={17} /> : <Search size={17} />}
        Zoeken
      </button>
      {countries.length > 0 && (
        <details className="country-filter">
          <summary title="Landen filteren" aria-label="Landen filteren">
            <Filter size={17} />
            <span>Landen</span>
            {hiddenCountries.length > 0 && <strong>{hiddenCountries.length}</strong>}
          </summary>
          <div className="country-menu">
            {countries.map((country) => {
              const enabled = !hiddenCountries.includes(country);
              return (
                <label key={country}>
                  <input type="checkbox" checked={enabled} onChange={() => onToggleCountry(country)} />
                  <span className="country-flag">{flagForCountry(country)}</span>
                  <span>{country === "OTHER" ? "Overige" : country === "GB" ? "GB / UK" : country}</span>
                </label>
              );
            })}
          </div>
        </details>
      )}
      <div className="counter">{isLoading ? "Zoeken…" : `${total} zichtbaar`}</div>
      {progress && <div className="desktop-search-feedback" data-phase={progress.phase} role={progress.phase === "error" ? "alert" : "status"} aria-live="polite" aria-atomic="true">
        {isLoading ? <span className="desktop-search-spinner" aria-hidden="true" /> : progress.phase === "done" ? <CheckCircle2 size={24} aria-hidden="true" /> : <AlertCircle size={24} aria-hidden="true" />}
        <div className="desktop-search-message">
          <strong>{isLoading ? "Bezig met zoeken…" : progress.phase === "done" ? "Zoeken afgerond" : progress.phase === "cancelled" ? "Druk op Zoeken" : "Zoeken niet voltooid"}</strong>
          <span>{progress.message}</span>
        </div>
        {isLoading && <div className="desktop-search-counts">
          <strong>{progress.results} resultaten</strong>
          <span>{progress.total ? `${progress.completed}/${progress.total} categorieën doorzocht` : "Provider benaderen…"}</span>
        </div>}
        {isLoading && <progress className="desktop-search-progress" aria-label="Categorieën doorzocht" max={progress.total || 1} value={progress.total ? progress.completed : undefined} />}
      </div>}
    </div>
  );
}

function flagForCountry(country: string): string {
  if (!/^[A-Z]{2}$/.test(country)) {
    return country === "ASIA" ? "🌏" : "▣";
  }

  return String.fromCodePoint(...country.split("").map((letter) => 127397 + letter.charCodeAt(0)));
}
