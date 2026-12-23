# Change a secret

**What it means.** A key was seen by someone it shouldn't have been, someone with access left, or it is
a year old. If it was seen, do it now. Never paste a key into a chat, an issue or a commit.

**Look here.** Vercel, the project, Settings, Environment Variables. `.env.example` says what each one is for.

**Do this**

1. Make the new key with the provider. Leave the old one working for now.
2. Set it in Vercel, for Production only, and in your own `.env`.
3. Deploy again. A new value does nothing until then.
4. Check it with the table below.
5. Turn off the old key with the provider. Then check again.

| Secret | How to check | Good to know |
| --- | --- | --- |
| `DATABASE_URL` | `/api/status` says the database is ok | Changing the password cuts off the old one at once. Do steps 1 to 3 without a break. |
| The Supabase secret key | The job `remove_sign_ins` isn't in Failed jobs | |
| `CRON_SECRET` | New rows in `job_run` within two minutes | At least 16 characters: `openssl rand -hex 32` |
| Twilio key and secret | Send yourself a match text | Use an API key, never the account's own token. |
| `RESEND_API_KEY` | The next 8 am message arrives | If Supabase sends sign-in codes with it, change it there too. |
| `VAPID_PRIVATE_KEY` | Turn notifications on again on your phone | Change it only if it was seen. Every phone is disconnected and has to turn notifications on again. |
| Listening keys | Say something to Rally with hosted listening on | |

**If the database address was seen,** also look for reads you don't recognize in Supabase, Logs, and
get legal advice about whether you have to tell people.
