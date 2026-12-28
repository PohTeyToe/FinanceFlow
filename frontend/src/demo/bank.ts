import './demo.css';
import { showExample, takeLoss } from './loss';
import { takeWire } from './wire';
import axios, { AxiosError, type AxiosAdapter } from 'axios';
import api from '../services/api';
import { changeBank, checkGeneration, openBank, token, type Bank } from './store';
import type { Account } from '../types';
import { find, move, Rejection, validAmount } from './ledger';
import { analytics } from './reports';

let missedCheck = '';
let lateCheck = '';

// Keep previously saved sample accounts readable too.
const suffixes: Record<string, string> = { 'CHK-SEED-0001': '4821', 'SAV-SEED-0001': '3764', 'CRD-SEED-0001': '9052' };
function displayAccount(account: Account) {
  const suffix = suffixes[account.accountNumber] ?? account.accountNumber.slice(-4);
  return { ...account, accountNumber: '•• ' + suffix };
}

function respond(bank: Bank, url: URL, method: string, authorization: string, raw: string, key: string) {
  const [area, id, sub] = url.pathname.replace(/^\/api\//, '/').slice(1).split('/');
  const query = url.searchParams;
  const filter = query.get('accountId');
  if (filter) query.set('accountId', filter.toLowerCase());
  const data = JSON.parse(raw || '{}');
  const people = Object.values(bank);
  const person = people.find(p => 'Bearer ' + token(p.user) === authorization);
  if (area === 'auth' && method === 'post') {
    if (id === 'logout') return null;
    const match = people.find(p => p.user.email.toLowerCase() === data.email?.toLowerCase());
    let user = id === 'refresh' ? people.find(p => token(p.user) === data.refreshToken)?.user : match?.user;
    if (id === 'register') {
      if (match) throw new Rejection(409, 'Email is already registered');
      const { firstName, lastName, email } = data;
      if (!firstName?.trim() || !lastName?.trim() || !email?.includes('@')) throw new Rejection(400, 'Invalid registration');
      user = { id: crypto.randomUUID(), email, firstName, lastName, createdAt: new Date().toISOString() };
      bank[user.id] = { user, accounts: [], transactions: [], decisions: {}, closed: [] };
    }
    // All fictional profiles use the displayed sample password. Never save a password.
    if (!user || (id === 'login' && data.password !== 'password123')) throw new Rejection(401, 'Invalid email or password');
    return { user, accessToken: token(user), refreshToken: token(user), expiresIn: 900, tokenType: 'Bearer' };
  }
  if (!person) throw new Rejection(401, 'Sign in to continue');
  const { accounts, transactions } = person;
  if (area === 'auth' && id === 'me') return person.user;
  if (area === 'accounts') {
    if (method === 'get') {
      if (!id) return accounts.map(displayAccount);
      const account = find(person, id);
      return sub === 'balance' ? { balance: account.balance, currency: 'USD' } : displayAccount(account);
    }
    if (method === 'delete') {
      if (find(person, id).balance !== 0) throw new Rejection(400, 'Cannot deactivate account with non-zero balance');
      person.closed.push(id.toLowerCase());
      person.accounts = accounts.filter(a => a.id !== id.toLowerCase());
      return null;
    }
    const { accountName, accountType, initialDeposit = 0 } = data;
    if (accountName?.length > 100 || !validAmount(initialDeposit)) throw new Rejection(400, 'Invalid account details');
    if (method === 'put') return displayAccount(Object.assign(find(person, id), { accountName }));
    if (!['CHECKING', 'SAVINGS', 'CREDIT'].includes(accountType)) throw new Rejection(400, 'Invalid account type');
    const account = { createdAt: new Date().toISOString(), id: crypto.randomUUID(), accountName, accountType, balance: initialDeposit,
      accountNumber: String(crypto.getRandomValues(new Uint32Array(1))[0] % 10000).padStart(4, '0') };
    accounts.push(account);
    return displayAccount(account);
  }
  if (area === 'transactions') {
    if (method === 'post') return move(person, id, data, key);
    const account = query.get('accountId');
    if (account) find(person, account);
    const list = transactions.filter(t => accounts.some(a => a.id === t.accountId) &&
      (!account || account === t.accountId) && (!query.get('category') || t.category === query.get('category')) &&
      (!query.get('type') || t.transactionType === query.get('type')) &&
      t.createdAt.slice(0, 10) >= (query.get('startDate') || '') && t.createdAt.slice(0, 10) <= (query.get('endDate') || '9999'));
    if (id) {
      const row = list.find(t => t.id === id);
      if (!row) throw new Rejection(404, 'Transaction not found');
      return row;
    }
    const page = Number(query.get('page') || 0);
    const size = Number(query.get('size') || 20);
    const totalPages = Math.ceil(list.length / size);
    return { content: list.slice(page * size, (page + 1) * size), page, size,
      totalElements: list.length, totalPages, first: !page, last: page >= totalPages - 1 };
  }
  if (area === 'analytics') return analytics(person, id, query);
  throw new Rejection(404, 'Not found');
}

const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
export const adapter: AxiosAdapter = async config => {
  const url = new URL(config.url!, 'https://bank.invalid');
  const key = String(config.headers.get('Idempotency-Key') || '');
  const transfer = url.pathname === '/transactions/transfer';
  const lost = transfer && takeLoss();
  const offline = () => new AxiosError('Network Error', AxiosError.ERR_NETWORK, config);
  if (!navigator.onLine) throw offline();
  if (key && key === missedCheck && url.pathname === '/transactions/settle') {
    missedCheck = '';
    throw offline();
  }
  const delayed = key && key === lateCheck && url.pathname === '/transactions/settle';
  const wire = transfer ? takeWire(key) : undefined;
  await wire?.delivered;
  const mutation = config.method !== 'get' && !['/auth/login', '/auth/logout', '/auth/refresh'].includes(url.pathname);
  // Commit both legs or a durable refusal before simulating network latency.
  const { data, status } = await changeBank(mutation, bank => {
    const status = config.method === 'delete' ? 204 : config.method === 'post' &&
      /^\/(transactions\/|accounts$|auth\/register)/.test(url.pathname) ? 201 : 200;
    try {
      return { status, data: respond(bank, url, config.method!, String(config.headers.Authorization), config.data, key) };
    } catch (error) {
      if (!(error instanceof Rejection)) throw error;
      return { status: error.status, data: { message: error.message, ...(error.refused && { outcome: 'REFUSED' }) } };
    }
  });
  if (status < 400) wire?.posted();
  // Somebody left the harbour while the answer was lost: then it stays lost, and the app's own check gets a slow one.
  const late = !!wire && status < 400 && !(await wire.home);
  if (late) showExample({ key, phase: 'sailing' });
  // The checkbox on the Transfer page drops the first check too.
  if (lost) missedCheck = key;
  if (delayed) {
    lateCheck = '';
    showExample({ key, phase: 'fog' });
  }
  if (!wire || late) await wait(transfer ? 1150 : delayed ? 4500 : 90);
  if (late) lateCheck = key;
  checkGeneration();
  if (lost || late || !navigator.onLine) throw offline();
  const response = { data, status, config, headers: {}, statusText: '' };
  if (status >= 400) throw new AxiosError(String(status), AxiosError.ERR_BAD_REQUEST, config, null, response);
  return response;
};

export async function install() {
  await openBank();
  api.defaults.adapter = adapter;
  axios.defaults.adapter = adapter; // Refresh uses standalone axios.
}
