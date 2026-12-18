import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  Check,
  Copy,
  Loader2,
  Radio,
  Share2,
  Users,
  Wifi,
  X,
} from 'lucide-react';
import { copy, type Language } from '../game/i18n';
import type { ConnectionStatus } from '../game/online';
import RoomQr from './RoomQr';

interface Props {
  language: Language;
  role: 'offline' | 'host' | 'guest';
  code: string;
  status: ConnectionStatus;
  relays: number;
  latency: number;
  peerName: string;
  shareUrl: string;
  defaultName: string;
  initialCode?: string;
  onClose: () => void;
  onCreate: (name: string) => void;
  onJoin: (code: string, name: string) => void;
  onCopy: (text: string, label: string) => void;
  onShare: () => void;
  onLeave: () => void;
  onRename: (name: string) => void;
}

const RELAY_TOTAL = 3;

export default function OnlineModal({
  language,
  role,
  code,
  status,
  relays,
  latency,
  peerName,
  shareUrl,
  defaultName,
  initialCode = '',
  onClose,
  onCreate,
  onJoin,
  onCopy,
  onShare,
  onLeave,
  onRename,
}: Props) {
  const t = copy[language];
  const [tab, setTab] = useState<'create' | 'join'>(initialCode ? 'join' : 'create');
  const [name, setName] = useState(defaultName);
  const [joinCode, setJoinCode] = useState(initialCode);
  const [copied, setCopied] = useState(false);
  const codeRef = useRef<HTMLButtonElement>(null);

  const inRoom = role !== 'offline';
  const waiting = status === 'connecting' || status === 'waiting' || status === 'reconnecting';
  // The nickname is still yours to change until the two phones are linked.
  const canRename = !inRoom || status !== 'connected';

  useEffect(() => {
    if (!inRoom) return;
    // Nudge the player toward the share sheet as soon as a room exists.
    const id = window.setTimeout(() => codeRef.current?.focus(), 250);
    return () => clearTimeout(id);
  }, [inRoom, code]);

  const statusLine = () => {
    if (status === 'connected') return { icon: <Users className="h-3.5 w-3.5" />, text: t.statusConnected, tone: 'text-emerald-300' };
    if (relays === 0) return { icon: <Wifi className="h-3.5 w-3.5" />, text: t.noRelays, tone: 'text-rose-300' };
    if (status === 'reconnecting') return { icon: <Loader2 className="h-3.5 w-3.5 animate-spin" />, text: t.statusReconnecting, tone: 'text-amber-300' };
    if (status === 'waiting') return { icon: <Radio className="h-3.5 w-3.5 animate-pulse" />, text: t.statusWaiting, tone: 'text-amber-200/80' };
    return { icon: <Loader2 className="h-3.5 w-3.5 animate-spin" />, text: t.statusConnecting, tone: 'text-amber-200/80' };
  };

  const s = statusLine();

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/80 p-0 backdrop-blur-[3px] animate-[fadein_.2s_ease] sm:items-center sm:p-4" onClick={(e) => { if (e.target === e.currentTarget && !inRoom) onClose(); }}>
      <section
        role="dialog"
        aria-modal="true"
        aria-label={t.onlineTitle}
        className="max-h-[94dvh] w-full max-w-[26rem] overflow-y-auto rounded-t-3xl border-t border-amber-200/20 bg-[#1e1422] shadow-[0_-20px_60px_rgba(0,0,0,.6)] animate-[slideup_.28s_cubic-bezier(.2,.9,.3,1.2)] sm:rounded-3xl sm:border"
      >
        {/* Header */}
        <header className="relative overflow-hidden border-b border-white/10 px-5 pb-5 pt-5">
          <div className="pointer-events-none absolute -right-10 -top-16 h-40 w-40 rounded-full bg-emerald-400/20 blur-3xl" />
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-[10px] font-black uppercase tracking-[0.34em] text-emerald-300/80">STONEND · {t.onlineBadge}</p>
              <h2 className="mt-1 text-3xl font-black leading-none tracking-tight">{t.onlineTitle}</h2>
              <p className="mt-2 max-w-[19rem] text-xs leading-relaxed text-amber-100/60">{t.onlineSub}</p>
            </div>
            <button
              type="button"
              onClick={() => (inRoom ? onLeave() : onClose())}
              aria-label={t.close}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/5 text-amber-100/70 transition hover:bg-white/15 hover:text-white active:scale-90"
            >
              <X className="h-4.5 w-4.5" strokeWidth={2.4} />
            </button>
          </div>
        </header>

        <div className="space-y-4 p-5">
          {/* Name — still editable until the pair is linked */}
          <label className="block">
            <span className="mb-1 block text-[10px] font-black uppercase tracking-[0.2em] text-amber-200/55">{t.yourName}</span>
            <input
              value={name}
              maxLength={14}
              disabled={!canRename}
              onChange={(e) => {
                setName(e.target.value);
                if (inRoom) onRename(e.target.value);
              }}
              placeholder={language === 'es' ? 'Tu apodo' : 'Your nickname'}
              className="w-full rounded-xl border border-white/10 bg-black/40 px-3.5 py-2.5 text-sm font-bold text-amber-50 outline-none transition placeholder:text-amber-200/25 focus:border-emerald-300/60 focus:ring-2 focus:ring-emerald-400/25 disabled:opacity-55"
            />
          </label>

          {inRoom ? (
            <>
              {/* Live room card */}
              <div className="relative overflow-hidden rounded-2xl border border-emerald-300/25 bg-gradient-to-b from-emerald-400/10 to-black/30 p-4">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-black uppercase tracking-[0.24em] text-emerald-200/70">{t.yourCode}</span>
                  <span className={`flex items-center gap-1.5 text-[11px] font-bold ${s.tone}`}>{s.icon}{s.text}</span>
                </div>

                <button
                  ref={codeRef}
                  type="button"
                  onClick={() => { onCopy(code, t.copyCode); setCopied(true); window.setTimeout(() => setCopied(false), 1600); }}
                  className="group mt-2 flex w-full items-center justify-center gap-3 rounded-xl border border-emerald-300/30 bg-black/45 px-3 py-3 transition hover:border-emerald-300/70 hover:bg-black/60 active:scale-[0.99]"
                  aria-label={`${t.copyCode}: ${code}`}
                >
                  <span className="font-display text-4xl tracking-[0.18em] text-emerald-200 group-hover:text-emerald-100">{code}</span>
                  {copied ? <Check className="h-5 w-5 text-emerald-300" /> : <Copy className="h-5 w-5 text-emerald-300/50" />}
                </button>

                <div className="mt-3">
                  <RoomQr language={language} shareUrl={shareUrl} code={code} onCopy={onCopy} />
                </div>

                {/* Readable fallback so a blocked clipboard never blocks the invite */}
                <input
                  readOnly
                  value={shareUrl || code}
                  onFocus={(e) => e.currentTarget.select()}
                  onClick={(e) => (e.target as HTMLInputElement).select()}
                  aria-label={t.shareLink}
                  className="mt-2 w-full cursor-text truncate rounded-lg border border-white/10 bg-black/30 px-2.5 py-1.5 font-mono text-[10px] text-amber-100/70 outline-none focus:border-emerald-300/50"
                />
                <p className="mt-1.5 text-[10px] leading-snug text-amber-200/40">{t.copyManual}</p>

                <div className="mt-3 grid grid-cols-2 gap-2">
                  <button type="button" onClick={() => onCopy(shareUrl || code, t.copyLink)} className="flex items-center justify-center gap-1.5 rounded-xl bg-white/10 py-2.5 text-xs font-black transition hover:bg-white/20 active:scale-95">
                    <Copy className="h-3.5 w-3.5" />{t.copyLink}
                  </button>
                  <button type="button" onClick={onShare} className="flex items-center justify-center gap-1.5 rounded-xl bg-gradient-to-b from-emerald-300 to-emerald-500 py-2.5 text-xs font-black text-emerald-950 shadow-lg shadow-emerald-500/25 transition hover:brightness-110 active:scale-95">
                    <Share2 className="h-3.5 w-3.5" />{t.shareLink}
                  </button>
                </div>
              </div>

              {/* Radar */}
              <div className="flex items-center gap-3 rounded-2xl border border-white/10 bg-black/25 px-4 py-3">
                <span className="relative flex h-9 w-9 shrink-0 items-center justify-center">
                  {waiting && (
                    <>
                      <span className="absolute h-full w-full animate-ping rounded-full bg-emerald-400/30" />
                      <span className="absolute h-2/3 w-2/3 animate-ping rounded-full bg-amber-300/20 [animation-delay:.4s]" />
                    </>
                  )}
                  <span className={`relative flex h-7 w-7 items-center justify-center rounded-full ${status === 'connected' ? 'bg-emerald-400 text-emerald-950' : 'bg-white/10 text-emerald-200'}`}>
                    <Users className="h-3.5 w-3.5" />
                  </span>
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-bold">
                    {status === 'connected' ? t.connectedWith(peerName || 'Rival') : t.waitingForFriend}
                  </p>
                  <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] text-amber-200/50">
                    <span>{t.relays(relays, RELAY_TOTAL)}</span>
                    {latency > 0 && status === 'connected' && <span className="font-mono text-emerald-300/80">{latency} ms</span>}
                    <span className="opacity-70">{t.inviteInstructions}</span>
                  </p>
                </div>
              </div>

              <button type="button" onClick={onLeave} className="flex w-full items-center justify-center gap-2 rounded-xl py-2 text-xs font-bold text-rose-300/80 underline-offset-4 transition hover:text-rose-200 active:scale-95">
                <X className="h-3.5 w-3.5" />{t.leaveRoom}
              </button>
            </>
          ) : (
            <>
              {/* Segmented switch */}
              <div className="grid grid-cols-2 gap-1 rounded-2xl border border-white/10 bg-black/40 p-1">
                {(['create', 'join'] as const).map((key) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setTab(key)}
                    className={`flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-black tracking-wide transition ${
                      tab === key ? 'bg-emerald-400 text-emerald-950 shadow-[0_6px_20px_rgba(52,211,153,.28)]' : 'text-amber-100/60 hover:bg-white/10'
                    }`}
                  >
                    {key === 'create' ? <Radio className="h-3.5 w-3.5" /> : <ArrowLeftRight className="h-3.5 w-3.5" />}
                    {key === 'create' ? t.createRoom : t.joinRoom}
                  </button>
                ))}
              </div>

              {tab === 'create' ? (
                <div className="space-y-3">
                  <ol className="space-y-1.5 rounded-2xl border border-white/10 bg-black/25 p-3.5 text-[11px] leading-relaxed text-amber-100/75">
                    <li className="flex gap-2"><span className="font-black text-emerald-300">1</span><span>{language === 'es' ? 'Se genera un código de 5 letras.' : 'A 5-letter room code is generated.'}</span></li>
                    <li className="flex gap-2"><span className="font-black text-emerald-300">2</span><span>{language === 'es' ? 'Comparte el enlace o dictá el código.' : 'Send the link or read out the code.'}</span></li>
                    <li className="flex gap-2"><span className="font-black text-emerald-300">3</span><span>{language === 'es' ? 'Cuando entre, la partida arranca sola.' : 'The match starts as soon as they arrive.'}</span></li>
                  </ol>
                  <button type="button" onClick={() => onCreate(name.trim() || 'Player')} className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-b from-emerald-300 to-emerald-500 py-3 text-sm font-black text-emerald-950 shadow-lg shadow-emerald-500/25 transition hover:brightness-110 active:scale-95">
                    <Radio className="h-4 w-4" />{t.createRoom}
                  </button>
                </div>
              ) : (
                <div className="space-y-3">
                  <label className="block">
                    <span className="mb-1 block text-[10px] font-black uppercase tracking-[0.2em] text-amber-200/55">{t.enterCode}</span>
                    <input
                      value={joinCode}
                      maxLength={8}
                      autoFocus
                      onChange={(e) => setJoinCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
                      onKeyDown={(e) => { if (e.key === 'Enter' && joinCode.length >= 3) onJoin(joinCode, name.trim() || 'Player'); }}
                      placeholder={t.enterCodePlaceholder}
                      className="w-full rounded-xl border border-white/10 bg-black/40 px-3.5 py-3 text-center font-mono text-2xl font-black uppercase tracking-[0.3em] text-emerald-200 outline-none transition placeholder:text-[10px] placeholder:font-bold placeholder:tracking-normal placeholder:text-amber-200/25 focus:border-emerald-300/60 focus:ring-2 focus:ring-emerald-400/25"
                    />
                  </label>
                  <button
                    type="button"
                    disabled={joinCode.length < 3}
                    onClick={() => onJoin(joinCode, name.trim() || 'Player')}
                    className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-b from-emerald-300 to-emerald-500 py-3 text-sm font-black text-emerald-950 shadow-lg shadow-emerald-500/25 transition hover:brightness-110 active:scale-95 disabled:cursor-not-allowed disabled:from-white/10 disabled:to-white/10 disabled:text-amber-100/40 disabled:shadow-none"
                  >
                    <ArrowLeftRight className="h-4 w-4" />{t.connectButton}
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </section>
    </div>
  );
}
