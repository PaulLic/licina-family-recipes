export function Message({ title, children }) {
  return (
    <main className="message">
      <div className="message-card">
        <h1>{title}</h1>
        {children}
      </div>
    </main>
  );
}
