export const metadata = { title: 'Privacy notice' };

export default function PrivacyPage() {
  return (
    <article style={{ display: 'grid', gap: 8, maxWidth: 720, lineHeight: 1.6 }}>
      <h1 style={{ margin: 0, fontSize: '1.4rem' }}>Privacy notice</h1>
      <h2 style={{ margin: '12px 0 0', fontSize: '1rem' }}>What we store</h2>
      <p style={{ margin: 0 }}>Your name, email and mobile number if you give one; a hashed password; sign-in history with IP address and browser; and what you create in the app: paper trades, journal entries, portfolios, watchlists, alerts and settings.</p>
      <h2 style={{ margin: '12px 0 0', fontSize: '1rem' }}>Why</h2>
      <p style={{ margin: 0 }}>To sign you in, protect your account and show your own data back to you. We do not sell it.</p>
      <h2 style={{ margin: '12px 0 0', fontSize: '1rem' }}>Who else handles it</h2>
      <p style={{ margin: 0 }}>The companies that host the app, its database and its email. If you turn on Telegram or browser notifications, messages pass through Telegram or your browser maker.</p>
      <h2 style={{ margin: '12px 0 0', fontSize: '1rem' }}>In your browser</h2>
      <p style={{ margin: 0 }}>Sign-in tokens and a few preferences are kept in local storage. There are no advertising trackers.</p>
      <h2 style={{ margin: '12px 0 0', fontSize: '1rem' }}>Deleting your data</h2>
      <p style={{ margin: 0 }}>Ask for deletion on the Account page. There is a 14 day period in which signing in again cancels it, after which the account data is removed. Some records may be kept where the law requires it.</p>
    </article>
  );
}
