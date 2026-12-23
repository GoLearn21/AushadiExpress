# A job failed

**What it means.** One timed job stopped with an error in one town. Nothing it started was kept, and
no other job or town was affected. It tries again: jobs that run every minute in a minute, daily jobs
every minute until they work once that day. You hear about the same job at most once an hour.

**Look here**

1. Operator's pages, Today, Failed jobs. If it is gone, it has worked since. Stop here.
2. Vercel, the project, Logs. Search for the job's name to see the whole error.
3. Every run, newest first: `select as_of, finished_at, changed, error from job_run where job = 'NAME' order by as_of desc limit 20;`

**Do this**

| What you see | Do |
| --- | --- |
| "Never finished" | The minute ran out. If the same job shows this often, it has too much to do in one go. Fix the job. |
| A timeout or a lost connection | Follow [database-down.md](database-down.md). |
| It began with the last deployment | Follow [bad-deploy.md](bad-deploy.md). |
| The same error every minute | One row is upsetting it. Find the row from the error, and fix the code before the row. |

**While it fails:** `confirm_release` and `confirm_reminder` matter most, because people are waiting to hear
whether they are playing tomorrow. If either has failed for an hour, call the people on tomorrow's matches.
