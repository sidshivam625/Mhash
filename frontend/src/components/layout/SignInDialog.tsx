import { useState, type FormEvent } from 'react';
import { Dialog } from '@/components/ui/Dialog';
import { Field } from '@/components/ui/Field';
import { Button } from '@/components/ui/Button';
import { useSession } from '@/state/SessionContext';
import { useToast } from '@/state/ToastContext';

/**
 * Analysts and responders sign in with an access key provisioned by their organisation (see docs/application.md).
 * The key is exchanged for an HttpOnly session cookie; it is never stored by this app.
 */
export function SignInDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { login } = useSession();
  const toast = useToast();
  const [accessKey, setAccessKey] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true); setError('');
    try {
      await login(accessKey);
      setAccessKey('');
      toast.show('Signed in.', 'success');
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Sign-in failed.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onClose={onClose} title="Sign in" subtitle="For analysts and first-hand responders. Everyone else can use the app without signing in.">
      <form className="stack" onSubmit={submit}>
        <Field label="Access key" hint="Provisioned by your organisation. Choosing a role does not grant permissions; the key does." error={error}>
          <input className="input" type="password" autoComplete="off" required maxLength={200} value={accessKey} onChange={e => setAccessKey(e.target.value)} />
        </Field>
        <div className="row row--end">
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" disabled={busy || !accessKey}>{busy ? 'Signing in…' : 'Sign in'}</Button>
        </div>
      </form>
    </Dialog>
  );
}
