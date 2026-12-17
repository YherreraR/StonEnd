import { useCallback, useState } from 'react';

export interface ScoreEntry { name: string; score: number; moves: number; margin: number; date: string; }
const KEY = 'pylos-highscores-v1';

function load(): ScoreEntry[] {
  try { return JSON.parse(localStorage.getItem(KEY) || '[]'); } catch { return []; }
}

export function useHighScores() {
  const [scores, setScores] = useState<ScoreEntry[]>(load);
  const add = useCallback((e: ScoreEntry) => {
    const next = [...load(), e].sort((a, b) => b.score - a.score).slice(0, 10);
    try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* Keep the score for this session. */ }
    setScores(next);
    return next.findIndex((x) => x === e);
  }, []);
  const clear = useCallback(() => {
    try { localStorage.removeItem(KEY); } catch { /* Storage may be unavailable. */ }
    setScores([]);
  }, []);
  return { scores, add, clear };
}
