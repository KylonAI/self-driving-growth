# X post follow-up

What happens after a launch goes out on X, the same way every time.

## Trigger

A launch with platform X, a Post time, a posting account listed in `POSTERS`, and status Ready to post (or Posted). The Automation runs every 10 minutes and picks launches whose Post time falls before the next run, plus any it is still working on. Setting the status to Ready to post is the approval: the CTA reply below is sent without another card.

## Steps

1. Find the post. If the record already has a post link, that post is used. Otherwise it reads the posting account's own posts from 15 minutes before Post time and takes the one closest to it that no other launch has claimed. If nothing appears within 25 minutes after Post time, it posts one card in the launch's thread saying so and stops; adding the post link to the record restarts it.
2. Optional reposts from the accounts in `REPOSTERS` (empty by default). Each account is tried at most three times.
3. Three minutes after the post, one reply from the posting account: the record's CTA text and link, or the CTA text plus the landing page when the CTA has no link. Links to the team's own domains get `utm_source=x`, `utm_medium=reply`, `utm_campaign=<title slug>` and `utm_content=<account>-<slug>`, unless a person already tagged them. X counts every link as 23 characters; over 280 the reply is not sent and the card says why. Before sending it checks the account's replies in the conversation; one that already carries the team's link counts as done.
4. Write back the post link, the time it went out and status Posted (only fields that are empty or different).
5. One result card in the launch's thread: the post, the reply (or why there is none) and reposts.

## Safety

- Each key is checked against its account (`/2/users/me`) before use, so a key copied from another account never posts.
- Every effect is recorded in state as it happens and the run holds a short lease, so overlapping or repeated runs do not reply twice.
- No likes: X's automation rules say you may not like posts in an automated manner. Ask teammates to like and reply by hand; replies and quotes from real people do more for reach than likes anyway.

## Needs

An X API key with write access per posting account (OAuth 1.0a user context: API key and secret, access token and secret), attached to the Automation through a Connection under the `envPrefix` you set.
