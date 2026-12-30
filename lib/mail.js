/** Sends through Resend when a key is set. Otherwise the message is only printed, for local testing. */
export function mailer({ key, from, fetcher = fetch }) {
  return async ({ to, subject, text, replyTo }) => {
    if (!key || !from) {
      console.log(`[email not configured] to ${to}: ${subject}`);
      return false;
    }
    try {
      const res = await fetcher('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from, to, subject, text, reply_to: replyTo }),
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok) console.error(`Email to ${to} failed: ${res.status}`);
      return res.ok;
    } catch (e) {
      // A booking already saved must not be reported as failed because of email
      console.error('Email failed:', e.message);
      return false;
    }
  };
}
