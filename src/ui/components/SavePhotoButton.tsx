import { useState } from 'react';
import { Download } from 'lucide-react';
import { savePhoto } from '../../domain/secureLocation';

/** "Save picture" with its own result line. `dataUrl` is the full-size photo once loaded. */
export function SavePhotoButton({ dataUrl, name, dark }: { dataUrl: string | null; name: string; dark?: boolean }) {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);

  const handleSave = async () => {
    if (!dataUrl) return;
    setBusy(true);
    setResult(null);
    try {
      setResult({ ok: true, text: await savePhoto(dataUrl, name) });
    } catch (err) {
      setResult({ ok: false, text: err instanceof Error ? err.message : 'Could not save the picture.' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col items-center gap-1.5">
      <button
        type="button"
        disabled={!dataUrl || busy}
        onClick={(event) => {
          event.stopPropagation();
          void handleSave();
        }}
        className={`inline-flex min-h-11 items-center gap-2 rounded-full px-5 text-sm font-semibold disabled:opacity-50 ${
          dark ? 'bg-white text-slate-900 hover:bg-slate-100' : 'bg-slate-900 text-white hover:bg-slate-800'
        }`}
      >
        <Download className="h-4 w-4" />
        {busy ? 'Saving...' : 'Save picture'}
      </button>
      {result && (
        <p
          role={result.ok ? 'status' : 'alert'}
          className={`text-center text-xs font-medium ${
            result.ok ? (dark ? 'text-emerald-300' : 'text-emerald-700') : dark ? 'text-rose-300' : 'text-rose-700'
          }`}
        >
          {result.text}
        </p>
      )}
    </div>
  );
}
