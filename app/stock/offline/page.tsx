export default function StockOfflinePage() {
  return (
    <main className="grid gap-3">
      <h1 className="text-3xl">No signal</h1>
      <p>Stock cannot load right now. Your waiting saves stay on this device and send when the signal returns.</p>
      <a href="/stock" className="stock-link">
        Try again
      </a>
    </main>
  );
}
