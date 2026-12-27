// Never let a local demo overwrite the signed-in app or its outstanding requests.
const prefix = import.meta.env.MODE === 'demo' ? 'harbour.' : '';
export const accessKey = prefix + 'accessToken';
export const refreshKey = prefix + 'refreshToken';
export const ownerKey = prefix + 'sessionUser';
export const journalKey = prefix + 'unansweredTransfers';
