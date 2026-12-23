# Messages aren't arriving

**What it means.** A text, notification or email was tried four times in about 36 minutes, or was
refused, and no other way to reach the person was left. They may not know about a match.

**Look here**

1. Operator's pages, Today, Messages that didn't arrive. One person, or many?
2. By kind, last day: `select channel, state, error, count(*) from notification_delivery where created_at > now() - interval '1 day' group by 1, 2, 3 order by 4 desc;`
3. The provider's own status page and log: Twilio for texts, Resend for email.

**Do this**

| What you see | Do |
| --- | --- |
| One person | Open them, then open their contact details, and call if a match is within a day. |
| Every text fails | Check Twilio for an empty balance, a blocked number or a stopped registration. Notifications and email carry on. |
| Every email fails | Check that the sending domain is still verified in Resend. Sign-in codes may be sent the same way, so check you can sign in. |
| "abandoned" | The server stopped while sending. A few are normal after a deployment. |
| Many stay `queued` | The clock has stopped. Follow [clock-stopped.md](clock-stopped.md). |

Failed messages aren't sent again by themselves, because an old "still on for tonight?" is worse than none.
