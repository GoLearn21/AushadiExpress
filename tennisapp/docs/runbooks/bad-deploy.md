# A deployment broke something

**What it means.** It worked before the last deployment and doesn't now. Go back first, and find out why later.

**Look here**

1. `/api/status` shows the build that is live, and Vercel, Deployments shows when it went out.
2. Errors from phones, by build: `select build, screen, message, count(*) from client_error where at > now() - interval '1 hour' group by 1, 2, 3 order by 4 desc;`

**Do this**

1. In Vercel, Deployments, choose the last one that worked, then Instant Rollback. It takes seconds.
2. Open `/api/status` and check the build changed. Sign in and open a match.
3. Vercel stops putting new deployments live after a rollback. When the fix is ready, promote it by hand.

**If a number was changed and not the code,** don't roll back the deployment. Go to the Operator's
pages, Settings, and put the earlier version back. It takes effect within 15 seconds.

**If the database was changed too:** a rollback doesn't undo that. The earlier build has to work with
the new database, so changes only ever add. If one didn't, write the change that puts it right and
run `npm run migrate`. Never edit a change that has already been run.
