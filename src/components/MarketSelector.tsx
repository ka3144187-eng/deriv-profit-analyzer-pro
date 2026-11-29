/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  Loader2,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { DerivSymbol } from '../types/deriv';

interface MarketSelectorProps {
  symbols: DerivSymbol[];
  selectedSymbol: DerivSymbol | null;
  onSelectSymbol: (symbol: DerivSymbol) => void;
  isLoadingSymbols: boolean;
  isLoadingContracts: boolean;
  disabled?: boolean;
}

export const MarketSelector: React.FC<MarketSelectorProps> = ({
  symbols,
  selectedSymbol,
  onSelectSymbol,
  isLoadingSymbols,
  isLoadingContracts,
  disabled = false,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const dropdownRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  // Discover all unique market categories dynamically from the official API results
  const categories = useMemo(() => {
    const set = new Set<string>();
    symbols.forEach((s) => {
      const cat = s.market_display_name || s.market;
      if (cat) set.add(cat);
    });
    return Array.from(set).sort();
  }, [symbols]);

  // Filtered symbols based on user search query and category
  const filteredSymbols = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    return symbols.filter((s) => {
      const cat = s.market_display_name || s.market;
      const matchesCategory = selectedCategory === 'all' || cat === selectedCategory;

      if (!matchesCategory) return false;
      if (!q) return true;

      const name = (s.display_name || '').toLowerCase();
      const code = (s.symbol || '').toLowerCase();
      const submarket = (s.submarket_display_name || '').toLowerCase();

      return name.includes(q) || code.includes(q) || submarket.includes(q);
    });
  }, [symbols, searchQuery, selectedCategory]);

  // Auto-focus search input when opened
  useEffect(() => {
    if (isOpen) {
      setTimeout(() => {
        searchInputRef.current?.focus();
      }, 100);
    }
  }, [isOpen]);

  // Handle outside clicks safely without using a full-screen blocking overlay div
  useEffect(() => {
    if (!isOpen) return;

    const handlePointerDown = (event: PointerEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };

    document.addEventListener('pointerdown', handlePointerDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
    };
  }, [isOpen]);

  const handleSelect = (item: DerivSymbol) => {
    onSelectSymbol(item);
    setIsOpen(false);
    setSearchQuery('');
  };

  return (
    <div className="relative" ref={dropdownRef}>
      <div className="flex items-center justify-between mb-1.5">
        <label className="text-xs font-semibold text-slate-300 tracking-wide uppercase flex items-center gap-1.5">
          <SlidersHorizontal className="w-3.5 h-3.5 text-emerald-400" />
          <span>Market Selection</span>
          {symbols.length > 0 && (
            <span className="text-[11px] text-slate-500 font-mono font-normal">
              ({symbols.length} active)
            </span>
          )}
        </label>
        {isLoadingContracts && (
          <span className="text-[11px] text-amber-400 flex items-center gap-1 font-mono">
            <Loader2 className="w-3 h-3 animate-spin" />
            Loading contracts...
          </span>
        )}
      </div>

      {/* Main trigger button (touch-friendly min-h 48px) */}
      <button
        type="button"
        disabled={disabled || isLoadingSymbols}
        onClick={() => setIsOpen(!isOpen)}
        className={`w-full min-h-[52px] bg-slate-900 border rounded-lg px-3.5 py-2.5 text-left flex items-center justify-between gap-2 transition-all touch-manipulation select-none active:scale-[0.99] ${
          disabled
            ? 'opacity-60 cursor-not-allowed border-slate-800'
            : isOpen
            ? 'border-emerald-500 ring-1 ring-emerald-500/30'
            : 'border-slate-800 hover:border-slate-700 active:bg-slate-850'
        }`}
      >
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          {isLoadingSymbols ? (
            <div className="flex items-center gap-2 text-slate-400 text-xs sm:text-sm">
              <Loader2 className="w-4 h-4 animate-spin text-emerald-400 shrink-0" />
              <span>Loading 89 active markets from Deriv...</span>
            </div>
          ) : selectedSymbol ? (
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <span className="font-bold text-sm text-white truncate">
                  {selectedSymbol.display_name}
                </span>
                <span className="text-xs font-mono px-2 py-0.5 rounded bg-slate-800 text-emerald-300 border border-slate-700/80 shrink-0 font-bold">
                  {selectedSymbol.symbol}
                </span>
              </div>
              <div className="text-[11px] text-slate-400 truncate flex items-center gap-1.5 mt-0.5">
                <span>{selectedSymbol.market_display_name || selectedSymbol.market}</span>
                {selectedSymbol.submarket_display_name && (
                  <>
                    <span aria-hidden="true">&middot;</span>
                    <span>{selectedSymbol.submarket_display_name}</span>
                  </>
                )}
                {selectedSymbol.is_trading_suspended === 1 && (
                  <span className="text-rose-400 font-medium">&middot; Suspended</span>
                )}
              </div>
            </div>
          ) : (
            <span className="text-xs sm:text-sm text-slate-400">
              Select a market from active Deriv list...
            </span>
          )}
        </div>
        <ChevronDown
          className={`w-4 h-4 text-slate-400 shrink-0 transition-transform ${
            isOpen ? 'rotate-180' : ''
          }`}
        />
      </button>

      {/* Dropdown Menu - Mobile modal / Desktop overlay */}
      {isOpen && (
        <div className="fixed inset-x-2 bottom-2 top-16 sm:inset-auto sm:absolute sm:top-full sm:left-0 sm:right-0 sm:mt-1 z-50 bg-slate-900 border border-slate-700 rounded-xl shadow-2xl overflow-hidden flex flex-col max-h-[85vh] sm:max-h-[480px]">
          {/* Header & Search Bar */}
          <div className="p-3 border-b border-slate-800 bg-slate-950/90">
            <div className="flex items-center justify-between gap-2 mb-2 sm:hidden">
              <span className="text-xs font-bold text-white uppercase tracking-wider">
                Select Market ({symbols.length})
              </span>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                className="p-1 rounded text-slate-400 hover:text-white"
                aria-label="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                ref={searchInputRef}
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search market name or symbol (e.g. Volatility, 100, EUR)..."
                className="w-full bg-slate-900 border border-slate-700 rounded-md pl-9 pr-8 py-2 text-xs sm:text-sm text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {/* Category Filter Chips */}
            {categories.length > 0 && (
              <div className="flex items-center gap-1.5 overflow-x-auto mt-2 pt-1 pb-1 no-scrollbar">
                <button
                  type="button"
                  onClick={() => setSelectedCategory('all')}
                  className={`px-2.5 py-1 rounded text-[11px] font-medium whitespace-nowrap transition-colors touch-manipulation ${
                    selectedCategory === 'all'
                      ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 font-bold'
                      : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800 bg-slate-900 border border-slate-800'
                  }`}
                >
                  All ({symbols.length})
                </button>
                {categories.map((cat) => {
                  const count = symbols.filter(
                    (s) => (s.market_display_name || s.market) === cat
                  ).length;
                  return (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setSelectedCategory(cat)}
                      className={`px-2.5 py-1 rounded text-[11px] font-medium whitespace-nowrap transition-colors touch-manipulation ${
                        selectedCategory === cat
                          ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 font-bold'
                          : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800 bg-slate-900 border border-slate-800'
                      }`}
                    >
                      {cat} ({count})
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Markets List (min-h-[48px] touch targets for Android Chrome) */}
          <div className="overflow-y-auto divide-y divide-slate-800/60 flex-1 overscroll-contain">
            {filteredSymbols.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-400">
                {symbols.length === 0 ? (
                  <div className="flex flex-col items-center gap-2">
                    <Loader2 className="w-5 h-5 text-emerald-400 animate-spin" />
                    <span>Connecting to Deriv market feed...</span>
                  </div>
                ) : (
                  <span>No markets matching &quot;{searchQuery}&quot;</span>
                )}
              </div>
            ) : (
              filteredSymbols.map((item) => {
                const isSelected = selectedSymbol?.symbol === item.symbol;
                const isSuspended = item.is_trading_suspended === 1;

                return (
                  <button
                    key={item.symbol}
                    type="button"
                    disabled={isSuspended}
                    onClick={() => handleSelect(item)}
                    className={`w-full min-h-[48px] px-3.5 py-2.5 text-left flex items-center justify-between gap-3 transition-colors touch-manipulation active:bg-emerald-950/70 ${
                      isSelected
                        ? 'bg-emerald-950/40 text-emerald-300'
                        : isSuspended
                        ? 'opacity-40 cursor-not-allowed bg-slate-950/30'
                        : 'hover:bg-slate-800/80 text-slate-200'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="text-xs sm:text-sm font-semibold text-white truncate">
                          {item.display_name}
                        </span>
                        <span className="font-mono text-[11px] font-bold text-slate-300 bg-slate-800 px-1.5 py-0.5 rounded border border-slate-700/60 shrink-0">
                          {item.symbol}
                        </span>
                        {item.display_name?.includes('(1s)') && (
                          <span className="text-[10px] px-1 rounded bg-teal-950 text-teal-300 border border-teal-800/60 font-mono">
                            1s
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-400 truncate flex items-center gap-1.5 mt-0.5">
                        <span>{item.market_display_name || item.market}</span>
                        {item.submarket_display_name && (
                          <>
                            <span aria-hidden="true">&middot;</span>
                            <span>{item.submarket_display_name}</span>
                          </>
                        )}
                        {isSuspended && (
                          <span className="text-rose-400 font-medium">&middot; Closed</span>
                        )}
                      </div>
                    </div>
                    {isSelected && (
                      <Check className="w-4 h-4 text-emerald-400 shrink-0 stroke-[2.5]" />
                    )}
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
};
