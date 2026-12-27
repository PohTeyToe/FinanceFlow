import './demo.css';
import { takeLoss } from './loss';
import axios, { AxiosError, type AxiosAdapter } from 'axios';
import api from '../services/api';
import { accessKey, journalKey, ownerKey, refreshKey } from '../services/storageKeys';
import { TransactionStatus, type Account, type TransactionType, type User } from '../types';
import { find, move, Rejection, validAmount, type Books } from './ledger';
import { analytics } from './reports';
import seed from './seed.json';

const store = 'harbour.bank.v1';
const day = 86400000;
interface Person extends Books { user: User }
type Bank = Record<string, Person>;

function seedBank(): Bank {
  const user = { ...seed.user, createdAt: '2026-09-01T00:00:00Z' };
  const last = Math.max(...seed.transactions.map(t => Date.parse(t.createdAt)));
  const shift = Math.floor((Date.now() - last) / day) * day;
  return {
    [user.id]: {
      user, accounts: seed.accounts as Account[], decisions: {},
      transactions: seed.transactions.map(t => {
        const at = new Date(Date.parse(t.createdAt) + shift).toISOString();
        return { ...t, transactionType: t.transactionType as TransactionType, status: TransactionStatus.COMPLETED,
          currency: 'USD', createdAt: at, updatedAt: at };
      }).reverse(),
    },
  };
}

const token = (user: User) => 'fiction-' + user.id;
function reset() {
  const user = seed.user as User;
  localStorage.removeItem(journalKey);
  for (const key of Object.keys(localStorage)) {
    if (key.startsWith(journalKey + '.unreadable.')) localStorage.removeItem(key);
  }
  localStorage.setItem(store, JSON.stringify(seedBank()));
  localStorage.setItem(accessKey, token(user));
  localStorage.setItem(refreshKey, token(user));
  localStorage.setItem(ownerKey, user.id);
}

export function startOver() {
  reset();
  window.location.hash = '/dashboard';
  window.location.reload();
}

let missedCheck = '';

function respond(bank: Bank, url: URL, method: string, authorization: string, raw: string, key: string) {
  const [area, id, sub] = url.pathname.replace(/^\/api\//, '/').slice(1).split('/');
  const query = url.searchParams;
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
      bank[user.id] = { user, accounts: [], transactions: [], decisions: {} };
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
      if (!id) return accounts;
      const account = find(person, id);
      return sub === 'balance' ? { balance: account.balance, currency: 'USD' } : account;
    }
    if (method === 'delete') {
      if (find(person, id).balance !== 0) throw new Rejection(400, 'Cannot deactivate account with non-zero balance');
      person.accounts = accounts.filter(a => a.id !== id);
      return null;
    }
    const { accountName, accountType, initialDeposit = 0 } = data;
    if (accountName?.length > 100 || !validAmount(initialDeposit)) throw new Rejection(400, 'Invalid account details');
    if (method === 'put') return Object.assign(find(person, id), { accountName });
    const prefix = { CHECKING: 'CHK', SAVINGS: 'SAV', CREDIT: 'CRD' }[accountType as Account['accountType']];
    if (!prefix) throw new Rejection(400, 'Invalid account type');
    const account = { createdAt: new Date().toISOString(), id: crypto.randomUUID(), accountName, accountType, balance: initialDeposit,
      accountNumber: prefix + '-DEMO-' + crypto.randomUUID().slice(0, 6).toUpperCase() };
    accounts.push(account);
    return account;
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
  // Reload on every request so a check from another tab sees the same decision.
  // No await between reading the books and committing both legs and their receipt.
  const bank: Bank = JSON.parse(localStorage.getItem(store)!);
  let status = config.method === 'delete' ? 204 : config.method === 'post' &&
    /^\/(transactions\/|accounts$|auth\/register)/.test(url.pathname) ? 201 : 200;
  let data;
  try {
    data = respond(bank, url, config.method!, String(config.headers.Authorization), config.data, key);
  } catch (error) {
    if (!(error instanceof Rejection)) throw error;
    status = error.status;
    data = { message: error.message, ...(error.refused && { outcome: 'REFUSED' }) };
  }
  if (config.method !== 'get') localStorage.setItem(store, JSON.stringify(bank));
  // Drop the response *after* committing, and let the immediate automatic check miss too.
  if (lost) missedCheck = key;
  await wait(transfer ? 1150 : 90);
  if (lost || !navigator.onLine) throw offline();
  const response = { data, status, config, headers: {}, statusText: '' };
  if (status >= 400) throw new AxiosError(String(status), AxiosError.ERR_BAD_REQUEST, config, null, response);
  return response;
};

export function install() {
  if (!localStorage.getItem(store)) reset();
  api.defaults.adapter = adapter;
  axios.defaults.adapter = adapter; // Refresh uses standalone axios.
}
