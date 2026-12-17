import React, { useState, useEffect } from 'react';
import { useAuth } from '../contexts/AuthContext';

export interface SavedFilterPreset<T = Record<string, any>> {
  id: string;
  name: string;
  filters: T;
  createdAt: number;
}

interface SavedFiltersBarProps<T = Record<string, any>> {
  scope: 'invoices' | 'fleet' | 'maintenance';
  currentFilters: T;
  onApplyFilter: (filters: T) => void;
  quickSuggestions?: { label: string; filters: T }[];
  placeholder?: string;
}

export function SavedFiltersBar<T extends Record<string, any>>({
  scope,
  currentFilters,
  onApplyFilter,
  quickSuggestions = [],
  placeholder = 'Ex: Meus filtros favoritos',
}: SavedFiltersBarProps<T>) {
  const { user, userData } = useAuth();
  const uid = userData?.uid || user?.uid || 'guest';
  const storageKey = `rota360_saved_filters_${uid}_${scope}`;

  const [presets, setPresets] = useState<SavedFilterPreset<T>[]>(() => {
    try {
      const raw = localStorage.getItem(storageKey);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });

  const [isAdding, setIsAdding] = useState(false);
  const [presetName, setPresetName] = useState('');

  useEffect(() => {
    try {
      const raw = localStorage.getItem(storageKey);
      setPresets(raw ? JSON.parse(raw) : []);
    } catch {
      setPresets([]);
    }
  }, [storageKey]);

  const persistPresets = (next: SavedFilterPreset<T>[]) => {
    setPresets(next);
    try {
      localStorage.setItem(storageKey, JSON.stringify(next));
    } catch (e) {
      console.error('Erro ao salvar filtro favorito:', e);
    }
  };

  const handleSavePreset = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const trimmed = presetName.trim();
    if (!trimmed) return;

    const newPreset: SavedFilterPreset<T> = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      name: trimmed,
      filters: JSON.parse(JSON.stringify(currentFilters)),
      createdAt: Date.now(),
    };

    persistPresets([newPreset, ...presets.filter((p) => p.name.toLowerCase() !== trimmed.toLowerCase())]);
    setPresetName('');
    setIsAdding(false);
  };

  const handleDeletePreset = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    persistPresets(presets.filter((p) => p.id !== id));
  };

  const isPresetActive = (filters: T) => {
    try {
      return JSON.stringify(filters) === JSON.stringify(currentFilters);
    } catch {
      return false;
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-outline-variant/40">
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-on-surface-variant mr-1">
        <span className="material-symbols-outlined text-[16px] text-primary">bookmark</span>
        Filtros Salvos:
      </span>

      {quickSuggestions.map((sug) => {
        const active = isPresetActive(sug.filters);
        return (
          <button
            key={sug.label}
            type="button"
            onClick={() => onApplyFilter(sug.filters)}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium border transition-colors ${
              active
                ? 'bg-primary text-on-primary border-primary shadow-sm'
                : 'bg-surface-container-low text-on-surface border-outline-variant hover:bg-surface-container'
            }`}
            title={`Aplicar filtro rápido: ${sug.label}`}
          >
            <span className="material-symbols-outlined text-[14px]">bolt</span>
            <span>{sug.label}</span>
          </button>
        );
      })}

      {presets.map((preset) => {
        const active = isPresetActive(preset.filters);
        return (
          <div
            key={preset.id}
            onClick={() => onApplyFilter(preset.filters)}
            className={`inline-flex items-center gap-1.5 pl-2.5 pr-1.5 py-1 rounded-lg text-xs font-medium border cursor-pointer transition-colors ${
              active
                ? 'bg-primary text-on-primary border-primary shadow-sm'
                : 'bg-surface-container-lowest text-on-surface border-outline-variant hover:bg-surface-container'
            }`}
            title={`Aplicar filtro salvo: ${preset.name}`}
          >
            <span>{preset.name}</span>
            <button
              type="button"
              onClick={(e) => handleDeletePreset(preset.id, e)}
              className={`p-0.5 rounded transition-colors ${
                active
                  ? 'hover:bg-white/20 text-on-primary'
                  : 'hover:bg-error/10 text-on-surface-variant hover:text-error'
              }`}
              title="Remover filtro salvo"
            >
              <span className="material-symbols-outlined text-[14px]">close</span>
            </button>
          </div>
        );
      })}

      {isAdding ? (
        <form onSubmit={handleSavePreset} className="inline-flex items-center gap-1.5">
          <input
            type="text"
            value={presetName}
            onChange={(e) => setPresetName(e.target.value)}
            placeholder={placeholder}
            autoFocus
            className="px-2.5 py-1 text-xs rounded-lg border border-primary bg-surface-container-lowest text-on-surface outline-none focus:ring-2 focus:ring-primary/30 w-44"
          />
          <button
            type="submit"
            disabled={!presetName.trim()}
            className="px-2.5 py-1 bg-primary text-on-primary rounded-lg text-xs font-semibold hover:opacity-90 disabled:opacity-50 transition-opacity"
          >
            Salvar
          </button>
          <button
            type="button"
            onClick={() => {
              setIsAdding(false);
              setPresetName('');
            }}
            className="px-2 py-1 text-xs font-medium text-on-surface-variant hover:text-on-surface rounded-lg hover:bg-surface-container transition-colors"
          >
            Cancelar
          </button>
        </form>
      ) : (
        <button
          type="button"
          onClick={() => setIsAdding(true)}
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold text-primary border border-dashed border-primary/50 hover:bg-primary/10 transition-colors"
          title="Salvar configuração atual de filtros"
        >
          <span className="material-symbols-outlined text-[15px]">bookmark_add</span>
          <span>Salvar Filtro Atual</span>
        </button>
      )}
    </div>
  );
}
