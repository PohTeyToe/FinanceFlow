import { demoStatus } from '../demo/status';

async function reset(onlyDates: boolean) {
  if (!onlyDates && !window.confirm('Start over? This will reset all made-up accounts and transactions in this browser.')) return;
  const { resetDemo } = await import('../demo/store');
  await resetDemo(onlyDates);
}

export default function DemoLabel() {
  if (import.meta.env.MODE !== 'demo') return null;
  return <div className="demo-label">
    <b>Demo · made-up money</b>
    {demoStatus.notice && <span role="status">{demoStatus.notice}</span>}
    <div>
      {demoStatus.canRefresh && <button onClick={() => reset(true)}>Refresh the sample</button>}
      <button onClick={() => reset(false)}>Start over</button>
    </div>
  </div>;
}
