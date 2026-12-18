import { useRef, useState } from 'react';
import { QRCodeCanvas, QRCodeSVG } from 'qrcode.react';
import { Check, Download, Expand, Hash, Link2, QrCode, X } from 'lucide-react';
import { copy, type Language } from '../game/i18n';

interface Props {
  language: Language;
  shareUrl: string;
  code: string;
  onCopy: (text: string, label: string) => void;
}

type TileProps = {
  payload: string | string[];
  size: number;
  label: string;
  withRef?: boolean;
  canvasRef?: React.RefObject<HTMLCanvasElement | null>;
};

/**
 * Canvas for the compact tile (so it can be exported as PNG) and SVG for the
 * full-screen one, where vectors stay razor sharp on any display density.
 */
function QrTile({ payload, size, label, withRef = false, canvasRef }: TileProps) {
  const props = {
    value: payload,
    size,
    level: 'M' as const,
    marginSize: 2,
    title: label,
    bgColor: '#f7e9cf',
    fgColor: '#1b1020',
    style: { display: 'block', width: '100%', height: 'auto' as const },
  };
  return (
    <div className="relative rounded-lg bg-[#f7e9cf] p-2.5 shadow-[0_10px_30px_rgba(0,0,0,.45)]">
      {withRef ? <QRCodeCanvas ref={canvasRef} {...props} /> : <QRCodeSVG {...props} />}
      <span className="pointer-events-none absolute inset-x-2.5 top-[6px] h-[2px] rounded bg-emerald-400/70 shadow-[0_0_12px_#34d399] animate-[scan_2.9s_ease-in-out_infinite]" />
    </div>
  );
}

/**
 * Invite QR: any phone camera reads it and lands straight in the room, which
 * beats dictating five letters across a table. Code-only mode keeps the modules
 * fat for a screen that is far away or a rival who already has StonEnd open.
 */
export default function RoomQr({ language, shareUrl, code, onCopy }: Props) {
  const t = copy[language];
  const [mode, setMode] = useState<'link' | 'code'>('link');
  const [expanded, setExpanded] = useState(false);
  const [saved, setSaved] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const payload: string | string[] = mode === 'link' ? shareUrl || code : ['STONEND', t.roomCodeLabel, code];
  const plain = Array.isArray(payload) ? payload.join(' ') : payload;

  const save = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const link = document.createElement('a');
    link.href = canvas.toDataURL('image/png');
    link.download = `stonend-${code}.png`;
    link.click();
    setSaved(true);
    window.setTimeout(() => setSaved(false), 1800);
  };

  return (
    <>
      <div className="relative overflow-hidden rounded-2xl border border-emerald-300/20 bg-black/35 p-3">
        {/* scanner brackets, so the tile reads as a target to aim at */}
        {(['left-1 top-1 border-l-2 border-t-2', 'right-1 top-1 border-r-2 border-t-2', 'left-1 bottom-1 border-l-2 border-b-2', 'right-1 bottom-1 border-r-2 border-b-2'] as const).map((pos) => (
          <span key={pos} aria-hidden="true" className={`pointer-events-none absolute h-3.5 w-3.5 rounded-[2px] border-emerald-300/70 ${pos}`} />
        ))}

        <div className="mb-2.5 flex items-center justify-between gap-2">
          <span className="flex items-center gap-1.5 text-[10px] font-black uppercase tracking-[0.18em] text-emerald-200/80">
            <QrCode className="h-3.5 w-3.5" />
            {t.qrTitle}
          </span>
          <div className="flex rounded-lg bg-black/45 p-0.5 ring-1 ring-white/10">
            {(['link', 'code'] as const).map((key) => (
              <button
                key={key}
                type="button"
                onClick={() => setMode(key)}
                aria-pressed={mode === key}
                className={`flex items-center gap-1 rounded-md px-2 py-1 text-[9px] font-black uppercase tracking-wider transition active:scale-95 ${
                  mode === key ? 'bg-emerald-400 text-emerald-950' : 'text-amber-100/60 hover:text-white'
                }`}
              >
                {key === 'link' ? <Link2 className="h-3 w-3" /> : <Hash className="h-3 w-3" />}
                {key === 'link' ? t.qrModeLink : t.qrModeCode}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setExpanded(true)}
            className="group relative shrink-0 transition active:scale-95"
            aria-label={t.qrExpand}
            title={t.qrExpand}
          >
            <QrTile payload={payload} size={104} label={t.qrTitle} withRef canvasRef={canvasRef} />
            <span className="absolute inset-0 flex items-center justify-center rounded-lg bg-black/0 opacity-0 transition group-hover:bg-black/40 group-hover:opacity-100">
              <Expand className="h-4 w-4 text-white" />
            </span>
          </button>

          <div className="min-w-0 flex-1 space-y-2">
            <p className="text-[11px] leading-snug text-amber-100/70">{mode === 'link' ? t.qrHint : t.qrCodeHint}</p>
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => onCopy(plain, mode === 'link' ? t.copyLink : t.copyCode)}
                className="flex items-center gap-1 rounded-lg bg-white/10 px-2 py-1.5 text-[10px] font-black text-amber-50 transition hover:bg-white/20 active:scale-95"
              >
                <Check className="h-3 w-3" />
                {t.copyCode}
              </button>
              <button
                type="button"
                onClick={save}
                className="flex items-center gap-1 rounded-lg bg-emerald-400 px-2 py-1.5 text-[10px] font-black text-emerald-950 transition hover:brightness-110 active:scale-95"
              >
                {saved ? <Check className="h-3 w-3" /> : <Download className="h-3 w-3" />}
                {saved ? t.copied : t.qrDownload}
              </button>
            </div>
          </div>
        </div>
      </div>

      {expanded && (
        <div
          className="fixed inset-0 z-[60] flex flex-col items-center justify-center gap-4 bg-black/90 p-6 backdrop-blur-sm animate-[fadein_.2s_ease]"
          onClick={() => setExpanded(false)}
          role="dialog"
          aria-modal="true"
          aria-label={t.qrTitle}
        >
          <button
            type="button"
            onClick={() => setExpanded(false)}
            aria-label={t.close}
            className="absolute right-4 top-4 flex h-10 w-10 items-center justify-center rounded-xl bg-white/10 text-white transition hover:bg-white/20 active:scale-90"
          >
            <X className="h-5 w-5" />
          </button>
          <div className="w-full max-w-[min(78vw,26rem)] animate-[popin_.3s_cubic-bezier(.2,.9,.3,1.25)]">
            <QrTile payload={payload} size={520} label={t.qrTitle} />
          </div>
          <div className="text-center">
            <p className="font-display text-3xl tracking-[0.24em] text-emerald-200">{code}</p>
            <p className="mt-1 max-w-xs text-[11px] text-amber-100/60">{mode === 'link' ? t.qrHint : t.qrCodeHint}</p>
          </div>
        </div>
      )}
    </>
  );
}
