# P6-05 Actionable Dashboard verification

## Scope and recorded environment

- Verification date: 2026-07-13
- Runtime: Node.js 24.14.0
- Database: local Supabase started through Docker Desktop
- Browser E2E runner: not installed. This ticket adds component-level unit/integration coverage and the manual checks below rather than adding a one-off runner.

## Automated verification

1. Run `npx supabase db reset --local`. The ten existing migrations must apply in order; P6-05 adds no schema migration.
2. Run `npm run verify:p6-02:local`, `npm run verify:p6-03:local`, and `npm run verify:p6-04:local`. These create two real local Auth users and verify grounding/Storage, feedback, prescriptions, owner-scoped RPCs, cross-user denial, and rated-session completion.
3. Run `npm run typecheck`, `npm run lint`, `npm run test`, and `npm run build`.

The dashboard API accepts no user ID. It uses the caller-scoped server Supabase client and the existing owner-only RLS policies. It only selects summary columns; it does not retrieve answer text, source excerpts, raw PDF text, user answers, or a service-role key.

## Manual dashboard checks

Use two normal local users in separate browser sessions. Do not record their passwords, tokens, PDF contents, or local keys.

| Scenario | Expected result |
| --- | --- |
| New user / no course | The primary action offers the existing PDF/course creation flow; no sample-course link is shown. |
| Course with no PDF | The primary action directs to PDF upload. |
| PDF processing | Open Materials and confirm real processing status; do not claim a completed extraction. |
| Knowledge Item / no Learning Object | Open Knowledge Item generation rather than showing a study action. |
| Unapproved or non-grounded object | The primary action and quality section link to review; it is not included in normal learning. |
| Approved + grounded objects | Create a prescription, confirm due/new/overdue/estimate/status/days/topics/generated time, then start it. |
| Active or paused session | Reload `/dashboard`; “進行中の学習を再開” is the highest-priority action and opens `/review`. |
| `on_track`, `at_risk`, `overloaded`, `no_exam_date`, `completed` | Verify a Japanese label, icon, and explanatory text. In overloaded/at-risk, verify setting/recalculate links do not mutate the profile without user action. |
| Multiple active courses | Verify every active course is listed and selecting one refreshes its plan. Confirm deterministic priority: active session, overdue count, overloaded/at-risk, nearest exam, essential unlearned, Japanese title. |
| Chapter coverage | Confirm chapter links open chapter-scoped study, question, Knowledge Item, and review views; confirm the table says learning status/recent recall rather than mastery. |
| Quality summary | Confirm grounding and feedback counts open the relevant question list; dashboard never directly changes grounding status. |
| Recent session | Confirm date, course, actual/planned time, count, ratings, next due, and result/course links. No raw answer or PDF text is present. |
| Partial error | Temporarily block one dashboard request source in a local development environment. Other blocks stay visible and the affected block offers retry. |
| Mobile / keyboard | At 375px wide, primary CTA appears first and remains tappable. Tab through buttons/links, inspect focus rings, heading order, `aria-live` loading, alerts, and textual plan status. |
| Cross-user | With user B, use a user A course/prescription/session/object ID in the existing screens or APIs. RLS must return no row or reject the operation; no summary data for A appears for B. |

## Known verification boundary

Realtime and Vector container restarts are not used by the dashboard and are outside this ticket. Production Supabase and browser automation remain environment-dependent follow-ups; they are not reported as completed here.

## Final P6-05 decision

P6-05 is complete only after the Fresh reset, local two-user verification, and all four quality gates listed above pass in the same working copy. P6-06 Product Events and P6-07 onboarding/sample course remain out of scope.
