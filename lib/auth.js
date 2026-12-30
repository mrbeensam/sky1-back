import { createHash, createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

const digest = v => createHash('sha256').update(String(v)).digest();
const same = (a, b) => timingSafeEqual(digest(a), digest(b));
const HOURS = 8;

export const hashPassword = (password, salt = randomBytes(16).toString('hex')) => `${salt}:${scryptSync(String(password), salt, 32).toString('hex')}`;
const matches = (password, stored) => same(hashPassword(password, stored.split(':')[0]), stored);

/** Staff accounts live in the database with scrypt hashes. While there are none, "admin" + STAFF_PASSWORD signs in. */
export function staffAuth(store, password, secret) {
  const key = secret || password || randomBytes(32).toString('hex');
  const users = async () => {
    const list = await store.users();
    return list.length || !password ? list : [{ username: 'admin', email: '', role: 'admin', hash: `env:${digest(password).toString('hex')}`, env: true }];
  };
  const find = async id => (await users()).find(u => [u.username, u.email].some(v => v && v.toLowerCase() === String(id ?? '').trim().toLowerCase()));
  // The password hash is part of the signature, so changing a password ends old sessions and reset links
  const sign = (kind, user, exp) => createHmac('sha256', key).update(`${kind}|${user.username}|${user.hash}|${exp}`).digest('hex');
  const make = (kind, user, ms) => { const exp = Date.now() + ms; return `${Buffer.from(user.username).toString('base64url')}.${exp}.${sign(kind, user, exp)}`; };
  const read = async (kind, token) => {
    const [name, exp, mac] = String(token ?? '').replace(/^Bearer /, '').split('.');
    if (!mac || !(Number(exp) > Date.now())) return null;
    const user = await find(Buffer.from(name, 'base64url').toString());
    return user && same(mac, sign(kind, user, exp)) ? user : null;
  };
  return {
    find,
    login: async (id, given) => {
      const user = await find(id);
      const ok = user && (user.env ? same(given, password) : matches(given, user.hash));
      return ok ? { user, token: make('session', user, HOURS * 3600_000) } : null;
    },
    check: header => read('session', header),
    resetToken: user => make('reset', user, 30 * 60_000),
    reset: async (token, next) => {
      const user = await read('reset', token);
      if (!user || user.env) return false;
      await store.saveUser({ ...user, hash: hashPassword(next) });
      return true;
    },
  };
}
