// Never let a local demo overwrite the signed-in app or its outstanding requests.
const prefix = import.meta.env.MODE === 'demo' ? 'harbour.' : '';
export const accessKey = prefix + 'accessToken';
export const refreshKey = prefix + 'refreshToken';
export const ownerKey = prefix + 'sessionUser';
export const journalKey = prefix + 'unansweredTransfers';
export const themeKey = prefix + 'themeMode';

export type SessionStore = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
let alternate: SessionStore | undefined;
export const storage = () => alternate ?? window.localStorage;
export function bindSessionStore(store: SessionStore) { alternate = store; }
