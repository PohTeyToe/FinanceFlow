export const accessKey = 'accessToken';
export const refreshKey = 'refreshToken';
export const ownerKey = 'sessionUser';
export const journalKey = 'unansweredTransfers';
export const themeKey = 'themeMode';

export type SessionStore = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
let alternate: SessionStore | undefined;
let prefix = '';
export const storage = () => alternate ?? localStorage;
export const storageEventKey = (key: string) => prefix + key;
export function bindSessionStore(store: SessionStore, namespace: string) {
  alternate = store;
  prefix = namespace;
}
