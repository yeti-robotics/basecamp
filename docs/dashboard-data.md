# Dashboard data fetching

## Server ownership

- Resolve session, onboarding and authorization before returning protected UI or starting reads that require those permissions. Keep impersonation visible. Never infer access from a pending request.
- Keep the page responsible for navigation, permission checks and composition. Use named domain loaders in `apps/dashboard/lib` for the initial view. For example, `getMemberProgress` checks report access before the page starts `getPendingAbsenceRequests`. A successful empty list, denial and a service outage have different meanings. Preserve those differences where the UI needs them.
- Use `apiFetch('/api/...')` for authenticated server requests. It forwards the request cookie to the internal API and enforces `no-store`. Keep transport details out of pages. Keep shared API types in `packages/contracts`. Use the default string timestamps in the dashboard and `Date` for the same fields before Nest serializes them. Import types with `import type` so server validation stays out of browser bundles. React `cache` can share a read during a render. Never keep member data in a module singleton. Session retries need their original abort signal. Display authentication uses a separate cookie and transport in `display-auth.ts`.
- Start independent work together after each guard. Await slow sections inside local Suspense boundaries. Preserve meaningful headings, anchors, retry controls and partial results. Key paginated boundaries by the normalized URL selection. Avoid fetching optional tabs before selection.

## Browser ownership

- Keep live status and open interactive panels in TanStack Query under `DashboardQueries`. Include `useViewerKey()`, the resource, IDs and effective filters. Consume the query abort signal. Never show the previous record during selection changes. Reuse `useRecordHistory` across consumers.
- Seed polling from a sanitized server snapshot and its timestamp. Use `useLiveQuery` for visibility, reconnect and newer snapshots. Keep form drafts local. Disable attendance actions on unavailable status.
- Use mutations or Server Actions for writes. Avoid automatic retries. Guard repeated submission, cancel conflicting reads, update or invalidate affected queries and refresh server-owned totals once per operation. Preserve partial successes and defer self-demotion until other edits succeed. Keep exports one-shot. Use Better Auth for identity changes and clear the old viewer cache.
- Keep tokens, passwords and check-in codes out of keys, mutation variables, logs and persisted state. Keep the display seed exclusively in the isolated display client. Remove it on lock, expiry and failed logout. Never prefetch it into HTML or a server component payload.

## Regression checks

`pnpm test` includes architecture checks in `apps/dashboard/src/data-boundaries.test.ts` and component tests for races, identity changes and failed writes. Static checks catch direct calls only. Review indirectly invoked loaders and permission ordering too.

Run `pnpm --filter web test:browser` and `pnpm test:e2e` as described in [browser tests](browser-tests.md). Add a case to `browser/streaming.spec.ts` for each new independent section. Delay one fixture endpoint, observe the fallback and useful sibling before the section appears, and count requests. Compare relative order within each navigation. Development compilation makes absolute timings variable. Test deployment buffering separately through the actual proxy before rollout.

### Local streaming measurements

One Chromium run on the development server with a 1,200 ms fixture delay per row. The baseline used `b516a24`. Times are milliseconds from direct navigation to the first animation frame containing the indicated content. A dash means the baseline comparison was unavailable. The Programs URL was added in this change.

| Delayed section | Earlier content | Earlier content before | Earlier content after | Fallback after | Section after |
| --- | --- | ---: | ---: | ---: | ---: |
| Home overview | Dashboard shell | — | 95 | 95 | 1,391 |
| Home check-in | Welcome heading | 2,465 | 80 | 80 | 1,266 |
| My attendance check-in | Hours | 576 | 532 | 530 | 1,780 |
| Meeting hours | History | 1,292 | 62 | 62 | 1,245 |
| Meeting history | Hours | 1,306 | 69 | 65 | 1,247 |
| Absences | History | 1,386 | 62 | 62 | 1,244 |
| Pending reviews | Active member count | 2,031 | 706 | 706 | 1,869 |
| Editor options | CSV export | 3,804 | 1,016 | 1,017 | 2,324 |
| Outreach progress | Upcoming tab | 1,959 | 1,060 | 1,060 | 2,319 |
| Programs directory | Upcoming tab | — | 115 | 115 | 1,288 |

Each delayed endpoint received one request. The baseline recorded two session reads per check-in page and two current-roster reads for the editor. Upcoming made zero Programs requests. The fixture logged one call each for session, seasons and own membership on each measured navigation. The test checks both the fallback and the earlier content against the API completion time. Route compilation and hydration vary, so use the ordering checks for regression detection. These measurements exclude production network and proxy behavior.

### Mutation review

Season dates and absence requests use TanStack Form’s `createServerValidate` inside Next.js Server Actions. Select the expected fields before decoding FormData. Keep shared schemas in `@repo/contracts/forms` and validate again at the API, where the authenticated user and current permissions are checked. Never accept a request path from the browser. The action returns an error message on failure and calls Next.js `refresh()` once after a successful write. Preserve the draft on failure. The absence form uses TanStack Form to reset the selected meeting and reason only on success.

For client mutations backed by server-rendered data, use `useServerMutation` with an explicit success handler. Refresh, navigate or apply the returned preview only after success. Throw on rejected writes so an error cannot reset the form. Pass an invalidation prefix when a write also changes viewer-scoped browser data. For Outreach, return affected event and record IDs from the write so its success handler can update the corresponding panels. For live queries, reconcile the resource in the mutation callbacks before polling resumes.

Run `pnpm dlx react-doctor@0.9.23 --scope changed --base origin/main --yes --blocking warning` to check for new React Doctor findings against the PR base.
