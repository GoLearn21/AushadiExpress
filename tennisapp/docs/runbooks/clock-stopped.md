# The clock has stopped

**What it means.** Nothing timed is running: no reminders, no Offers, no messages going out. The app
still opens and people can still answer. The watcher at `HEARTBEAT_URL` tells you, because a stopped
clock can't. It also goes quiet when one job fails every minute, so check that first.

**Look here**

1. Operator's pages, Today, Failed jobs. "The clock has stopped" means no job has run for ten minutes. Any other job there: follow [job-failed.md](job-failed.md).
2. Vercel, the project, Settings, Cron Jobs. There is one, `/api/v1/clock/tick`, every minute.
3. Its logs. 401 means the secret is wrong. 504 means it ran out of time. Nothing at all means it isn't being called.

**Do this**

| What you see | Do |
| --- | --- |
| Cron Jobs is off or empty | Turn it on, or deploy again. Only the production deployment has it. |
| 401 | `CRON_SECRET` in Vercel is missing or shorter than 16 characters. Set it, then deploy again. |
| 500 | Follow [database-down.md](database-down.md). |
| 504 every time | One town's jobs take too long. Find the slowest: `select job, market_id, max(finished_at - as_of) from job_run where as_of > now() - interval '1 day' group by 1, 2 order by 3 desc;` |

To run it once by hand, choose Run next to it in Cron Jobs.

**Afterwards** it catches up by itself. Jobs look at what is due, not at what they missed, and nothing is
sent twice. Matches nobody could confirm in time are released, so look at tomorrow's and call people if you must.
