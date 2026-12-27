import { useState } from 'react';
import { LogOut } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useApp } from '../../state/AppContext';
import { ConfirmDialog } from './ConfirmDialog';

/**
 * The one "Sign out" control, shown in the same place (top right) on every signed-in screen
 * for employees and admins alike. It asks first, so a stray tap does not sign anyone out.
 */
export function SignOutButton({
  to,
  note,
  className = 'inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full border border-slate-200 px-3 text-xs font-medium text-slate-600 hover:bg-slate-100',
}: {
  /** Where to go afterwards: the sign-in screen of the same portal. */
  to: string;
  /** Extra line for the question, e.g. a reminder that the person is still checked in. */
  note?: string;
  className?: string;
}) {
  const { signOut } = useApp();
  const navigate = useNavigate();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);

  const handleConfirm = async () => {
    setBusy(true);
    try {
      await signOut();
      navigate(to);
    } finally {
      setBusy(false);
      setAsking(false);
    }
  };

  return (
    <>
      <button type="button" onClick={() => setAsking(true)} className={className}>
        <LogOut className="h-4 w-4" />
        Sign out
      </button>
      <ConfirmDialog
        open={asking}
        title="Sign out?"
        description={note ?? 'You will need your password to sign in again.'}
        confirmLabel="Sign out"
        busy={busy}
        onConfirm={() => void handleConfirm()}
        onCancel={() => setAsking(false)}
      />
    </>
  );
}
