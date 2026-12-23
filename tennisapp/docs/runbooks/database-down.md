# The database is down

**What it means.** People see "Something went wrong on our side". What they saved on their phone waits
there and goes when it can. No messages go out and no jobs run.

**Look here**

1. Open `/api/status` on the live address. `"database": "ok"` means it is up again.
2. The Supabase status page, then the project's own page. Is it paused, out of space, or restoring?
3. Supabase, Database, Query performance and connections. Is something holding everything up?

**Do this**

| What you see | Do |
| --- | --- |
| Supabase says it is having trouble | Wait. Nothing here helps, and a deployment makes it slower. |
| The project is paused | Restore it from the project's page. |
| Out of space or read only | Make the disk bigger first, then find what grew. |
| Too many connections | Check `DATABASE_URL` uses the transaction pooler, port 6543. |
| One statement running for minutes | `select pid, now() - query_start as for, left(query, 80) from pg_stat_activity where state <> 'idle' order by 2 desc;` then `select pg_cancel_backend(PID);` |
| Rows are gone or wrong | Stop. Turn off Cron Jobs in Vercel, write down the time it happened, and restore to just before it from Supabase, Database, Backups. |

**Afterwards** the clock catches up by itself. After a restore, anything since that moment is lost:
turn Cron Jobs back on, then call the people with a match in the next day.
