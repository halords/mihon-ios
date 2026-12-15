import { useEffect, useState } from 'react';
import { useAccount } from '../lib/account';
import { isGuestProfile } from '../lib/syncStorage';
import Sheet from './Sheet';

const recipient = 'haroldjamora08@gmail.com';
const shownKey = 'mihon-donation-shown';

export default function DonationPrompt() {
  const account = useAccount();
  // An account's library remains active on this device even after sign-out.
  const guest = account.configured !== null && account.status === 'signed-out'
    && !account.user && isGuestProfile();

  const [open, setOpen] = useState(false);
  const [copyStatus, setCopyStatus] = useState('');
  async function copyEmail() {
    try {
      await navigator.clipboard.writeText(recipient);
      setCopyStatus('Email copied');
    } catch {
      setCopyStatus('Select the email above to copy it manually.');
    }
  }
  // initAccount refreshes the session when the PWA returns to the foreground.
  useEffect(() => {
    if (!guest || document.hidden || !navigator.onLine) return;
    let cancelled = false;
    function showOnce() {
      if (cancelled || document.hidden) return;
      const today = new Date().toDateString();
      if (localStorage.getItem(shownKey) === today) return;
      localStorage.setItem(shownKey, today);
      setOpen(true);
      setCopyStatus('');
    }
    // Serialize simultaneous launches in multiple tabs where supported.
    const check = navigator.locks
      ? navigator.locks.request(shownKey, showOnce)
      : Promise.resolve().then(showOnce);
    void check.catch(() => { /* Skip if storage is unavailable. */ });
    return () => { cancelled = true; };
  }, [guest, account]);

  if (!guest || !open) return null;
  const dismiss = () => setOpen(false);
  return (
    <Sheet title="Bring Mihon to the App Store" onClose={dismiss}>
      <p>Your donation helps us turn this progressive web app into a native iOS app for iPhone and iPad.</p>
      <p className="donation-benefit">Donate now to become a pioneer. <strong>You’ll get free access when the app launches</strong> and won’t have to pay again.</p>
      <p className="muted">Copy the email below, open PayPal and choose Send. Paste the email and check the recipient before paying.</p>
      <div className="donation-recipient">
        <strong>{recipient}</strong>
        <button className="text-btn" onClick={copyEmail}>Copy email</button>
      </div>
      <p role="status">{copyStatus}</p>
      <a className="btn wide" href="https://www.paypal.com/myaccount/transfer/" target="_blank" rel="noopener noreferrer">Open PayPal</a>
      <button className="btn-ghost wide" onClick={dismiss}>Not now</button>
    </Sheet>
  );
}
