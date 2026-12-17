import { useCallback, useEffect, useState } from 'react';
import type { Color } from './pylos';

const STORAGE_KEY = 'pylos-match-wins-v1';
type Names = Record<Color, string>;
type WinBook = Record<string, Record<string, number>>;

function matchPair(names: Names) {
  const identify = (name: string, color: Color) => {
    const normalized = name.trim().replace(/\s+/g, ' ').normalize('NFKC').toLowerCase();
    return normalized ? `name:${normalized}` : `default:${color}`;
  };
  let W = identify(names.W, 'W');
  let B = identify(names.B, 'B');
  // If two friends share a name, keep their counters separate by seat.
  if (W === B) { W += ':W'; B += ':B'; }
  return { key: JSON.stringify([W, B].sort()), ids: { W, B } };
}

function storedCount(value: unknown): number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : 0;
}

function loadBook(): WinBook {
  try {
    const data: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
    return data && typeof data === 'object' && !Array.isArray(data) ? data as WinBook : {};
  } catch { return {}; }
}

export function useMatchWins(names: Names) {
  const [book, setBook] = useState<WinBook>(loadBook);
  const pair = matchPair(names);
  const wins: Record<Color, number> = {
    W: storedCount(book[pair.key]?.[pair.ids.W]),
    B: storedCount(book[pair.key]?.[pair.ids.B]),
  };

  // Pass the names for the completed game, not the currently edited menu fields.
  const adjustWin = useCallback((gameNames: Names, color: Color, delta: 1 | -1) => {
    const { key, ids } = matchPair(gameNames);
    setBook((current) => {
      const pairWins = current[key] || {};
      const before = storedCount(pairWins[ids[color]]);
      const after = Math.max(0, before + delta);
      if (before === after) return current;
      return { ...current, [key]: { ...pairWins, [ids[color]]: after } };
    });
  }, []);

  const resetPair = useCallback((gameNames: Names) => {
    const { key } = matchPair(gameNames);
    setBook((current) => {
      if (!Object.prototype.hasOwnProperty.call(current, key)) return current;
      const next = { ...current };
      delete next[key];
      return next;
    });
  }, []);

  useEffect(() => {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(book)); } catch { /* Keep the tally for this session. */ }
  }, [book]);

  return { wins, adjustWin, resetPair };
}