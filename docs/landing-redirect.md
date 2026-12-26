# Where financeflow-landing.vercel.app goes

https://financeflow-landing.vercel.app used to serve the React app in `frontend/`.
Since December 25, 2026 every path there answers with a temporary redirect (307) to
the [guard demo](https://financeflow-guard.vercel.app/). The app's hosted services
no longer start, so nobody could sign in, and links to that address are already out
in the world.

The rule is the `redirects` block in [`frontend/vercel.json`](../frontend/vercel.json).
Vercel applies it before it looks for files, so old deep links such as `/login` and
`/dashboard` follow it too.

## Undo it

Bring the hosted services back first, or visitors land on a sign-in page that fails.
Then either:

- Delete the `redirects` block, and run `vercel deploy --prod` in `frontend/` with the
  folder linked to the `financeflow-landing` project.
- Or put the previous build back as it was, without a new build:
  `vercel promote https://financeflow-landing-ol14zys5m-abdallah-safis-projects-bae5f9c3.vercel.app`

Browsers don't store the redirect, so the change shows on the next visit.
