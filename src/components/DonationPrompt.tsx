import { useEffect, useState } from 'react';
import { updateDonations, useAccount } from '../lib/account';
import { toast } from './Feedback';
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
    }
    // Serialize simultaneous launches in multiple tabs where supported.
    const check = navigator.locks
      ? navigator.locks.request(shownKey, showOnce)
      : Promise.resolve().then(showOnce);
    void check.catch(() => { /* Skip if storage is unavailable. */ });
    return () => { cancelled = true; };
  }, [guest, account]);

  if (!guest || !open) return null;
  return <DonationSheet dismiss={() => setOpen(false)} />;
}

const usd = (cents: number) => (cents / 100).toLocaleString('en-US', {
  style: 'currency', currency: 'USD', minimumFractionDigits: 0, maximumFractionDigits: 2,
});

export function DonationSheet({ dismiss }: { dismiss: () => void }) {
  const { donations } = useAccount();
  const [copyStatus, setCopyStatus] = useState('');
  async function copyEmail() {
    try {
      await navigator.clipboard.writeText(recipient);
      setCopyStatus('Email copied');
    } catch {
      setCopyStatus('Select the email above to copy it manually.');
    }
  }
  return (
    <Sheet title="Bring Mihon to the App Store" onClose={dismiss}>
      <p>Your donation helps us turn this progressive web app into a native iOS app for iPhone and iPad.</p>
      {donations && <div className="donation-progress">
        <strong>{usd(donations.raised)} raised toward our {usd(donations.goal)} USD goal</strong>
        <progress aria-label="Donation progress" value={Math.min(donations.raised, donations.goal)} max={donations.goal} />
        <p>Contribute any amount.</p>
      </div>}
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

export function DonationEditor({ dismiss }: { dismiss: () => void }) {
  const { user, donations } = useAccount();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  if (!user?.canViewStats || !donations) return null;
  return <Sheet title="Update donations" onClose={dismiss}>
    <form onSubmit={async event => {
      event.preventDefault();
      const data = new FormData(event.currentTarget);
      setBusy(true);
      setError('');
      try {
        await updateDonations(Math.round(Number(data.get('goal')) * 100), Math.round(Number(data.get('raised')) * 100));
        dismiss();
        toast('Donation totals updated');
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to update donations.');
      } finally { setBusy(false); }
    }}>
      <p>Enter the total received through PayPal so far. Payments aren’t added automatically.</p>
      <label className="field-label">Fundraising goal (USD)
        <input name="goal" type="number" required min="0.01" step="0.01" inputMode="decimal" defaultValue={donations.goal / 100} />
      </label>
      <label className="field-label">Total raised (USD)
        <input name="raised" type="number" required min="0" step="0.01" inputMode="decimal" defaultValue={donations.raised / 100} />
      </label>
      {error && <p className="error" role="alert">{error}</p>}
      <button className="btn wide" disabled={busy}>{busy ? 'Saving…' : 'Save changes'}</button>
    </form>
  </Sheet>;
}
