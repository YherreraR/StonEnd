import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  Bot,
  Copy,
  Hand,
  Pause,
  Play,
  Radio,
  RotateCcw,
  Users,
  Volume2,
  VolumeX,
  Wifi,
  WifiOff,
} from 'lucide-react';
import Board, { type ActionMeta, type BoardHandle } from './components/Board';
import OnlineModal from './components/OnlineModal';
import { GameState, GameEvent, Pos, newGame, Color } from './game/pylos';
import { useHighScores } from './game/highscores';
import { useMatchWins } from './game/wins';
import { sfx, setMuted, isMuted } from './game/sound';
import { copy, initialLanguage, LANGUAGE_KEY, playerName, statusText, type Language } from './game/i18n';
import { useOnline } from './game/useOnline';
import { rematchRoles } from './game/online';

type Screen = 'start' | 'play' | 'over' | 'scores';
type PlayMode = 'local' | 'online';

const NAME_KEY = 'pylos-names';

const QUICK_REACTIONS = [
  { emoji: '👏', es: '¡Buena jugada!', en: 'Nice move!' },
  { emoji: '🔥', es: '¡Qué nivel!', en: 'On fire!' },
  { emoji: '🤔', es: 'Pensando…', en: 'Thinking…' },
  { emoji: '😱', es: '¡Casi!', en: 'So close!' },
  { emoji: '👑', es: '¡A por la cima!', en: 'For the top!' },
  { emoji: '🫡', es: '¡Buen partido!', en: 'Good game!' },
];

function loadNames(): Record<Color, string> {
  try {
    const saved = JSON.parse(localStorage.getItem(NAME_KEY) || '{}');
    return {
      W: typeof saved.W === 'string' && saved.W !== 'Light' ? saved.W : '',
      B: typeof saved.B === 'string' && saved.B !== 'Dark' ? saved.B : '',
    };
  } catch {
    return { W: '', B: '' };
  }
}

