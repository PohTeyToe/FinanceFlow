export default function DemoLabel() {
  if (import.meta.env.MODE !== 'demo') return null;
  return <div className="demo-label">Made-up data
    <button onClick={async () => {
      if (window.confirm('Start over? This will reset all made-up accounts and transactions in this browser.')) {
        const { startOver } = await import('../demo/bank');
        startOver();
      }
    }}>Start over</button>
  </div>;
}
