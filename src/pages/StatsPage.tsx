import { useEffect, useState } from 'react';
import Icon from '../components/Icon';
import { useAccount } from '../lib/account';
import { useNav } from '../lib/nav';

interface Stats {
  total: number; since: string | null; today: number; week: number;
  month: number; standalone: number; newWeek: number; accounts: number;
}

export default function StatsPage() {
  const nav = useNav();
  const account = useAccount();
  const allowed = account.user?.canViewStats;
  const [revision, setRevision] = useState(0);
  const [stats, setStats] = useState<Stats>();
  const [error, setError] = useState(false);
  useEffect(() => {
    if (!allowed) return;
    const controller = new AbortController();
    void fetch('/api/account?action=stats', { cache: 'no-store', signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw new Error();
        const data = await response.json();
        if (!controller.signal.aborted) setStats(data);
      })
      .catch(() => { if (!controller.signal.aborted) setError(true); });
    return () => controller.abort();
  }, [allowed, revision]);

  return <main className="screen settings-screen account-screen">
    <header className="topbar">
      <button className="icon-btn" aria-label="Back" onClick={nav.back}><Icon name="back" /></button>
      <h1>PWA stats</h1>
      {allowed && <button className="icon-btn" aria-label="Refresh stats" onClick={() => {
        setStats(undefined); setError(false); setRevision(n => n + 1);
      }}><Icon name="refresh" /></button>}
    </header>
    {!allowed && account.status !== 'loading' ? <p>Sign in with the owner account to view usage.</p>
      : error ? <p role="alert">Couldn’t load stats. Check your connection and refresh.</p>
      : !stats || !allowed ? <div className="spinner" role="status" aria-label="Loading stats" />
      : <>
        <section className="stats-total">
          <h2>Total guest browsers</h2>
          <strong>{stats.total.toLocaleString()}</strong>
          <p>{stats.since ? 'First recorded visit on ' + stats.since : 'Waiting for the first guest visit'}</p>
        </section>
        <dl className="stats-grid">
          <div><dt>Active today</dt><dd>{stats.today.toLocaleString()}</dd></div>
          <div><dt>New in 7 days</dt><dd>{stats.newWeek.toLocaleString()}</dd></div>
          <div><dt>Active in 7 days</dt><dd>{stats.week.toLocaleString()}</dd></div>
          <div><dt>Active in 30 days</dt><dd>{stats.month.toLocaleString()}</dd></div>
        </dl>
        <section className="settings-card">
          <h3>Home Screen usage</h3>
          <p>{stats.standalone.toLocaleString()} of {stats.month.toLocaleString()} active guest browsers opened the standalone app in the past 30 days.</p>
          {stats.month > 0 && <progress aria-label="Standalone share" value={stats.standalone} max={stats.month} />}
        </section>
        <p className="muted">Registered accounts counted separately · {stats.accounts.toLocaleString()}</p>
        <p className="muted">Each browser or app profile counts once. Using several devices or clearing storage can count someone again. Only online guest visits are recorded. All periods include today and use UTC.</p>
      </>}
  </main>;
}
