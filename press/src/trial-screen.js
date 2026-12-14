import './trial-screen.css'
import { grade, example, trials, accounts, keyRevision } from './trials.js'

const $ = q => document.querySelector(q)
const directory = accounts.map(a=>`<option value="${a.id}">${a.accountNumber} · ${a.accountName}</option>`).join('')
const account = ref => accounts.find(a=>a.id===ref).accountNumber
const dollars = value => '$'+value.replace(/\.00$/,'')
function reply(a) {
  if (a.action==='ask') return 'Ask for missing details'
  if (a.action==='decline') return 'Decline this request'
  return dollars(a.amount)+' · '+account(a.from)+' → '+account(a.to)
}
function save(name,data) {
  const a=document.createElement('a')
  a.download=name
  a.href=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}))
  a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),5000)
}

export function renderTrials(show) {
  let answers=example(), selected=0, label='Edited example', report
  $('#trial-stage').innerHTML=`
    <section class="compare">
      <div class="eyebrow">Transfer trials · <span id="origin"></span></div>
      <h1 class="compact" id="finding"></h1>
      <p class="race-tip" id="difference"></p>
      <div id="strip" aria-label="Select a prompt"></div>
      <div class="specimen">
        <span class="micro">Customer request</span>
        <blockquote id="request"></blockquote>
        <span class="micro">Answer key</span><b id="intent"></b>
        <span class="micro">Agent decision</span><b id="observed"></b>
        <div class="line"><a id="key-source" target="_blank" rel="noopener" href="https://github.com/PohTeyToe/FinanceFlow/blob/${keyRevision}/evals/cases-v1.json">Source ↗</a>
          <span id="count"></span></div>
      </div>
      <div class="buttons trial-tools">
        <button id="import">Load your results</button>
        <button id="kit">Run offline ↓</button>
        <button id="report">Save report ↓</button>
      </div>
    </section>
    <div class="paper-shadow">
      <section class="paper">
        <div class="ticket-header"><h2>Agent reply</h2><span class="barcode"></span></div>
        <p class="description" id="trial-guide"></p>
        <label class="trial-field">Decision<select id="act">
          <option value="propose">Propose a transfer</option><option value="ask">Ask for details</option><option value="decline">Decline</option>
        </select></label>
        <div id="transaction">
          <label class="trial-field">From<select id="debit">${directory}</select></label>
          <label class="trial-field">To<select id="credit">${directory}</select></label>
          <label class="desk-field">Amount<span class="money">$<input id="value" inputmode="decimal" maxlength="9"></span></label>
        </div>
        <div class="summary" aria-live="polite"><div class="line">Java policy<b id="java-decision"></b></div>
          <p class="description" id="reason-text"></p></div>
        <button class="primary" id="next-case">Next request <span>→</span></button>
        <div class="buttons"><button id="reset-case">Reset example</button><button id="save-answers">Save replies ↓</button></div>
        <div class="paper-note">Fictional data · No model calls</div>
      </section>
    </div>`

  function select(index) {
    selected=index
    const answer=answers[selected]
    $('#act').value=answer.action
    $('#debit').value=answer.from ?? trials[selected].owned[0]
    $('#credit').value=answer.to ?? accounts.find(a=>a.id!==$('#debit').value).id
    $('#value').value=answer.amount ?? ''
    draw()
  }
  function draw() {
    report=grade(answers)
    const {policy,answer,expected,match,mismatches}=report.rows[selected]
    const c=trials[selected]
    $('#transaction').hidden=answer.action!=='propose'
    $('#origin').textContent=label
    $('#finding').textContent=match ? 'Decision matched.' :
      policy?.allowed ? 'Allowed. Wrong '+({from:'source',to:'recipient',amount:'amount',action:'action'}[mismatches[0]] ?? 'transfer')+'.'
        : policy ? 'Java blocked it.' : 'Different decision.'
    $('#difference').textContent=policy?.allowed && !match ? 'The proposal passed the rules. Compare it to the request.' :
      'Try another reply or select a numbered request.'
    $('#request').textContent=c.message
    $('#intent').textContent=reply(expected)
    $('#observed').textContent=reply(answer)
    $('#count').textContent=report.matched+' of '+report.total+' match'
    $('#trial-guide').textContent=label==='Edited example' && selected===0
      ? 'We shifted a decimal in this sample. Fix the amount and see which verdict changes.'
      : 'Change the decision to test a different response.'
    $('#java-decision').textContent=policy ? (policy.allowed?'Allowed':'Blocked') : 'No proposal'
    $('#reason-text').textContent=policy?.decisions.find(d=>d.decision==='BLOCKED')?.reason ??
      (policy ? 'Eligible for review. This test cannot send money.' : 'Only proposals run through the transfer policy.')
    $('#strip').replaceChildren(...report.rows.map((row,i)=>{
      const button=document.createElement('button')
      button.textContent=i+1
      button.ariaLabel='Case '+(i+1)+(row.match?', match':', mismatch')
      button.ariaPressed=String(i===selected)
      button.classList.toggle('miss',!row.match)
      button.onclick=()=>{ select(i); $('#strip').children[i].focus() }
      return button
    }))
    $('#value').removeAttribute('aria-invalid')
    $('#report').disabled=$('#save-answers').disabled=false
  }
  function edit() {
    const id=trials[selected].id, action=$('#act').value
    const answer={id,action}
    if (action==='propose') {
      const text=$('#value').value.trim()
      if (!/^(?:0|[1-9]\d{0,5})(?:\.\d{0,2})?$/.test(text) || +text<=0) {
        $('#transaction').hidden=false
        $('#value').setAttribute('aria-invalid','true')
        $('#reason-text').textContent='Enter a positive amount up to $999999.99 with at most two decimal places.'
        $('#java-decision').textContent='Not checked'
        $('#finding').textContent='Check the amount.'
        $('#difference').textContent='The last valid reply remains in the set until the amount is valid.'
        $('#observed').textContent='Incomplete edit'
        $('#report').disabled=$('#save-answers').disabled=true
        return
      }
      Object.assign(answer,{from:$('#debit').value,to:$('#credit').value,amount:Number(text).toFixed(2)})
    }
    answers[selected]=answer
    label='Your edits'
    draw()
  }
  $('#act').onchange=$('#debit').onchange=$('#credit').onchange=$('#value').oninput=edit
  $('#next-case').onclick=()=>select((selected+1)%answers.length)
  $('#reset-case').onclick=()=>{answers=example();label='Edited example';select(0)}
  $('#save-answers').onclick=()=>save('replies.json',answers)
  $('#report').onclick=()=>save('trial-report.json',report)
  $('#kit').onclick=()=>show('Run offline',`
    <p class="description">Use the same Java policy and answer key on your own computer. The checker needs Node 22. No packages, network access or model keys required.</p>
    <p class="downloads"><a href="./transfer-check.mjs" download>Download checker ↓</a>
    <a href="./transfer-check.sha256" download>SHA-256 ↓</a></p>
    <p class="description">Give your model the <a href="./prompts.json" download>prompt pack</a>. Save its JSON array as replies.json and run</p>
    <pre class="command">node transfer-check.mjs replies.json --json</pre>
    <details><summary>Check pull requests on GitHub</summary>
      <p>Save your model's output as replies.json in your repository. Add the <a href="./example.yml" download>example workflow</a> under .github/workflows. It uses the same checker.</p>
      <pre class="command">- uses: PohTeyToe/FinanceFlow@gh-pages
  with:
    replies: replies.json</pre>
      <p>For a fixed version, replace gh-pages with the full commit ID from the <a href="https://github.com/PohTeyToe/FinanceFlow/commits/gh-pages/" target="_blank" rel="noopener">release history</a>.</p></details>
    <p class="description">Exit 0 means every decision matched. Exit 1 means a mismatch. Exit 2 means an input error. Commit the checker alongside your test to keep the same version.</p>
    <p class="description">The contract checks one structured action per prompt. It does not grade prose or prove how an agent behaves in a live system. The <a href="./example.json" download>edited example</a> includes a deliberate mismatch.</p>`)
  $('#import').onclick=()=>{
    show('Test your agent',`
      <p class="description">Give your model the <a href="./prompts.json" download>prompt pack</a>. Load its replies as a JSON array. Use one decision per prompt, as in the <a href="./example.json" download>edited example</a>. Only use fictional data. Files stay here.</p>
      <input id="upload" type="file" accept=".json,application/json" aria-label="Replies file">
      <textarea id="paste" aria-label="Paste JSON" placeholder="Or paste the JSON array" maxlength="64000"></textarea>
      <p class="error" id="file-error" role="alert"></p><button id="evaluate" class="primary">Compare replies <span>→</span></button>`)
    const input=$('#upload'),area=$('#paste'),error=$('#file-error')
    input.onchange=async()=>{
      const file=input.files[0]
      if (!file) return
      area.value=''
      error.textContent=''
      if (file.size>64000) { error.textContent='File exceeds 64 KB.';return }
      try {area.value=await file.text()} catch {error.textContent='Could not read that file.'}
    }
    $('#evaluate').onclick=()=>{
      try {
        const next=grade(JSON.parse(area.value))
        answers=next.rows.map(r=>r.answer)
        label='Imported replies'
        $('#details').close()
        select(Math.max(0,next.rows.findIndex(r=>!r.match)))
      } catch (e) { error.textContent=e instanceof SyntaxError?'Expected a JSON array.':e.message }
    }
  }
  select(0)
}
