// Creates or updates a staff account:  node create-admin.js <username> <email> [admin|staff]
import './lib/env.js';
import { createInterface } from 'node:readline/promises';
import { hashPassword } from './lib/auth.js';
import { fileStore, supabaseStore } from './lib/store.js';

const [username, email, role = 'staff'] = process.argv.slice(2);
if (!username || !email || !['admin', 'staff'].includes(role)) {
  console.error('Usage: node create-admin.js <username> <email> [admin|staff]');
  process.exit(1);
}
const rl = createInterface({ input: process.stdin, output: process.stdout });
const password = await rl.question('Password (10 characters or more): ');
rl.close();
if (password.length < 10) { console.error('Too short.'); process.exit(1); }
const { SUPABASE_URL: url, SUPABASE_SERVICE_KEY: key, DATA_FILE } = process.env;
const store = url && key ? supabaseStore(url, key) : fileStore(DATA_FILE || 'data/bookings.json');
await store.saveUser({ username, email, role, hash: hashPassword(password) });
console.log(`Saved ${role} account "${username}".`);
