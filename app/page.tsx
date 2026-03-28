export default function Home() {
  return (
    <main style={{ fontFamily: 'monospace', padding: '2rem' }}>
      <h1>REP Bot</h1>
      <p>AI gym coach. Talk to it on Telegram.</p>
      <p>
        Find REP:{' '}
        <a href={`https://t.me/${process.env.NEXT_PUBLIC_BOT_USERNAME ?? 'your_bot'}`}>
          @{process.env.NEXT_PUBLIC_BOT_USERNAME ?? 'your_bot'}
        </a>
      </p>
    </main>
  );
}
