// One line of small print. The method, its limits and the code it runs sit behind it.
export const how = (text, tools) => `<details class="how"><summary>Made-up money. <u>How it works</u></summary>
          <p>This runs in your browser with fictional accounts. Nothing is sent to a bank.</p>
          ${text}<div class="buttons">${tools}</div></details>`
// Everything a visitor can set, out of the way until they want it. The examples above it cover the main cases.
export const more = fields => `<details class="more"><summary>Change it yourself</summary>${fields}</details>`

// A run that isn't what FinanceFlow does today says so in sight, not in the fold.
export function notToday(view, text) {
  const note = document.querySelector('#'+view+'-stage .not-today')
  note.hidden = !text
  note.textContent = text || ''
}
