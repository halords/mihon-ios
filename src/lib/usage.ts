// Separate from account and sync identifiers. Never send cookies or the reader URL.
export async function reportVisit() {
  if (document.hidden || !navigator.onLine) return;
  const standalone = matchMedia('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true;
  const day = new Date().toISOString().slice(0, 10);
  const key = standalone ? 'mihon-usage-app' : 'mihon-usage-web';
  if (localStorage.getItem(key) === day) return;
  let browser = localStorage.getItem('mihon-usage-id');
  if (!browser) {
    browser = Array.from(crypto.getRandomValues(new Uint8Array(16)), n => n.toString(16).padStart(2, '0')).join('');
    localStorage.setItem('mihon-usage-id', browser);
  }
  const response = await fetch('/api/account?action=visit', {
    method: 'POST', credentials: 'omit', referrerPolicy: 'strict-origin',
    headers: { 'Content-Type': 'application/json', 'X-Mihon-Request': '1' },
    body: JSON.stringify({ browser, standalone }),
  });
  if (response.ok) localStorage.setItem(key, day);
}
