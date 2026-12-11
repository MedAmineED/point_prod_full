'use client';

import { Icon } from './Icon';

interface Props {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  label?: string;
  className?: string;
  autoFocus?: boolean;
}

export function SearchField({ value, onChange, placeholder = 'Rechercher', label = placeholder, className, autoFocus }: Props) {
  return (
    <label className={`search${className ? ` ${className}` : ''}`}>
      <Icon name="search" size={16} />
      <span className="sr-only">{label}</span>
      <input className="input" type="search" placeholder={placeholder} value={value} autoFocus={autoFocus} onChange={(event) => onChange(event.target.value)} />
      {value && <button type="button" className="search-clear" aria-label="Effacer la recherche" onClick={() => onChange('')}><Icon name="close" size={14} /></button>}
    </label>
  );
}
