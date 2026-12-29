import './race.css'
import races from '../engine/target/races.json'
import source from '../engine/target/source.json' with { type: 'json' }
import { dollars } from './tape.js'

const $ = q => document.querySelector(q)
const names = { retry:'Same key', separate:'Fresh keys', cross:'Opposite ways' }
const explain = {
  retry:'All callers retry the same payment. Follow the receipt numbers.',
  separate:'Every request has a new key, so each moves money.',
  cross:'Two accounts pay each other. Compare the ledger to the net change.'
}
const ms = ns => (ns / 1e6).toFixed(3)+' ms'
const direction = c => c.reverse ? 'B → A' : 'A → B'
const pct = value => value * 100 + '%'
const reduced = matchMedia('(prefers-reduced-motion: reduce)')

export function raceTrack(key, share, show) {
  const race = races.find(r => r.mode===key) ?? races[0]
  const byFinish = race.calls
  const lanes = [...byFinish].sort((a,b)=>a.lane-b.lane)
  const refs = [...new Set(lanes.map(c=>c.receipt))]
  const end = Math.max(...lanes.map(c=>c.endNs))
  const n = lanes.length
  const elapsed = call => ms(call.endNs-call.startNs)
  const receipt = call => refs.indexOf(call.receipt)+1
  const title = n+' calls. '+refs.length+(refs.length===1?' receipt.':' receipts.')
  const url = 'https://github.com/PohTeyToe/FinanceFlow/blob/'+source.revision+'/press/tests/PressRacePostgresTest.java'
  $('#race-stage').innerHTML = `
    <section class="finish">
      <h1 class="compact">${title}</h1>
      <p class="race-tip">${explain[race.mode]}</p>
      <div class="track">
        <div class="line clock"><span>Spring service calls</span><span id="timer"></span></div>
        <div class="lanes">
          ${lanes.map(c=>`<button class="runner" aria-label="Inspect lane ${c.lane}" data-lane="${c.lane}">
            <b>${c.lane}</b><span>${direction(c)}</span>
            <span class="strip"><span class="interval" style="left:${pct(c.startNs/end)};width:${pct((c.endNs-c.startNs)/end)}"></span></span>
            <span class="bib">#${receipt(c)}</span>
          </button>`).join('')}
        </div>
        <div class="line race-controls"><button id="race-play"></button>
        <input type="range" id="race-time" min="0" max="${end}" aria-label="Elapsed call time">
        <span id="returned"></span></div>
      </div>
      <p class="race-caption">Recorded on PostgreSQL with made-up accounts and slowed down. Tap a lane to freeze it.</p>
      ${race.mode==='cross' ? '<a class="next-experiment" href="#locks">Can two payments get stuck?</a>' : ''}
    </section>
    <div class="paper-shadow">
      <section class="paper">
        <div class="ticket-header"><h2>Race report</h2></div>
        <div class="scenes race-modes">${races.map(r=>`<a href="#race/${r.mode}" ${r.mode===race.mode?'aria-current="page"':''}>${names[r.mode]}</a>`).join('')}</div>
        <div class="race-stats">
          <div class="line"><span>Per request</span><b>${dollars(race.amount)}</b></div>
          <div class="line"><span>Account A</span><b>${dollars(race.opening)} → ${dollars(race.left)}</b></div>
          <div class="line"><span>Account B</span><b>${dollars(race.opening)} → ${dollars(race.right)}</b></div>
          <div class="line"><span>Ledger entries</span><b>${race.rows}</b></div>
        </div>
        <div id="lane-detail" aria-live="polite"></div>
        <button class="primary" id="inspect-race">Inspect the run</button>
        <div class="buttons"><a href="${url}" target="_blank" rel="noopener">Source</a>
          <button id="save-race">Save trace</button></div>
      </section>
    </div>`
  const nodes = [...document.querySelectorAll('.runner')]
  const slider = $('#race-time')
  const control = $('#race-play')
  let playing = !reduced.matches, time = playing ? 0 : end, frame, previous

  function draw() {
    $('#timer').textContent = ms(time)
    $('#returned').textContent = lanes.filter(c=>c.endNs<=time).length+'/'+n+' back'
    slider.value = String(time)
    slider.setAttribute('aria-valuetext',ms(time))
    lanes.forEach((c,i)=>{
      const progress = (time - c.startNs)/(c.endNs-c.startNs)
      nodes[i].style.setProperty('--run',Math.max(0,Math.min(1,progress)))
      nodes[i].classList.toggle('back',progress>=1)
    })
  }
  function step(now) {
    if (previous) time = Math.min(end,time+(now-previous)*end/6000)
    previous = now
    draw()
    if (time<end) frame=requestAnimationFrame(step)
    else play(false)
  }
  function play(on) {
    cancelAnimationFrame(frame)
    playing=on
    previous=0
    if (on && time===end) time=0
    control.textContent = on?'Pause':time===end?'Replay':'Play'
    draw()
    if (playing) frame=requestAnimationFrame(step)
  }
  function inspect(c) {
    const shared = lanes.filter(l=>l.receipt===c.receipt).length
    for (const node of nodes) node.ariaPressed = String(+node.dataset.lane===c.lane)
    $('#lane-detail').innerHTML = `<div class="line">Lane ${c.lane} · ${direction(c)}<strong>${elapsed(c)}</strong></div>
      <p>Receipt #${receipt(c)} returned to ${shared} ${shared===1?'caller':'callers'}.</p>
      <code>${c.receipt}</code>`
  }
  nodes.forEach((node,i)=>node.onclick=()=>{
    time=lanes[i].endNs
    play(false)
    inspect(lanes[i])
  })
  slider.oninput = () => { time=Number(slider.value); play(false) }
  control.onclick = () => play(!playing)
  $('#share').onclick = () => share(false,'race/'+race.mode)
  $('#inspect-race').onclick = () => {
    play(false)
    show('Return order',`<p class="description">Each thread timed one call to the Spring service. The times below start at the first call. Replies can arrive in a different order than database commits.</p>
      <table class="returns"><thead><tr><th>Lane</th><th>Start</th><th>Return</th><th>Receipt</th></tr></thead><tbody>
      ${byFinish.map(c=>`<tr><td>${c.lane}</td><td>${ms(c.startNs)}</td><td>${ms(c.endNs)}</td><td>#${receipt(c)}</td></tr>`).join('')}
      </tbody></table>
      <p class="description">A test released the callers together, then checked both balances and matched each unique reference to one debit and one credit in PostgreSQL. The numbers identify receipts within this run.</p>
      <details><summary>Reproduce the experiment</summary><p>With Java ${source.java}, Node 22 and Docker, check out <code>${source.revision}</code>. In press run <code>npm ci && npm run engine && bash tests/postgres.sh</code>. You get fresh timings and receipt IDs.</p></details>`)
  }
  $('#save-race').onclick = () => {
    const link = document.createElement('a')
    link.download = 'financeflow-'+race.mode+'.json'
    link.href = URL.createObjectURL(new Blob([JSON.stringify({revision:source.revision,...race},null,2)],{type:'application/json'}))
    link.click()
    setTimeout(()=>URL.revokeObjectURL(link.href),5000)
  }
  function stop() { play(false) }
  reduced.addEventListener('change',stop)
  inspect(byFinish[0])
  play(playing)
  return () => {
    cancelAnimationFrame(frame)
    reduced.removeEventListener('change',stop)
    $('#race-stage').replaceChildren()
  }
}
