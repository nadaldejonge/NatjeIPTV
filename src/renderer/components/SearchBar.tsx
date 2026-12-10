import type { ReactElement } from "react";
import { useRef } from "react";
import { Filter, Loader2, Search } from "lucide-react";

type Props = {
  value: string;
  total: number;
  isLoading: boolean;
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
      <div className="counter">{total} zichtbaar</div>
    </div>
  );
}

function flagForCountry(country: string): string {
  if (!/^[A-Z]{2}$/.test(country)) {
    return country === "ASIA" ? "🌏" : "▣";
  }

  return String.fromCodePoint(...country.split("").map((letter) => 127397 + letter.charCodeAt(0)));
}
