import { useEffect } from 'react';
import { useToast } from '@/state/ToastContext';

// What the server says when it sends the browser back from Google (?sign_in=…). Plain reasons, never account details.
const NOTICE: Record<string, [string, 'warning' | 'info']> = {
  denied: ['That Google account is not on the staff list. Ask an administrator to add your e-mail address.', 'warning'],
  unverified: ['Google has not verified that e-mail address, so it cannot be used to sign in.', 'warning'],
  expired: ['That sign-in took too long or was started in another window. Please try again.', 'warning'],
  failed: ['Google sign-in did not complete. Please try again.', 'warning'],
  cancelled: ['Sign-in was cancelled.', 'info'],
  off: ['Staff sign-in is not set up on this site yet.', 'info']
};

/** Shows the outcome of a failed sign-in once, then removes it from the address so a reload does not repeat it. Renders nothing. */
export function SignInNotice() {
  const toast = useToast();
  useEffect(() => {
    const url = new URL(window.location.href);
    const reason = url.searchParams.get('sign_in');
    if (reason === null) return;
    const notice = NOTICE[reason];
    if (notice) toast.show(notice[0], notice[1]);
    url.searchParams.delete('sign_in');
    window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
  }, [toast]);
  return null;
}
