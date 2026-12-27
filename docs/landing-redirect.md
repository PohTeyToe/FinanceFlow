# What financeflow-landing.vercel.app shows

https://financeflow-landing.vercel.app serves the sample bank: the React app in `frontend/`
with made-up accounts that live in the visitor's browser (`npm run build:demo`). It calls no
server, so it keeps working while the hosted services are off.

[`frontend/vercel.json`](../frontend/vercel.json) builds it and sends old deep links such as
`/login` and `/dashboard` to the front page. To publish, run `vercel deploy --prod` in
`frontend/` with the folder linked to the `financeflow-landing` project.

From December 25 to 27, 2026 every path there redirected to the
[guard demo](https://financeflow-guard.vercel.app/), because the app needed hosted services
that no longer start.

## Undo it

- Go back to an earlier deployment with `vercel promote <deployment address>`;
  `vercel ls financeflow-landing` lists them.
- To serve the app with the real services again, start those first. Then set the build command
  to `npm run build` and the output directory to `dist`, and add the rewrites for `/api/` and
  `/index.html` from this file's history.

Browsers don't store the redirects, so a change shows on the next visit.