export default function App() {
  const [screen, setScreen] = useState<Screen>('start');
  const [playMode, setPlayMode] = useState<PlayMode>('local');
  const [state, setState] = useState<GameState>(() => newGame());
  const [language, setLanguage] = useState<Language>(initialLanguage);
  const [paused, setPaused] = useState(false);
  const [cursor, setCursor] = useState<Pos | null>(null);
  const [names, setNames] = useState<Record<Color, string>>(loadNames);
  const [muted, setMutedState] = useState(isMuted());
  const [rank, setRank] = useState(-1);
  const [help, setHelp] = useState(false);
  const [winsOpen, setWinsOpen] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [blockedNotice, setBlockedNotice] = useState(false);
  const [selectedColor, setSelectedColor] = useState<'W' | 'B'>(() => {
    try {
      return localStorage.getItem('pylos-color') === 'B' ? 'B' : 'W';
    } catch {
      return 'W';
    }
  });

  const { scores, add, clear } = useHighScores();
  const { wins, adjustWin, resetPair } = useMatchWins(names);

  const startTime = useRef(0);
  const recorded = useRef(false);
  const stateRef = useRef(state);
  stateRef.current = state;
  const boardRef = useRef<BoardHandle>(null);
  const playEvents = useCallback((events: GameEvent[]) => boardRef.current?.playEvents(events), []);

  const t = copy[language];
  const getName = (color: Color) => playerName(color, names, language);

  const resetMatchClock = useCallback(() => {
    setPaused(false);
    setChatOpen(false);
    setWinsOpen(false);
    setHelp(false);
    setCursor({ l: 0, r: 1, c: 1 });
    setScreen('play');
    setRank(-1);
    startTime.current = Date.now();
    recorded.current = false;
  }, []);

  // The board itself always comes from the authoritative start packet / host,
  // so this only adopts the seats and resets the local match clock.
  const beginOnlineMatch = useCallback(
    (matchNames: Record<Color, string>) => {
      setNames(matchNames);
      resetMatchClock();
    },
    [resetMatchClock],
  );

  const online = useOnline({
    language,
    stateRef,
    setState,
    playEvents,
    myName: names.W || names.B,
    onMatchBegin: beginOnlineMatch,
    onRematchStart: resetMatchClock,
  });

  // Stable handle for effects, so the online object's identity never re-runs them.
  const onlineRef = useRef(online);
  onlineRef.current = online;

  const isMyTurn = online.isOnline ? state.turn === online.myColor : true;
  const linkUp = online.isOnline && online.status === 'connected';
  // Only freeze camera and input when a modal, pause menu, or victory overlay covers the board.
  // While waiting for the rival's turn, the player can still orbit and zoom the 3D pyramid freely.
  const boardLocked = screen === 'over' || paused || winsOpen || help || online.lobbyOpen;
  const status = online.isOnline
    ? linkUp
      ? isMyTurn
        ? t.yourTurn
        : t.waitingRival(online.peerName || 'Rival')
      : online.status === 'reconnecting'
        ? t.statusReconnecting
        : t.disconnected
    : statusText(state, names, language);

  // The loser proposes the rematch; the winner accepts or passes. One rule, shared with the hook.
  const roles = online.isOnline ? rematchRoles(state, online.myColor) : null;
  const iAmLoser = roles?.canPropose ?? false;
  const iAmWinner = roles?.canAccept ?? false;
  const loser = roles?.loser ?? null;

  useEffect(() => {
    document.documentElement.lang = language;
    document.title = copy[language].pageTitle;
  }, [language]);

  useEffect(() => {
    try {
      localStorage.setItem(NAME_KEY, JSON.stringify(names));
    } catch {
      /* ignore */
    }
  }, [names]);

  useEffect(() => {
    try {
      localStorage.setItem('pylos-color', selectedColor);
    } catch {
      /* ignore */
    }
  }, [selectedColor]);

  const changeLanguage = useCallback((next: Language) => {
    setLanguage(next);
    try {
      localStorage.setItem(LANGUAGE_KEY, next);
    } catch {
      /* ignore */
    }
    sfx.ui();
  }, []);

  const startLocalGame = useCallback(() => {
    const color = selectedColor;
    const fresh = newGame();
    // Ajustar el turno inicial basado en el color seleccionado
    // Si el jugador selecciona W, el turno comienza con W (siempre es así en nuevo juego)
    // Si selecciona B, aún así el turno comienza con W pero el nombre del jugador es el del color B
    stateRef.current = fresh;
    setState(fresh);
    setWinsOpen(false);
    setHelp(false);
    onlineRef.current.setLobbyOpen(false);
    setPlayMode('local');
    resetMatchClock();
    sfx.ui();
  }, [selectedColor]);

  const onChange = useCallback(
    (s: GameState, meta?: ActionMeta) => {
      stateRef.current = s;
      setState(s);
      if (meta) online.publishAction({ action: meta.action, pos: meta.pos, from: meta.from, to: meta.to, moveCount: s.moveCount });
    },
    [online],
  );

  const onPause = useCallback(() => {
    if (online.isOnline && screen === 'play') {
      online.flash(t.onlineModeBlock, 'info');
      return;
    }
    setPaused((p) => {
      if (screen === 'play') {
        sfx.ui();
        return !p;
      }
      return p;
    });
  }, [online, screen, t.onlineModeBlock]);

  const toggleMute = useCallback(() => {
    const m = !isMuted();
    setMuted(m);
    setMutedState(m);
  }, []);

  /* Game over: victory tally, leaderboard entry, and a nudge to the rival. */
  useEffect(() => {
    if (state.winner && screen === 'play') {
      if (!recorded.current) {
        recorded.current = true;
        const w = state.winner;
        adjustWin(names, w, 1);
        const secs = Math.round((Date.now() - startTime.current) / 1000);
        const final = state.scores[w] + Math.max(0, 300 - secs);
        const r = add({
          name: playerName(w, names, language),
          score: final,
          moves: state.moveCount,
          margin: state.reserves[w],
          date: new Date().toLocaleDateString(),
        });
        setRank(r);
      }
      // Short delay lets the victory burst breathe, then the rematch choice is right there.
      const timeout = setTimeout(() => setScreen('over'), 850);
      return () => clearTimeout(timeout);
    }
  }, [state, screen, add, adjustWin, names, language]);

  /* Global shortcuts */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (online.lobbyOpen || winsOpen || help) {
        if (e.key === 'Escape') {
          e.preventDefault();
          setWinsOpen(false);
          setHelp(false);
          online.setLobbyOpen(false);
        }
        return;
      }
      if ((e.target as HTMLElement).closest('button, input, textarea, select, [contenteditable="true"]')) return;
      if (e.key === 'r' || e.key === 'R') {
        if (screen !== 'start' && !online.isOnline) startLocalGame();
      }
      if ((e.key === 'Enter' || e.key === ' ') && (screen === 'start' || screen === 'over') && !online.isOnline) startLocalGame();
      if (e.key === 'm' || e.key === 'M') toggleMute();
      if (e.key === 'c' || e.key === 'C') {
        if (online.isOnline && linkUp) {
          e.preventDefault();
          setChatOpen((c) => !c);
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [screen, startLocalGame, toggleMute, winsOpen, help, online, online.lobbyOpen, linkUp]);

  const noticeTone: Record<string, string> = {
    info: 'bg-[#241628]/95 text-amber-100 ring-white/20',
    good: 'bg-emerald-400 text-emerald-950 ring-emerald-200/40',
    warn: 'bg-rose-500 text-white ring-white/20',
    chat: 'bg-amber-300 text-amber-950 ring-white/40',
  };

  // Theme system with dynamic colors based on turn
  const turnGradientColor = state.turn === 'W' 
    ? 'rgba(251,191,36,0.25)'  // Amber warm for White
    : 'rgba(150,110,255,0.26)'  // Purple cool for Black
  
  const accentColor = state.turn === 'W' 
    ? 'amber-400' 
    : 'violet-400'

  return (
    <div
      className="fixed inset-0 flex flex-col overflow-hidden bg-gray-900/90 text-amber-50 select-none"
      style={{ 
        background: 'radial-gradient(ellipse at 50% 30%, #1e293b 0%, #0f172a 60%, #0a0a0f 100%)' 
      }}
    >
      {/* ambient glow that reacts to the active turn */}
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute inset-0 transition-opacity duration-700 ${state.winner ? 'opacity-70' : 'opacity-40'}`}
        style={{
          background: `radial-gradient(circle at ${state.turn === 'W' ? '20%' : '80%'} 10%, ${accentColor}40 0%, transparent 50%)`,
        }}
      />

      {/* HUD */}
      {screen !== 'start' && screen !== 'scores' && (
        <header className="relative z-10 flex items-stretch justify-between gap-2 px-3 pt-3 sm:px-6">
          <PlayerCard
            color="W"
            label={getName('W')}
            reserve={state.reserves.W}
            score={state.scores.W}
            wins={wins.W}
            winsLabel={t.matchWins(wins.W)}
            active={state.turn === 'W' && !state.winner}
            turnLabel={t.turnLabel}
            pointsLabel={t.points}
            badge={online.isOnline ? (online.myColor === 'W' ? t.youBadge : t.rivalBadge) : selectedColor === 'W' ? t.youBadge : undefined}
          />

          <div className="flex flex-col items-center justify-center gap-1">
            <div className="flex items-baseline gap-1.5">
              <span className="text-[10px] uppercase tracking-[0.14em] text-amber-200/50 sm:tracking-[0.28em]">{t.move}</span>
              <span className="font-black text-2xl tabular-nums leading-none">{state.moveCount}</span>
            </div>

            {online.isOnline && (
              <div className="flex items-center gap-1.5 rounded-full border border-white/10 bg-black/45 px-2.5 py-0.5 font-mono text-[10px] font-bold">
                <span className={`h-1.5 w-1.5 rounded-full ${linkUp ? 'bg-emerald-400 shadow-[0_0_8px_#34d399]' : 'animate-ping bg-amber-400'}`} />
                <button type="button" onClick={() => online.setLobbyOpen(true)} className="tracking-widest text-emerald-200 transition hover:text-white">
                  #{online.code}
                </button>
                {linkUp && online.latency > 0 && <span className={online.latency < 220 ? 'text-emerald-300' : 'text-amber-300'}>{online.latency}ms</span>}
                {!linkUp && <span className="text-amber-200/70">{online.relays}/{3}</span>}
              </div>
            )}

            <div className="mt-0.5 flex gap-1">
              {!online.isOnline && (
                <IconBtn onClick={onPause} title={paused ? t.resumeTitle : t.pause} active={paused}>
                  {paused ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
                </IconBtn>
              )}
              {online.isOnline && linkUp && (
                <IconBtn onClick={() => setChatOpen((c) => !c)} title={t.quickChat} active={chatOpen}>
                  <Hand className="h-3.5 w-3.5" />
                </IconBtn>
              )}
              <IconBtn onClick={toggleMute} title={muted ? t.unmute : t.mute}>
                {muted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
              </IconBtn>
            </div>
            <LanguageSwitch language={language} onChange={changeLanguage} label={t.language} />
          </div>

          <PlayerCard
            color="B"
            label={getName('B')}
            reserve={state.reserves.B}
            score={state.scores.B}
            wins={wins.B}
            winsLabel={t.matchWins(wins.B)}
            active={state.turn === 'B' && !state.winner}
            turnLabel={t.turnLabel}
            pointsLabel={t.points}
            badge={online.isOnline ? (online.myColor === 'B' ? t.youBadge : t.rivalBadge) : selectedColor === 'B' ? t.youBadge : undefined}
            right
          />
        </header>
      )}

      <main className="relative z-0 flex min-h-0 flex-1">
        {(screen === 'play' || screen === 'over') && (
          <Board
            ref={boardRef}
            state={state}
            language={language}
            paused={boardLocked}
            dialogOpen={winsOpen || help || online.lobbyOpen}
            isOnline={online.isOnline}
            myTurn={isMyTurn && linkUp}
            onBlockedClick={() => {
              setBlockedNotice(true);
              window.setTimeout(() => setBlockedNotice(false), 2000);
            }}
            onChange={onChange}
            onPause={onPause}
            cursor={cursor}
            setCursor={setCursor}
          />
        )}

        {/* Reactions drawer */}
        {chatOpen && online.isOnline && linkUp && screen === 'play' && (
          <div className="pointer-events-none absolute inset-x-0 top-2 z-20 flex justify-center px-3 animate-[fadein_.2s_ease]" onClick={() => setChatOpen(false)}>
            <div className="pointer-events-auto flex max-w-full flex-wrap justify-center gap-1.5 rounded-2xl border border-emerald-300/25 bg-[#1e1422]/95 p-2 shadow-2xl backdrop-blur-md" onClick={(e) => e.stopPropagation()}>
              {QUICK_REACTIONS.map((item) => (
                <button
                  key={item.emoji}
                  type="button"
                  onClick={() => {
                    online.react(item.emoji, language === 'es' ? item.es : item.en);
                    setChatOpen(false);
                  }}
                  className="flex items-center gap-1.5 rounded-xl bg-white/8 px-2.5 py-1.5 text-[11px] font-bold text-amber-50 transition hover:bg-emerald-400/25 active:scale-95"
                >
                  <span className="text-sm">{item.emoji}</span>
                  <span className="hidden sm:inline">{language === 'es' ? item.es : item.en}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Rematch proposal from the losing side — only the winner sees it */}
        {online.rematchFrom && (
          <div className="absolute inset-x-0 top-2 z-30 flex justify-center px-3 animate-[fadein_.25s_ease]">
            <div className="flex max-w-full flex-wrap items-center justify-center gap-2 rounded-2xl border border-emerald-200/40 bg-emerald-400 px-3.5 py-2 text-emerald-950 shadow-2xl">
              <Users className="h-4 w-4 shrink-0 animate-bounce" />
              <p className="min-w-0 text-xs font-black">{t.rematchRequested(online.rematchFrom)}</p>
              <button type="button" onClick={online.acceptRematch} className="rounded-lg bg-emerald-950 px-2.5 py-1 text-[11px] font-black text-emerald-200 transition hover:bg-black active:scale-95">
                {t.acceptRematch}
              </button>
              <button type="button" onClick={online.declineRematch} className="rounded-lg border border-emerald-950/30 px-2.5 py-1 text-[11px] font-bold text-emerald-950/80 transition hover:bg-emerald-950/10 active:scale-95">
                {t.notNow}
              </button>
            </div>
          </div>
        )}

        {/* Toast */}
        {(online.notice || blockedNotice) && (
          <div className="pointer-events-none absolute inset-x-0 bottom-24 z-40 flex justify-center px-4">
            {blockedNotice ? (
              <div className="flex items-center gap-2 rounded-full bg-rose-500 px-3.5 py-1.5 text-[11px] font-black text-white shadow-xl ring-1 ring-white/20 animate-[fadein_.2s_ease]">
                <WifiOff className="h-3.5 w-3.5" />
                {t.notYourTurn}
              </div>
            ) : (
              <div className={`flex items-center gap-2 rounded-full px-3.5 py-1.5 text-[11px] font-black shadow-xl ring-1 animate-[fadein_.2s_ease] ${noticeTone[online.notice!.kind]}`}>
                {online.notice!.emoji && <span className="text-base leading-none">{online.notice!.emoji}</span>}
                {online.notice!.text}
              </div>
            )}
          </div>
        )}

        {/* Pause */}
        {screen === 'play' && paused && !online.isOnline && (
          <Overlay>
            <h2 className="text-4xl font-black tracking-tight">{t.paused}</h2>
            <p className="text-sm text-amber-200/70">{t.whoseTurn(getName(state.turn))}</p>
            <div className="mt-4 flex w-56 flex-col gap-2">
              <Btn onClick={onPause} primary>
                {t.resume} <Kbd>P</Kbd>
              </Btn>
              <Btn onClick={startLocalGame}>
                {t.restart} <Kbd>R</Kbd>
              </Btn>
              <Btn onClick={() => setWinsOpen(true)}>
                {t.matchScore} · {wins.W} : {wins.B}
              </Btn>
              <Btn onClick={() => setHelp(true)}>{t.howToPlay}</Btn>
              <Btn
                onClick={() => {
                  setPaused(false);
                  setScreen('start');
                }}
              >
                {t.quit}
              </Btn>
            </div>
          </Overlay>
        )}

        {/* Victory */}
        {screen === 'over' && state.winner && (
          <Overlay>
            <div className="text-xs uppercase tracking-[0.4em] text-amber-300/80">
              {online.isOnline ? (iAmWinner ? t.victory : t.score) : t.victory}
            </div>
            <h2 className="bg-gradient-to-b from-amber-100 to-amber-400 bg-clip-text text-center text-4xl font-black tracking-tight text-transparent drop-shadow sm:text-5xl">
              {online.isOnline
                ? iAmWinner
                  ? t.youWonTitle
                  : t.youLostTitle(getName(state.winner))
                : t.wins(getName(state.winner))}
            </h2>
            <MatchScoreButton label={t.matchScore} first={getName('W')} second={getName('B')} wins={wins} onClick={() => setWinsOpen(true)} />
            <div className="mt-3 grid grid-cols-3 gap-2 text-center sm:gap-4">
              <Stat label={t.score} value={state.scores[state.winner]} />
              <Stat label={t.moves} value={state.moveCount} />
              <Stat label={t.spheresLeft} value={state.reserves[state.winner]} />
            </div>
            {rank >= 0 && rank < 3 && (
              <div className="mt-2 text-center font-bold text-amber-300 animate-bounce">
                🏆 {t.topRank(rank + 1)}
              </div>
            )}

            <div className="mt-4 flex w-60 flex-col gap-2">
              {online.isOnline ? (
                iAmLoser ? (
                  /* Loser proposes the next game — immediate and primary. */
                  <>
                    <Btn onClick={online.askRematch} primary disabled={online.waitingRematch}>
                      <RotateCcw className={`h-4 w-4 ${online.waitingRematch ? 'animate-spin' : ''}`} />
                      <span>{online.waitingRematch ? t.waitingRematch : t.proposeRematch}</span>
                    </Btn>
                    <p className="px-1 text-center text-[11px] leading-snug text-amber-200/60">
                      {online.waitingRematch ? t.rematchNext : t.rematchLoserHint}
                    </p>
                    <Btn
                      onClick={() => {
                        online.leave();
                        setScreen('start');
                      }}
                    >
                      {t.leaveRoom}
                    </Btn>
                  </>
                ) : iAmWinner ? (
                  /* Winner can only accept or pass: the proposal is the loser's. */
                  online.rematchFrom ? (
                    <>
                      <Btn onClick={online.acceptRematch} primary>
                        <RotateCcw className="h-4 w-4" />
                        <span>{t.acceptRematch}</span>
                      </Btn>
                      <p className="px-1 text-center text-[11px] font-bold text-emerald-300">
                        {t.rematchWinnerPicked(online.rematchFrom)}
                      </p>
                      <Btn onClick={online.declineRematch}>{t.notNow}</Btn>
                    </>
                  ) : (
                    <>
                      <div className="flex items-center justify-center gap-2 rounded-xl bg-white/5 px-3 py-2.5 text-center text-[11px] font-semibold text-amber-200/70 ring-1 ring-white/10">
                        <Users className="h-4 w-4 shrink-0 text-amber-300/70" />
                        <span>{t.rematchWinnerHint(loser ? getName(loser) : '')}</span>
                      </div>
                      <Btn
                        onClick={() => {
                          online.leave();
                          setScreen('start');
                        }}
                      >
                        {t.leaveRoom}
                      </Btn>
                    </>
                  )
                ) : null
              ) : (
                <>
                  <Btn onClick={startLocalGame} primary>
                    {t.playAgain} <Kbd>R</Kbd>
                  </Btn>
                  <Btn onClick={() => setScreen('scores')}>{t.leaderboard}</Btn>
                  <Btn onClick={() => setScreen('start')}>{t.menu}</Btn>
                </>
              )}
            </div>
          </Overlay>
        )}

        {/* Start */}
        {screen === 'start' && (
          <Overlay solid>
            <div className="flex flex-col items-center">
              <Pyramid />
              <span className="mb-1.5 text-[10px] font-black uppercase tracking-[0.42em] text-emerald-300/80">La Última Piedra</span>
              <div className="flex items-end gap-3">
                <h1 className="font-display text-5xl uppercase leading-[0.82] tracking-[0.02em] text-amber-50 [text-shadow:0_4px_0_#8a5620,0_10px_26px_rgba(0,0,0,.6)] sm:text-7xl">
                  STONEND
                </h1>
                <span className="mb-2 hidden text-[10px] font-black uppercase tracking-[0.3em] text-emerald-300/80 sm:block">3D · Online</span>
              </div>
              <p className="-mt-1 text-center text-sm text-amber-200/70">{t.tagline}</p>
            </div>

            {/* Mode switch */}
            <div className="mt-4 flex w-full max-w-sm gap-1 rounded-2xl border border-white/10 bg-black/40 p-1">
              {(['local', 'online'] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => {
                    setPlayMode(mode);
                    if (mode === 'online' && !online.isOnline) online.setLobbyOpen(true);
                    sfx.ui();
                  }}
                  className={`flex flex-1 items-center justify-center gap-1.5 rounded-xl py-2.5 text-xs font-black transition ${
                    playMode === mode
                      ? mode === 'online'
                        ? 'bg-emerald-400 text-emerald-950 shadow-[0_8px_24px_rgba(52,211,153,.3)]'
                        : 'bg-amber-300 text-amber-950 shadow-[0_8px_24px_rgba(251,191,36,.25)]'
                      : 'text-amber-100/60 hover:bg-white/10'
                  }`}
                >
                  {mode === 'online' ? <Wifi className="h-3.5 w-3.5" /> : <Bot className="h-3.5 w-3.5" />}
                  {mode === 'online' ? t.modeOnline : t.modeLocal}
                </button>
              ))}
            </div>

            {playMode === 'local' ? (
              <>
                {/* Color selection before names */}
                <div className="mt-3 flex w-full max-w-sm flex-col gap-2 rounded-2xl border border-emerald-300/20 bg-black/30 p-3.5">
                  <h3 className="text-center text-[11px] font-black uppercase tracking-[0.2em] text-amber-300/90">{t.colorLabel}</h3>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setSelectedColor('W')}
                      aria-pressed={selectedColor === 'W'}
                      className={`group relative flex flex-col items-center gap-1.5 rounded-xl px-3 py-3 transition active:scale-95 ${
                        selectedColor === 'W'
                          ? 'bg-amber-300/15 ring-2 ring-amber-400 shadow-[0_0_24px_rgba(251,191,36,.35)]'
                          : 'bg-white/5 ring-1 ring-white/10 hover:bg-white/10'
                      }`}
                    >
                      {selectedColor === 'W' && (
                        <span className="absolute right-2 top-2 flex h-4 w-4 items-center justify-center rounded-full bg-amber-400 text-[10px] font-black text-amber-950">✓</span>
                      )}
                      <span className="h-7 w-7 rounded-full bg-gradient-to-br from-amber-100 via-amber-300 to-orange-500 shadow-[0_0_12px_rgba(251,191,36,.6)]" />
                      <span className={`text-sm font-black ${selectedColor === 'W' ? 'text-amber-200' : 'text-amber-100/60'}`}>{t.colorWhite}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedColor('B')}
                      aria-pressed={selectedColor === 'B'}
                      className={`group relative flex flex-col items-center gap-1.5 rounded-xl px-3 py-3 transition active:scale-95 ${
                        selectedColor === 'B'
                          ? 'bg-violet-400/15 ring-2 ring-violet-400 shadow-[0_0_24px_rgba(167,139,250,.4)]'
                          : 'bg-white/5 ring-1 ring-white/10 hover:bg-white/10'
                      }`}
                    >
                      {selectedColor === 'B' && (
                        <span className="absolute right-2 top-2 flex h-4 w-4 items-center justify-center rounded-full bg-violet-400 text-[10px] font-black text-violet-950">✓</span>
                      )}
                      <span className="h-7 w-7 rounded-full bg-gradient-to-br from-violet-300 via-purple-500 to-purple-800 shadow-[0_0_12px_rgba(167,139,250,.6)]" />
                      <span className={`text-sm font-black ${selectedColor === 'B' ? 'text-violet-200' : 'text-amber-100/60'}`}>{t.colorBlack}</span>
                    </button>
                  </div>
                </div>

                <div className="mt-3 flex w-full max-w-sm gap-3">
                  <NameInput color="W" value={names.W} placeholder={t.light} onChange={(v) => setNames({ ...names, W: v })} />
                  <NameInput color="B" value={names.B} placeholder={t.dark} onChange={(v) => setNames({ ...names, B: v })} />
                </div>
                <MatchScoreButton label={t.matchScore} first={getName('W')} second={getName('B')} wins={wins} onClick={() => setWinsOpen(true)} />
                <div className="mt-2 flex w-56 flex-col gap-2">
                  <Btn onClick={startLocalGame} primary big>
                    {t.play} <Kbd>⏎</Kbd>
                  </Btn>
                  <Btn onClick={() => setHelp(true)}>{t.howToPlay}</Btn>
                  <Btn onClick={() => setScreen('scores')}>{t.leaderboard}</Btn>
                </div>
              </>
            ) : (
              <div className="mt-3 w-full max-w-sm space-y-2 rounded-2xl border border-emerald-300/20 bg-black/30 p-3.5">
                {online.isOnline ? (
                  <div className="flex items-center gap-3">
                    <span className="relative flex h-9 w-9 items-center justify-center rounded-full bg-emerald-400/15 text-emerald-300">
                      <Radio className={`h-4 w-4 ${linkUp ? '' : 'animate-pulse'}`} />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-mono text-sm font-black tracking-[0.2em] text-emerald-200">{online.code}</p>
                      <p className="truncate text-[11px] text-amber-200/60">{linkUp ? t.connectedWith(online.peerName) : t.waitingForFriend}</p>
                    </div>
                    <Btn onClick={() => online.setLobbyOpen(true)} primary>
                      {linkUp ? t.statusConnected : t.connecting}
                    </Btn>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => online.setLobbyOpen(true)}
                      className="flex flex-col items-start gap-1 rounded-xl bg-gradient-to-b from-emerald-300 to-emerald-500 px-3 py-3 text-left text-emerald-950 shadow-lg shadow-emerald-500/25 transition hover:brightness-110 active:scale-95"
                    >
                      <Radio className="h-4 w-4" />
                      <span className="text-sm font-black leading-tight">{t.createRoom}</span>
                      <span className="text-[10px] font-bold opacity-70">{t.onlineSub}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => online.setLobbyOpen(true)}
                      className="flex flex-col items-start gap-1 rounded-xl border border-white/10 bg-white/5 px-3 py-3 text-left transition hover:bg-white/10 active:scale-95"
                    >
                      <Copy className="h-4 w-4 text-amber-300" />
                      <span className="text-sm font-black leading-tight">{t.joinRoom}</span>
                      <span className="text-[10px] font-bold text-amber-200/60">{t.enterCode}</span>
                    </button>
                  </div>
                )}
                <div className="flex gap-2">
                  <button type="button" onClick={() => setHelp(true)} className="flex-1 rounded-xl bg-white/10 py-2 text-xs font-bold transition hover:bg-white/20 active:scale-95">
                    {t.howToPlay}
                  </button>
                  <button type="button" onClick={() => setScreen('scores')} className="flex-1 rounded-xl bg-white/10 py-2 text-xs font-bold transition hover:bg-white/20 active:scale-95">
                    {t.leaderboard}
                  </button>
                </div>
              </div>
            )}

            <p className="mt-2 max-w-xs text-center text-[11px] text-amber-200/40">{t.startInstructions}</p>
          </Overlay>
        )}

        {/* Leaderboard */}
        {screen === 'scores' && (
          <Overlay solid>
            <h2 className="text-3xl font-black tracking-tight">{t.leaderboard}</h2>
            <div className="w-full max-w-md overflow-hidden rounded-2xl bg-black/30 ring-1 ring-amber-200/10">
              {scores.length === 0 && <div className="p-6 text-center text-sm text-amber-200/50">{t.noScores}</div>}
              {scores.map((s, i) => (
                <div key={i} className={`flex items-center gap-3 px-4 py-2 text-sm ${i === rank ? 'bg-amber-400/20' : i % 2 ? 'bg-white/[0.02]' : ''}`}>
                  <span className="w-6 font-black text-amber-300/80">{i + 1}</span>
                  <span className="flex-1 truncate font-semibold">{s.name}</span>
                  <span className="hidden text-xs text-amber-200/50 sm:inline">{t.scoreDetails(s.moves, s.margin)}</span>
                  <span className="font-black tabular-nums text-amber-200">{s.score}</span>
                </div>
              ))}
            </div>
            <div className="mt-2 flex gap-2">
              <Btn onClick={() => setScreen(state.winner ? 'over' : 'start')}>{t.back}</Btn>
              {!online.isOnline && (
                <Btn onClick={startLocalGame} primary>
                  {t.play} <Kbd>R</Kbd>
                </Btn>
              )}
              {scores.length > 0 && <Btn onClick={clear}>{t.clear}</Btn>}
            </div>
          </Overlay>
        )}

        {(screen === 'start' || screen === 'scores') && (
          <div className="absolute right-3 top-3 z-[15] sm:right-6 sm:top-6">
            <LanguageSwitch language={language} onChange={changeLanguage} label={t.language} />
          </div>
        )}

        {help && <HelpModal language={language} onClose={() => setHelp(false)} />}
      </main>

      {/* Status bar */}
      {screen === 'play' && (
        <footer className="relative z-10 flex min-h-[56px] items-center justify-center gap-3 px-3 pb-3 sm:px-6">
          <div
            className={`flex max-w-full flex-wrap items-center justify-center gap-2 rounded-2xl px-4 py-2 text-center text-sm font-medium ring-1 transition-all duration-200 sm:text-sm ${
              online.isOnline
                ? isMyTurn && linkUp
                  ? 'bg-emerald-500/25 text-emerald-100 ring-emerald-400/40 shadow-[0_0_20px_rgba(52,211,153,.2)]'
                  : linkUp
                    ? 'bg-black/35 text-amber-200/70 ring-white/10 shadow-[0_0_10px_rgba(0,0,0,.3)]'
                    : 'bg-rose-500/15 text-rose-100 ring-rose-400/40 shadow-[0_0_10px_rgba(251,115,133,.2)]'
                : 'bg-gray-900/80 text-amber-100/80 ring-white/10'
            }`}
            style={{
              backdropFilter: 'blur(10px)',
            }}
          >
            {online.isOnline ? (
              linkUp ? (
                <Activity className={`h-3.5 w-3.5 ${isMyTurn ? 'animate-pulse text-emerald-300' : 'text-amber-200/50'}`} />
              ) : (
                <WifiOff className="h-3.5 w-3.5 animate-pulse text-rose-300" />
              )
            ) : (
              <span className={`h-3 w-3 rounded-full shadow-lg ${state.turn === 'W' ? 'bg-amber-100' : 'bg-violet-500'}`} />
            )}
            <span key={status} className="animate-[fadein_.3s_ease]">
              {status}
            </span>
            {online.isOnline && linkUp && (
              <span className="rounded-full bg-white/15 px-2 py-0.5 font-mono text-[9px] text-amber-100/70 transition-opacity">Lat: {online.latency || 0}ms</span>
            )}
            {state.selected && !online.isOnline && (
              <button
                type="button"
                onClick={() => {
                  const s = { ...state, selected: null };
                  stateRef.current = s;
                  setState(s);
                }}
                className="rounded-full bg-white/15 px-3 py-1 text-xs font-bold transition hover:bg-white/20 active:scale-90"
              >
                {t.cancel}
              </button>
            )}
            {online.isOnline && !linkUp && (
              <button type="button" onClick={() => online.setLobbyOpen(true)} className="rounded-full bg-emerald-400 px-3 py-1 text-[9px] font-black text-emerald-950 transition hover:bg-emerald-350 active:scale-95">
                {t.reconnecting}
              </button>
            )}
          </div>
        </footer>
      )}

      {/* Modals */}
      {winsOpen && (
        <WinsModal
          language={language}
          first={getName('W')}
          second={getName('B')}
          wins={wins}
          onClose={() => setWinsOpen(false)}
          onAdjust={(color, delta) => {
            adjustWin(names, color, delta);
            sfx.ui();
          }}
          onReset={() => {
            if (window.confirm(t.confirmResetMatch(getName('W'), getName('B')))) {
              resetPair(names);
              sfx.ui();
            }
          }}
        />
      )}

      {online.lobbyOpen && (
        <OnlineModal
          language={language}
          role={online.role}
          code={online.code}
          status={online.status}
          relays={online.relays}
          latency={online.latency}
          peerName={online.peerName}
          shareUrl={online.shareUrl}
          defaultName={names.W || names.B || (language === 'es' ? 'Jugador' : 'Player')}
          onRename={online.rename}
          onCreate={(name) => {
            online.openHost(name);
            setPlayMode('online');
          }}
          onJoin={(roomCode, name) => {
            online.openGuest(roomCode, name);
            setPlayMode('online');
          }}
          onCopy={online.copy}
          onShare={online.share}
          onLeave={() => {
            online.leave();
            setPlayMode('local');
          }}
          onClose={() => online.setLobbyOpen(false)}
        />
      )}
    </div>
  );
}

/* ---------- UI bits ---------- */

function LanguageSwitch({ language, onChange, label }: { language: Language; onChange: (next: Language) => void; label: string }) {
  return (
    <div role="group" aria-label={label} className="flex rounded-lg bg-black/40 p-0.5 ring-1 ring-white/15">
      {(['en', 'es'] as const).map((option) => (
        <button
          key={option}
          type="button"
          lang={option}
          title={option === 'en' ? 'English' : 'Español'}
          aria-label={option === 'en' ? 'English' : 'Español'}
          aria-pressed={language === option}
          onClick={(e) => {
            onChange(option);
            e.currentTarget.blur();
          }}
          className={`min-w-9 rounded-md px-1.5 py-1 text-[10px] font-black tracking-wide transition-colors active:scale-95 ${
            language === option ? 'bg-amber-300 text-amber-950' : 'text-amber-100/70 hover:bg-white/15 hover:text-white'
          }`}
        >
          {option.toUpperCase()}
        </button>
      ))}
    </div>
  );
}

function MatchScoreButton({
  label,
  first,
  second,
  wins,
  onClick,
}: {
  label: string;
  first: string;
  second: string;
  wins: Record<Color, number>;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={`${label}: ${first} ${wins.W}, ${second} ${wins.B}`}
      className="group flex w-full max-w-sm items-center gap-3 rounded-xl border border-amber-200/20 bg-amber-200/[0.06] px-3 py-2.5 text-left transition-colors hover:border-amber-200/50 hover:bg-amber-200/10 active:scale-[0.98]"
    >
      <span className="min-w-0 flex-1">
        <span className="block text-[10px] font-bold uppercase tracking-[0.18em] text-amber-200/60">{label}</span>
        <span className="mt-0.5 flex items-center gap-1.5 text-sm font-semibold">
          <span className="min-w-0 truncate" title={first}>
            {first}
          </span>
          <strong className="shrink-0 font-black tabular-nums text-amber-300">{wins.W}</strong>
          <span className="shrink-0 text-amber-200/40">:</span>
          <strong className="shrink-0 font-black tabular-nums text-amber-300">{wins.B}</strong>
          <span className="min-w-0 truncate" title={second}>
            {second}
          </span>
        </span>
      </span>
      <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-4 w-4 shrink-0 text-amber-200/50 transition-transform group-hover:translate-x-1">
        <path d="m9 5 7 7-7 7" />
      </svg>
    </button>
  );
}

function WinsModal({
  language,
  first,
  second,
  wins,
  onClose,
  onAdjust,
  onReset,
}: {
  language: Language;
  first: string;
  second: string;
  wins: Record<Color, number>;
  onClose: () => void;
  onAdjust: (color: Color, delta: 1 | -1) => void;
  onReset: () => void;
}) {
  const t = copy[language];
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const previousFocus = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    return () => previousFocus?.focus();
  }, []);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm animate-[fadein_.2s_ease]" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <section role="dialog" aria-modal="true" aria-labelledby="wins-title" className="max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-2xl bg-[#281b2b] p-5 shadow-2xl ring-1 ring-amber-200/25 sm:p-6">
        <div className="flex items-center justify-between gap-3">
          <h2 id="wins-title" className="text-2xl font-black tracking-tight">
            {t.matchScore}
          </h2>
          <button ref={closeRef} type="button" onClick={onClose} aria-label={t.close} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-xl text-amber-200/65 transition hover:bg-white/10 hover:text-white active:scale-90">
            ×
          </button>
        </div>
        <p className="mt-2 text-sm leading-relaxed text-amber-100/70">{t.matchHelp}</p>
        <div className="mt-5 divide-y divide-white/10 border-y border-white/10">
          {(['W', 'B'] as const).map((color) => {
            const player = color === 'W' ? first : second;
            return (
              <div key={color} className="flex items-center gap-2 py-3 sm:gap-3">
                <span aria-hidden="true" className={`h-5 w-5 shrink-0 rounded-full shadow-inner ${color === 'W' ? 'bg-gradient-to-br from-white to-amber-300' : 'bg-gradient-to-br from-violet-400 to-[#150b1f]'}`} />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-bold" title={player}>
                    {player}
                  </div>
                  <div className="text-[11px] text-amber-200/50">{t.matchWins(wins[color])}</div>
                </div>
                <strong key={wins[color]} aria-live="polite" className="min-w-7 text-center text-3xl font-black tabular-nums text-amber-200 animate-[fadein_.25s_ease]">
                  {wins[color]}
                </strong>
                <div className="ml-1 flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => onAdjust(color, -1)}
                    disabled={wins[color] === 0}
                    aria-label={t.removeMatchWin(player)}
                    title={t.removeMatchWin(player)}
                    className="h-9 w-9 rounded-lg border border-white/15 bg-white/5 text-xl font-semibold transition hover:bg-white/15 active:scale-90 disabled:cursor-not-allowed disabled:opacity-30"
                  >
                    −
                  </button>
                  <button
                    type="button"
                    onClick={() => onAdjust(color, 1)}
                    aria-label={t.addMatchWin(player)}
                    title={t.addMatchWin(player)}
                    className="h-9 w-9 rounded-lg bg-amber-400 text-xl font-bold text-amber-950 transition hover:bg-amber-300 active:scale-90"
                  >
                    +
                  </button>
                </div>
              </div>
            );
          })}
        </div>
        <p className="mt-4 text-xs leading-relaxed text-amber-200/50">{t.matchStorage}</p>
        <div className="mt-5 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={onReset}
            disabled={wins.W + wins.B === 0}
            className="text-left text-xs font-semibold text-amber-200/55 underline underline-offset-4 transition hover:text-amber-200 disabled:cursor-not-allowed disabled:opacity-30"
          >
            {t.resetMatch}
          </button>
          <button type="button" onClick={onClose} className="rounded-lg bg-white/10 px-4 py-2 text-sm font-bold transition hover:bg-white/20 active:scale-95">
            {t.close}
          </button>
        </div>
      </section>
    </div>
  );
}

function PlayerCard({
  color,
  label,
  reserve,
  score,
  wins,
  winsLabel,
  active,
  turnLabel,
  pointsLabel,
  badge,
  right,
}: {
  color: Color;
  label: string;
  reserve: number;
  score: number;
  wins: number;
  winsLabel: string;
  active: boolean;
  turnLabel: string;
  pointsLabel: string;
  badge?: string;
  right?: boolean;
}) {
  const light = color === 'W';

  return (
    <div
      className={`flex-1 max-w-[220px] rounded-2xl px-3 py-2 ring-1 transition-all duration-200 hover:scale-[1.03] hover:shadow-xl ${
        active ? 'ring-amber-400/50 scale-[1.02] bg-amber-300/15 shadow-[0_0_40px_rgba(255,190,80,.3)]' : 'ring-white/10 bg-black/20 opacity-70'}
      ${right ? 'text-right' : ''}`}
    >
      <div className={`flex items-center gap-2 ${right ? 'flex-row-reverse' : ''}`}>
        <span className={`h-5 w-5 shrink-0 rounded-full shadow-inner ${light ? 'from-white via-amber-100 to-amber-300' : 'from-violet-300 via-purple-300 to-purple-600'}`} />
        <div className={`flex min-w-0 flex-1 items-center gap-1.5 ${right ? 'justify-end' : ''}`}>
          <span className="truncate text-sm font-bold sm:text-base capitalize">{label}</span>
          {badge && (
            <span className={`shrink-0 rounded-md px-1.5 py-[1px] text-[8px] font-black uppercase tracking-wider ${badge === 'Tú' || badge === 'You' ? 'bg-emerald-400 text-emerald-950' : 'bg-white/15 text-amber-100/70'}`}>
              {badge}
            </span>
          )}
        </div>
        {active && <span className="inline-block text-[9px] uppercase tracking-widest text-amber-300 animate-pulse sm:inline">{turnLabel}</span>}
      </div>
      <div className={`mt-2 flex items-end gap-3 ${right ? 'flex-row-reverse' : ''}`}>
        <div className="text-xl font-black leading-none tabular-nums">
          {score}
          <span className="ml-1 text-[9px] font-semibold text-amber-200/50 opacity-80">{pointsLabel}</span>
        </div>
        <div className={`flex max-w-[100px] flex-wrap gap-1.5 ${right ? 'justify-end' : ''}`}>
          {Array.from({ length: 15 }).map((_, i) => (
            <span key={i} className={`h-1.5 w-1.5 rounded-full transition-all duration-150 ${
              i < reserve 
                ? (light ? 'bg-amber-100 hover:bg-amber-200' : 'bg-violet-400 hover:bg-violet-300')
                : 'bg-white/10 hover:bg-white/15'
            }`} />
          ))}
        </div>
      </div>
      <div className="mt-1.5 text-[9px] font-semibold text-amber-200/70">
        <span className="font-black tabular-nums text-amber-300">{wins}</span> {winsLabel}
      </div>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-xl bg-black/30 px-3 py-2 ring-1 ring-white/10">
      <div className="text-[10px] uppercase tracking-widest text-amber-200/50">{label}</div>
      <div className="text-2xl font-black tabular-nums">{value}</div>
    </div>
  );
}

function Overlay({ children, solid }: { children: React.ReactNode; solid?: boolean }) {
  return (
    <div className={`absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 overflow-y-auto p-4 animate-[fadein_.25s_ease] ${solid ? '' : 'bg-black/60 backdrop-blur-sm'}`}>
      {children}
    </div>
  );
}

function Btn({ children, onClick, primary, big, disabled }: { children: React.ReactNode; onClick: () => void; primary?: boolean; big?: boolean; disabled?: boolean }) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={`flex items-center justify-center gap-2 rounded-xl font-bold transition active:scale-95 disabled:cursor-not-allowed disabled:opacity-50 ${big ? 'py-3 text-lg' : 'py-2 text-sm'} ${
        primary ? 'bg-gradient-to-b from-amber-300 to-amber-500 text-amber-950 shadow-lg shadow-amber-500/30 hover:brightness-110' : 'bg-white/10 ring-1 ring-white/10 hover:bg-white/20'
      }`}
    >
      {children}
    </button>
  );
}

function IconBtn({ children, onClick, title, active }: { children: React.ReactNode; onClick: () => void; title: string; active?: boolean }) {
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      onClick={onClick}
      className={`flex h-8 w-8 items-center justify-center rounded-lg transition active:scale-90 ${active ? 'bg-emerald-400 text-emerald-950' : 'bg-white/10 text-amber-100/85 hover:bg-white/20'}`}
    >
      {children}
    </button>
  );
}

function Kbd({ children }: { children: React.ReactNode }) {
  return <span className="rounded border border-current/30 px-1.5 font-mono text-[10px] opacity-60">{children}</span>;
}

function NameInput({ color, value, placeholder, onChange }: { color: Color; value: string; placeholder: string; onChange: (v: string) => void }) {
  const light = color === 'W';
  return (
    <label className="flex flex-1 items-center gap-2 rounded-xl bg-black/30 px-3 py-2 ring-1 ring-white/10 focus-within:ring-amber-300/60">
      <span className={`h-4 w-4 shrink-0 rounded-full ${light ? 'bg-gradient-to-br from-white to-amber-300' : 'bg-gradient-to-br from-violet-400 to-[#150b1f]'}`} />
      <input
        value={value}
        maxLength={12}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={placeholder}
        className="w-full bg-transparent text-sm font-semibold outline-none placeholder:text-amber-200/30"
      />
    </label>
  );
}

function Pyramid() {
  return (
    <div className="mb-2 flex flex-col items-center gap-[2px] animate-[float_3s_ease-in-out_infinite]">
      {[1, 2, 3, 4].map((n) => (
        <div key={n} className="flex gap-[2px]">
          {Array.from({ length: n }).map((_, i) => (
            <span key={i} className={`h-3.5 w-3.5 rounded-full shadow-lg sm:h-4 sm:w-4 ${
              n === 4 
                ? 'bg-gradient-to-br from-emerald-400 to-emerald-600 shadow-[0_0_20px_rgba(52,211,153,.5)]'
                : (i + n) % 2 
                  ? 'bg-gradient-to-br from-white to-amber-300 shadow-[0_0_10px_rgba(255,197,102,.4)]'
                  : 'bg-gradient-to-br from-violet-300 to-purple-500 shadow-[0_0_10px_rgba(168,85,247,.4)]'
            }`} />
          ))}
        </div>
      ))}
    </div>
  );
}

function HelpModal({ language, onClose }: { language: Language; onClose: () => void }) {
  const t = copy[language];
  return (
    <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm animate-[fadein_.2s_ease]" onClick={onClose}>
      <div className="max-h-full w-full max-w-md space-y-3 overflow-y-auto rounded-2xl bg-[#241628] p-5 text-sm ring-1 ring-amber-200/20" onClick={(e) => e.stopPropagation()}>
        <h3 className="text-2xl font-black">{t.howToPlay}</h3>
        <ul className="list-disc space-y-2 pl-5 text-amber-100/85">
          <li>
            <b>{t.help.goalLabel}:</b> {t.help.goal}
          </li>
          <li>
            <b>{t.help.placeLabel}:</b> {t.help.place}
          </li>
          <li>
            <b>{t.help.climbLabel}:</b> {t.help.climb}
          </li>
          <li>
            <b>{t.help.squareLabel}:</b> {t.help.square}
          </li>
          <li>
            <b>{t.help.scoringLabel}:</b> {t.help.scoring}
          </li>
          <li>
            <b>{t.help.cameraLabel}:</b> {t.help.camera}
          </li>
          <li>
            <b>{t.onlineTitle}:</b> {t.onlineSub}
          </li>
        </ul>
        <div className="space-y-1 rounded-xl bg-black/30 p-3 text-xs text-amber-200/70">
          <div>
            <b>{t.help.keyboardLabel}:</b> {t.help.keyboard}
          </div>
          <div>
            <b>{t.help.touchLabel}:</b> {t.help.touch}
          </div>
        </div>
        <Btn onClick={onClose} primary>
          {t.help.gotIt}
        </Btn>
      </div>
    </div>
  );
}
