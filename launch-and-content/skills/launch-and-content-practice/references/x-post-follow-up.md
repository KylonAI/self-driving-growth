# X post follow-up

What happens after a launch goes out on X, the same way every time.

## Trigger

A launch with platform X, a Post time, a posting account listed in `POSTERS`, and status Ready to post. The Automation runs every 10 minutes and picks launches whose Post time falls before the next run, plus any it is still working on. Setting the status to Ready to post is the approval: the CTA reply below is sent without another card. The record is read again right before the reply; a launch moved back from Ready to post gets no reply.

## Steps

1. Find the post. If the record already has a post link, that post is used. Otherwise it reads the posting account's own posts from 15 minutes before Post time and takes the one closest to it that no other launch has claimed and that is recognisably this launch: it carries one of the launch's link paths (CTA or landing page) or starts with the first words of its hook. A launch with neither waits for a person to add the post link. If nothing appears within 25 minutes after Post time, it posts one card in the launch's thread saying so and stops; adding the post link to the record restarts it.
2. Three minutes after the post, one reply from the posting account: the record's CTA text and link, or the CTA text plus the landing page when the CTA has no link. Links to the team's own domains get `utm_source=x`, `utm_medium=reply`, `utm_campaign=<title slug>` and `utm_content=<account>-<slug>`, unless a person already tagged them. X counts every link as 23 characters; over 280 the reply is not sent and the card says why. Before sending it checks the conversation; any reply of the account's own under the post counts as done. If X refuses the reply it is tried up to three times; if the request times out or X returns a server error, it is never sent again (it may have gone out) and the card asks a person to check.
3. Write back the post link, the time it went out and status Posted (only fields that are empty or different).
4. One result card in the launch's thread: the post and the reply (or why there is none).

## Safety

- Each key is checked against its account (`/2/users/me`) before use, so a key copied from another account never posts.
- Every effect is recorded in state as it happens and the run holds a short lease, so overlapping or repeated runs do not reply twice.
- No likes and no reposts. X's automation rules say you may not like posts in an automated manner, and X's authenticity policy counts operating several accounts that engage with the same post as inflating it. Teammates like, repost and reply by hand, from their own accounts.

## Needs

An X API key with write access per posting account (OAuth 1.0a user context: API key and secret, access token and secret), attached to the Automation through a Connection under the `envPrefix` you set.
