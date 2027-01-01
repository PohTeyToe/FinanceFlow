import { statSync, readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import http from "node:http";
import https from "node:https";
const TAPS = 5;
const CHECKS = {
  again: { name: "The same key again", money: "kten", receipts: "kde" },
  race: { name: "Five at once", money: "kten", receipts: "kde" },
  edit: { name: "A used key, another amount", money: "ktem", receipts: "kdem" }
};
const SAYS = {
  money: {
    again: { k: "Paid once. The second try got the first receipt.", t: "Paid twice.", e: "Paid once, but the second try got an error.", n: "The balance moved once, but the second try got a new receipt number." },
    race: { k: "Paid once, and the next try gets that receipt.", t: "Paid more than once.", e: "Paid once, but some got an error.", n: "The balance moved once, but there was more than one receipt number." },
    edit: { k: "Turned away. Only the first amount was paid.", t: "Paid more than the first amount.", e: "Only the first amount was paid, but the answer was an error.", m: "It said yes to the new amount and didn’t pay it." }
  },
  receipts: {
    again: { k: "The second try got the first receipt.", d: "The second try got a receipt of its own.", e: "The second try got an error." },
    race: { k: "They share one receipt, and the next try gets it too.", d: "More than one receipt for one key.", e: "Some got an error." },
    edit: { k: "Turned away.", d: "The new amount got a receipt of its own.", e: "The answer was an error, not a no.", m: "It said yes to the new amount, with the first receipt." }
  }
};
const giveBack = "Keep the receipt with the key and send that one back. If it saved more than one payment, the balance is wrong too, so lock the account while you pay.";
const once = {
  again: "Save the key with the payment, and look for it before you pay.",
  race: "Looking for the key isn’t enough, because they all look before one is saved. Lock the key first, or let the database refuse a second payment with it.",
  edit: "Tie each key to one payment, whatever the amount."
};
const FIXES = {
  again: { t: once.again, d: once.again, e: "Look for the key before you pay, and send back the receipt you find.", n: giveBack },
  race: { t: once.race, d: once.race, e: "Let the others wait for the first one and send back its receipt. “Still working on it” (409) is fine too.", n: giveBack },
  edit: { t: once.edit, d: once.edit, e: "Say what’s wrong. FinanceFlow answers 409.", m: "Compare the request with the one that used the key. FinanceFlow answers 409 when they differ." }
};
function read({ status, receipt }) {
  if (status >= 200 && status < 300) return receipt === null ? "unclear" : "receipt";
  if (status === 0 || status >= 500 && status !== 503) return "broke";
  if (status === 409 || status === 425) return "busy";
  return status >= 400 && ![401, 403, 407, 408, 429, 503].includes(status) ? "no" : "unclear";
}
function round(check, replies) {
  const kinds = replies.map(read), last = kinds.at(-1), early = kinds.slice(0, -1);
  if (new Set(replies.filter((_, i) => kinds[i] === "receipt").map((reply) => reply.receipt)).size > 1) return "d";
  if (kinds.includes("unclear") || !kinds.includes("receipt")) return "b";
  if (check === "race") {
    if (last !== "receipt" || early.some((kind) => kind === "broke" || kind === "no")) return "e";
    return early.includes("receipt") ? "k" : "b";
  }
  if (early[0] !== "receipt") return "b";
  if (check === "again") return last === "receipt" ? "k" : "e";
  return last === "receipt" ? "m" : last === "broke" ? "e" : replies.at(-1).status === 425 ? "b" : "k";
}
function judge(check, replies, moved = null) {
  const letter = round(check, replies);
  if (moved === null) return letter;
  if (moved !== 1) return moved > 1 ? "t" : "b";
  return letter !== "d" ? letter : check === "edit" ? "m" : "n";
}
const worst = (letters) => ["t", "d", "b", "n", "e", "m", "k"].find((letter) => letters.includes(letter)) ?? "b";
const SAMPLE = {
  url: "http://localhost:8080/api/transactions/transfer",
  headers: { Authorization: "Bearer ${TOKEN}" },
  key: "Idempotency-Key",
  body: { fromAccountId: "yours", toAccountId: "another", amount: 1 },
  amount: "amount",
  receipt: "id"
};
const FIELDS = ["url", "method", "headers", "key", "body", "amount", "receipt", "balance", "settle", "timeout"];
const plain = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const isName = (value) => typeof value === "string" && /^[\w!#$%&'*+.^`|~-]{1,100}$/.test(value);
const readJson = (text) => JSON.parse(text, (_, value, context) => {
  if (typeof value !== "number" || (context?.source ?? String(value)).replace(/\D/g, "").length <= 15) return value;
  if (!context?.source || !JSON.rawJSON) throw Error("This browser would round the long number in there. Use a newer one.");
  return JSON.rawJSON(context.source);
});
const copyOf = (value) => value === null || typeof value !== "object" || JSON.isRawJSON?.(value) ? value : Array.isArray(value) ? value.map(copyOf) : Object.fromEntries(Object.entries(value).map(([name, part]) => [name, copyOf(part)]));
const pick = (value, path) => path.split(".").reduce((at, name) => at !== null && typeof at === "object" && Object.hasOwn(at, name) ? at[name] : void 0, value);
function place(value, path, to) {
  const copy = copyOf(value), names = path.split("."), last = names.pop();
  let at = copy;
  for (const name of names) {
    if (!Object.hasOwn(at, name)) at[name] = {};
    at = at[name];
    if (at === null || typeof at !== "object") throw Error("There’s no room for " + path + " in the body.");
  }
  Object.defineProperty(at, last, { value: to, enumerable: true, writable: true, configurable: true });
  return copy;
}
const another = (amount) => typeof amount === "string" ? (Number(amount) * 2).toFixed(amount.split(".")[1]?.length ?? 0) : amount * 2;
function address(text, what) {
  let url;
  try {
    url = new URL(text);
  } catch {
    throw Error(what + " needs a full address, such as " + SAMPLE.url + ".");
  }
  if (!/^https?:$/.test(url.protocol)) throw Error(what + " has to start with http:// or https://.");
  if (url.username || url.password) throw Error("Leave the password out of " + what.toLowerCase() + ". Put it in a header.");
  return url.href;
}
const isHere = (url) => /^(localhost|.+\.localhost|127(\.\d+){3}|\[::1\])$/.test(new URL(url).hostname);
function readSettings(raw) {
  if (!plain(raw)) throw Error("The settings are one JSON object.");
  const unknown = Object.keys(raw).find((name) => !FIELDS.includes(name));
  if (unknown) throw Error("There’s no setting called " + unknown.slice(0, 40) + ".");
  const { method = "POST", headers = {}, key = "Idempotency-Key", body, amount = "amount", receipt = "id", balance, settle = 3, timeout = 30 } = raw;
  const url = address(raw.url, "The payment");
  if (!["POST", "PUT", "PATCH"].includes(method)) throw Error("The method is POST, PUT or PATCH.");
  if (!plain(headers) || Object.entries(headers).some(([name, value2]) => !isName(name) || typeof value2 !== "string")) throw Error("Each header needs a name and a text.");
  for (const [name, value2] of Object.entries(headers)) {
    if (/^(accept-encoding|connection|content-length|expect|keep-alive|te|trailer|transfer-encoding|upgrade)$/i.test(name)) throw Error("Leave out the header " + name + ". The checker needs to set that one itself.");
    if (/[^\x20-\x7e]/.test(value2)) throw Error("The header " + name + " has a character that can’t go in a header, maybe a curly quote.");
  }
  if (!plain(body)) throw Error("The body is the JSON object your API expects.");
  for (const [name, path] of Object.entries({ amount, receipt })) if (typeof path !== "string" || !path) throw Error("Say where the " + name + " is, such as " + SAMPLE[name] + ".");
  const value = pick(body, amount);
  if (!(typeof value === "number" || typeof value === "string" && /^\d{1,9}(\.\d{1,6})?$/.test(value)) || !(value > 0 && value <= 1e9)) throw Error("The body needs a number above 0 at " + amount + ".");
  if (typeof key !== "string" || (key.startsWith("body.") ? key.length < 6 : !isName(key))) throw Error("The key goes in a header, such as Idempotency-Key, or in the body, such as body.requestId.");
  if (key.startsWith("body.")) place(body, key.slice(5), "");
  if (balance !== void 0 && (!plain(balance) || typeof balance.at !== "string" || !balance.at)) throw Error("The balance needs a url, and at, where the number is in its answer.");
  if (typeof timeout !== "number" || !(timeout >= 1 && timeout <= 120)) throw Error("The timeout is 1 to 120 seconds.");
  if (typeof settle !== "number" || !(settle >= 0.2 && settle <= 60)) throw Error("Settle is 0.2 to 60 seconds.");
  return { url, method, headers, key, body, amount, receipt, settle, timeout, ...balance && { balance: { url: address(balance.url, "The balance"), at: balance.at } } };
}
const ROUNDS = 5, LONGEST = 256 * 1024, SITE = "https://pohteytoe.github.io/FinanceFlow/#tester/";
const HELP = `node retry-check.mjs settings.json [--test-server] [--show-answers] [--json]
node retry-check.mjs --sample > settings.json

Sends small payments to a test API with the same key, one after the other, ${TAPS} at once and with
twice the amount, and says whether any of them paid twice.

--test-server   The API isn't on this computer, and no real money can move there.
--show-answers  Also show what the API said when something went wrong. It might repeat your sign-in.
--json          Print the result as JSON.
--sample        Print settings to start from. \${TOKEN} in a header comes from the environment.

Exit 0: all three are fine. 1: at least one isn't. 2: it couldn't tell.`;
class Stop extends Error {
}
const quote = (text, length = 300) => String(text).slice(0, length * 4).replace(/[\p{Cc}\p{Cf}\s]+/gu, " ").trim().slice(0, length);
const parse = (text) => JSON.parse(text, (_, value, context) => typeof value === "number" ? context.source : value);
async function whole(response) {
  const chunks = [];
  let size2 = 0;
  for await (const chunk of response) {
    if ((size2 += chunk.length) > LONGEST) return null;
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString();
}
async function call(url, { method = "GET", headers, body }, timeout) {
  const stop = new AbortController();
  let timer;
  const late = new Promise((_, fail) => {
    timer = setTimeout(() => {
      fail(Error());
      stop.abort();
    }, timeout * 1e3);
  });
  try {
    const response = await Promise.race([late, new Promise((answer, fail) => {
      const request = (url.startsWith("https:") ? https : http).request(url, { method, agent: false, signal: stop.signal });
      for (const [name, value] of Object.entries(headers)) request.setHeader(name, value);
      request.on("response", answer).on("error", fail).on("close", () => fail({ code: "closed" })).on("upgrade", ({ statusCode }, socket) => {
        socket.destroy();
        answer({ statusCode, async *[Symbol.asyncIterator]() {
        } });
      }).end(body);
    })]);
    const text = await Promise.race([late, whole(response)]);
    if (text === null) return { status: 0, why: "The answer is over 256 KB." };
    let json;
    try {
      json = parse(text);
    } catch {
    }
    return { status: response.statusCode, text, json };
  } catch (error) {
    return { status: 0, why: stop.signal.aborted ? "No answer in " + timeout + " seconds." : "No answer (" + (error.code ?? error.name) + ")." };
  } finally {
    clearTimeout(timer);
  }
}
function units(value) {
  const text = typeof value === "string" ? value.trim() : "", [, sign, whole2, part = ""] = /^(-?)(\d{1,30})(?:\.(\d{1,40}))?$/.exec(text) ?? [];
  if (whole2) {
    const amount = BigInt(whole2 + part.slice(0, 6).padEnd(6, "0")) + (part[6] >= "5" ? 1n : 0n);
    return sign ? -amount : amount;
  }
  return /^-?\d(\.\d+)?[eE][+-]?\d{1,2}$/.test(text) && Math.abs(Number(text)) < 1e15 ? units(Number(text).toFixed(6)) : null;
}
const money = (amount) => (Number(amount) / 1e6).toString();
const size = (amount) => amount < 0n ? -amount : amount;
async function run(settings, say = () => {
}, showAnswers = false) {
  const { url, method, headers, body, amount, timeout, settle } = settings;
  const first = pick(body, amount), second = another(first);
  const told = ({ status, text, said = text && quote(text), why }) => (status ? "HTTP " + status + "." : why) + (showAnswers && said ? " It said: " + said : "");
  const owners = /* @__PURE__ */ new Map(), letters = (text) => text.toLowerCase().replace(/[^a-z0-9]/g, ""), plain2 = ({ status, receipt }) => ({ status, receipt });
  let useless = "";
  async function pay(key, value = first) {
    const inBody = settings.key.startsWith("body.");
    const filled = place(body, amount, value), sent = JSON.stringify(inBody ? place(filled, settings.key.slice(5), key) : filled);
    const { status, text, json, why } = await call(url, {
      method,
      body: sent,
      headers: { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(sent), ...headers, ...!inBody && { [settings.key]: key } }
    }, timeout);
    const found = pick(json, settings.receipt), receipt = typeof found === "string" && found && found.length <= 1e3 ? found : null;
    if (receipt !== null) {
      const [sent2, got] = [letters(key), letters(receipt)];
      if (got.includes(sent2) || got.length >= 8 && sent2.includes(got)) useless ||= "At " + settings.receipt + " is the key it was sent. Choose the number of the payment.";
      if (!owners.has(receipt)) owners.set(receipt, { key, number: owners.size + 1 });
      if (owners.get(receipt).key !== key) useless ||= "Two keys got the same receipt number. Choose one that’s different for each payment.";
    }
    return { status, why, said: showAnswers && text ? quote(text) : "", receipt: receipt === null ? null : owners.get(receipt).number };
  }
  async function look() {
    const answer = await call(settings.balance.url, { headers }, timeout), value = units(pick(answer.json, settings.balance.at));
    if (answer.status !== 200 || value === null) throw new Stop("There’s no amount at " + settings.balance.at + " in the balance. " + told(answer));
    return value;
  }
  let resting;
  async function settled() {
    const start = Date.now();
    let value = await look(), since = Date.now();
    while (Date.now() - since < settle * 1e3) {
      if (Date.now() - start > settle * 1e4) throw new Stop("The balance doesn’t stop moving. Use an account nobody else is using.");
      await new Promise((done) => setTimeout(done, Math.min(250, settle * 250)));
      const now = await look();
      if (now !== value) [value, since] = [now, Date.now()];
    }
    const gone = size(value - resting);
    resting = value;
    return gone;
  }
  if (settings.balance) resting = await look();
  const control = [], costs = [];
  for (let i = 0; i < 2; i++) {
    const reply = await pay(randomUUID());
    control.push(reply);
    if (read(reply) !== "receipt") {
      throw new Stop(reply.status >= 200 && reply.status < 300 ? "It said yes, but there’s no receipt number at " + settings.receipt + " in the answer. " + told(reply) : "A plain payment got no receipt. " + (read(reply) === "no" || /ECONNREFUSED|ENOTFOUND/.test(reply.why) ? "" : "It may have paid anyway. ") + told(reply));
    }
    if (useless) throw new Stop(useless);
    if (settings.balance) costs.push(await settled());
    if (costs[i] === 0n) throw new Stop("A payment went through and the balance didn’t change in " + settle + " seconds. Use the balance of the account that pays. If it’s slow, set settle higher.");
  }
  const [each] = costs;
  if (each !== costs[1]) throw new Stop("The first two payments moved the balance by " + money(each) + " and " + money(costs[1]) + ". They have to be the same to count the others.");
  say("✓", "Two payments of " + first + " with two keys", "Two receipts" + (each ? ", and the balance moved by " + money(each) + " each time" : "") + ". So these checks can tell payments apart.");
  const count = (gone) => gone >= 2n * each ? 2 : { [each]: 1, 0: 0 }[gone] ?? null;
  async function afterwards(key, value) {
    const reply = await pay(key, value);
    if (read(reply) !== "busy") return [reply];
    await new Promise((done) => setTimeout(done, 500));
    return [reply, await pay(key, value)];
  }
  const sends = {
    again: async (key) => [await pay(key), ...await afterwards(key)],
    race: async (key) => [...await Promise.all(Array.from({ length: TAPS }, () => pay(key))), ...await afterwards(key)],
    edit: async (key) => [await pay(key), ...await afterwards(key, second)]
  };
  const counted = settings.balance ? "money" : "receipts", checks = [];
  let stopped = "";
  for (const check of Object.keys(CHECKS)) {
    const rounds = [];
    let trouble = stopped, proof;
    try {
      for (let i = 0; i < (check === "race" ? ROUNDS : 1) && !stopped; i++) {
        const round2 = { replies: await sends[check](randomUUID()), moved: null };
        rounds.push(round2);
        if (useless) throw new Stop(useless);
        if (!settings.balance) continue;
        const gone = await settled();
        round2.moved = count(gone);
        if (!round2.moved) trouble = stopped = gone === 0n ? "There’s a receipt, but no money moved in " + settle + " seconds. If your balance is slow, set settle higher." : "The balance moved by " + money(gone) + ", and one payment is " + money(each) + ".";
      }
      if (check === "edit" && !stopped) {
        proof = await pay(randomUUID(), second);
        if (useless) throw new Stop(useless);
        if (read(proof) !== "receipt") trouble = "With a new key, " + second + " didn’t work either. " + told(proof);
        else if (settings.balance) {
          const cost = await settled();
          if (cost <= each || cost > 2n * each) trouble = "With a new key, " + second + " moved the balance by " + money(cost) + ". That doesn’t fit " + money(each) + " for " + first + ".";
        }
      }
    } catch (error) {
      if (!(error instanceof Stop)) throw error;
      trouble = stopped = error.message;
    }
    checks.push({ check, rounds, trouble, proof });
  }
  for (const entry of checks) {
    const { check, rounds, trouble, proof } = entry;
    const each2 = rounds.map(({ replies: replies2, moved }) => judge(check, replies2, moved));
    let letter = worst(trouble || !each2.length ? [...each2, "b"] : each2);
    if (useless && letter !== "t") letter = "b";
    const { replies } = rounds[each2.indexOf(letter)] ?? rounds.at(-1) ?? { replies: [] }, find = (...kinds) => replies.find((reply) => kinds.includes(read(reply)));
    const unclear = find("unclear") ?? find("broke", "no") ?? (check === "edit" ? replies.at(-1) : void 0);
    const says = letter !== "b" ? SAYS[counted][check][letter] ?? SAYS.receipts[check][letter] : "Can’t tell. " + (useless || trouble || (unclear ? told(unclear) : "None of them got a receipt while the others were waiting."));
    const fix = FIXES[check][letter];
    say(
      { k: "✓", b: "?" }[letter] ?? "✕",
      CHECKS[check].name,
      says,
      "td".includes(letter) && trouble,
      letter !== "k" && replies.length && "Answers: " + replies.map((reply) => reply.status || "none").join(" "),
      !"kb".includes(letter) && showAnswers && unclear && told(unclear),
      fix && "Fix: " + fix
    );
    Object.assign(entry, { letter, says, fix, trouble: trouble || void 0, rounds: rounds.map(({ replies: replies2, moved }) => ({ moved, replies: replies2.map(plain2) })), proof: proof && plain2(proof) });
  }
  const result = checks.map((check) => check.letter).join("");
  const sure = Object.values(CHECKS).every((check, i) => check[counted].includes(result[i]));
  return { result, counted, ...sure && { link: SITE + counted + "." + result }, control: control.map(plain2), checks };
}
const fill = (headers) => Object.fromEntries(Object.entries(headers).map(([name, text]) => [name, text.replace(/\$\{(\w+)\}/g, (_, variable) => {
  if (!process.env[variable]) throw new Stop("Set " + variable + " in your environment first. The header " + name + " uses it.");
  const value = process.env[variable].trim();
  if (/[^\x20-\x7e]/.test(value)) throw new Stop(variable + " has a character that can’t go in a header.");
  return value;
})]));
async function main(args) {
  const flags = ["--json", "--show-answers", "--test-server", "--sample", "--help"], file = args.find((arg) => !arg.startsWith("--"));
  const unknown = args.find((arg) => arg.startsWith("--") ? !flags.includes(arg) : arg !== file);
  if (unknown) throw new Stop("What’s " + quote(unknown, 60) + "? Try --help.");
  if (args.includes("--sample")) return console.log(JSON.stringify(SAMPLE, null, 2));
  if (args.includes("--help") || !file) {
    console.log(HELP);
    if (!file && !args.includes("--help")) process.exitCode = 2;
    return;
  }
  if (!JSON.rawJSON) throw new Stop("You need Node 22 or newer.");
  let settings;
  try {
    if (statSync(file).size > LONGEST) throw Error("The settings file is over 256 KB.");
    const bytes = readFileSync(file), start = bytes.toString("hex", 0, 2);
    settings = readSettings(readJson(new TextDecoder({ fffe: "utf-16le", feff: "utf-16be" }[start] ?? "utf-8").decode(bytes)));
  } catch (error) {
    throw new Stop(error instanceof SyntaxError ? quote(file) + " isn’t valid JSON." : error.code === "ENOENT" ? "There’s no file called " + quote(file) + "." : error.message);
  }
  settings.headers = fill(settings.headers);
  const away = [settings.url, settings.balance?.url].find((url) => url && !isHere(url));
  if (away && !args.includes("--test-server")) {
    throw new Stop(new URL(away).host + " isn’t on this computer. This sends real requests to pay. If it’s a test system where no real money can move, add --test-server.");
  }
  const json = args.includes("--json"), count = 2 + 3 + ROUNDS * (TAPS + 2) + 4;
  if (!json) console.log("Sending up to " + count + " requests to pay " + pick(settings.body, settings.amount) + " or twice that to " + new URL(settings.url).host + ". Use an account nobody else is using.\n");
  const report = await run(settings, json ? void 0 : (mark, name, ...lines) => console.log(mark + " " + name + lines.filter(Boolean).map((line) => "\n  " + line).join("") + "\n"), args.includes("--show-answers"));
  if (json) console.log(JSON.stringify(report, null, 2));
  else {
    if (report.result[1] === "k") console.log("Five at once is a race. Passing " + ROUNDS + " rounds makes a double payment unlikely, not impossible.");
    if (!settings.balance) console.log("It compared receipt numbers and didn’t see the money. Add a balance to your settings to count it.");
    else console.log("It waited until the balance had been still for " + settings.settle + " seconds. A payment later than that doesn’t show, or shows in the next check.");
    if (/[^k]/.test(report.result) && !args.includes("--show-answers")) console.log("Add --show-answers to see what the API said.");
    if (report.link) console.log("Share it: " + report.link + "\nThe link only says how each check went.");
  }
  if (report.result !== "kkk") process.exitCode = /[^kb]/.test(report.result) ? 1 : 2;
}
try {
  await main(process.argv.slice(2));
} catch (error) {
  if (!(error instanceof Stop)) throw error;
  if (process.argv.includes("--json")) console.log(JSON.stringify({ error: error.message }));
  else console.error(error.message);
  process.exitCode = 2;
}
export {
  run
};
