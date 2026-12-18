# Basecamp domain context

One Basecamp installation serves one FRC team. The team's local identities persist across seasons. Season memberships determine team permissions and assignment history. Basecamp also uses those memberships for attendance, the team calendar, and outreach.

## Language

### Identity and season

**Team**: The FRC team served by one Basecamp installation.
_Avoid_: Tenant, when discussing the team's domain identity.

**Installation**: A self-hosted Basecamp deployment configured for exactly one team.
_Avoid_: Organization, unless referring to a separate external organization.

**Person**: A human who can join one or more seasons under a persistent Basecamp identity.
_Avoid_: Member, when the person has not joined a season yet.

**Basecamp user**: The persistent local identity for a person across sign-in and seasons.
_Avoid_: Account, when referring to the human or their season membership.

**Linked identity**: An external provider identity, such as a Discord account, connected to a Basecamp user for sign-in.
_Avoid_: Basecamp user.

**Season**: A team year with configurable inclusive start and end dates; May 15 through May 14 is the default.
_Avoid_: Calendar year.

**Season membership**: A person's assignment to one season, including their season role, applicable student experience, and active or removed state.
_Avoid_: Account role, global role.

### Season assignments

**Season role**: A person's team responsibility for one season: Team Admin, Mentor, Student Leader, or Student.
_Avoid_: Role, when the scope could be confused with an authentication role.

**Team Admin**: A season role authorized to manage seasons and the roster.

**Mentor**: An adult season role that can read the roster and has no student attendance or outreach goals. Mentors may supervise an outreach opportunity.

**Student Leader**: A student season role with leadership responsibilities. The student’s initial assignment for the season determines their attendance target.

**Student**: A student season role without leadership responsibilities.

**Student experience**: The Rookie or Veteran designation for a Student or Student Leader, independent of that person's season role and used to determine their outreach target.
_Avoid_: Role, year-in-school.

**Rookie**: A Student or Student Leader who has not advanced to Veteran under the season progression rule, or whose assignment an admin has corrected to Rookie.

**Veteran**: A Student or Student Leader who was active as a Rookie in the immediately preceding season or whose experience an admin has corrected to Veteran.

### Access and history

**Season removal**: Changing one season membership to Removed, which prevents self-joining that same season while preserving its history.
_Avoid_: Account removal, kick, when the scope is only one season.

**Account suspension**: Disabling a person's Basecamp access across the installation, revoking sessions, and preserving all season history.
_Avoid_: Season removal.

**Admission rule**: The installation's check for who may sign in. Everyone authenticates through Discord. The team requires either membership in its Discord server (the default) or approval by invitation.
_Avoid_: Season role; admission and roster assignment are separate decisions.

## Relationships

- One **Installation** serves exactly one **Team**.
- A **Team** can have zero or more **Seasons**.
- One **Person** is represented by one **Basecamp user**, which may have one or more **Linked identities**, and may have zero or more **Season memberships**.
- A **Season** contains zero or more **Season memberships**; each membership belongs to exactly one person and one season, with at most one membership for a person in a season.
- Each **Season membership** has one **Season role** and an active or removed state.
- A Student or Student Leader membership has one **Student experience**; Mentor and Team Admin memberships have none.
- **Account suspension** applies across the installation; **Season removal** applies to one membership.

## Joining a season

A new season starts with an empty roster, except when first-season setup assigns the bootstrap Team Admin. Admitted people join on sign-in or their first eligible dashboard request in that season. With no prior assignment or a most recent membership that was removed, they start as a Rookie Student. A returning active membership carries its role forward. A Rookie advances to Veteran after an active membership in the immediately preceding season. A gap delays that promotion, and a returning Veteran keeps their experience. [Assignment rules](apps/api/src/seasons/assignment.ts)

## Admission

Team Admins configure the verified Discord server and optional bot in **Administration → Integrations → Discord**. A fresh Team Admin sign-in after an API restart confirms staged OAuth credentials and revokes other sessions. Operators provision and recover the encrypted credentials outside the portal. Team Admins choose the admission rule in **Administration → Admission settings**. Each invitation targets one Discord user ID and expires after seven days. Basecamp records approval against the local user when they sign in. Approval carries across seasons. A season removal still prevents rejoining that season, and suspension prevents sign-in under either rule.

## Roster access

Team Admins manage current assignments, remove or restore memberships, and make audited corrections to past assignments. Mentors can read the current roster. Students and Student Leaders can read their own assignments. Team Admins can suspend or restore access across the installation. Suspension revokes sessions and preserves season and attendance history.

## Competition eligibility

A season has one default **requirement set**. When a Team Admin creates a season, it copies the preceding season’s rules, including disabled rules. Later edits affect only the selected season. Competition eligibility is informational.

- **Outreach** uses credited hours and the student’s experience. The defaults are 50 hours for a Rookie and 100 for a Veteran, regardless of leadership.
- **Attendance** uses the student’s initial season assignment. The defaults are 85% for a Student Leader and 75% for a Student. A promotion during the season leaves the original target in place. For existing memberships, the migration uses the earliest recorded role in that season’s roster history, falling back to the stored role when no history is available.
- **Meeting hours** include optional make-up time. Only completed required meetings count toward the schedule, and excused hours come out of that schedule. When no hours are due, the attendance requirement is met. For example, a Veteran promoted midseason with 70 required hours attended, 10 optional hours and 100 unexcused required hours has 80% attendance. With 100 outreach hours, that student meets both default requirements.
- **Calculated eligibility** requires meeting every applicable enabled rule. A Team Admin can override the result for a student or return to the calculated result. Each decision records the administrator, time and reason. The student’s hours and rule results remain intact. Overrides stay with the original requirement set.

## Outreach

An **outreach opportunity** is a team calendar event with a supervising Mentor or Team Admin, a signup deadline, and a capacity. Active Students and Student Leaders can sign up before the deadline and withdraw before the event starts. Mentors and Team Admins can manage registrations until the start, including after the signup deadline. Capacity applies to staff and student signups. Basecamp retains cancelled events and their registrations for history.

**Engagements** measure the audience served at each outreach event, including program sessions. Mentors and Team Admins can record a whole number after an event ends. Zero is a reported count. A blank means unknown. Outreach → Past totals completed events for the current season and exports one row per event. The same visitor may count at several events. Each program keeps a manually maintained **unique people reached** count for the entire program.

A **registration** reserves a spot. **Outreach credit** is recorded separately. After the event ends, staff can approve actual participation within the scheduled time window for someone with an active registration. Credit counts toward the member's season goal. Attendance history records who approved or corrected the credit and why. A registration alone earns zero hours. Approving the same actual times again keeps the existing credit. Correct approved hours through Outreach. Staff can export participation for earlier seasons. [Outreach workflows](e2e/workflows.spec.ts)

## Example dialogue

> **Dev:** “Alex was removed from this season, then signs in again next year. Should the account stay blocked?”
> **Domain expert:** “No. Season removal affects only the season where it happened. Alex can join a later season; account suspension is the separate action that blocks Basecamp sign-in across seasons.”

## Flagged ambiguities

- “Role” can mean Better Auth's global authentication field or a team's season assignment. Say **season role** for Team Admin, Mentor, Student Leader, and Student; do not use Better Auth's global field as the team's source of truth.
- “Account” can mean a human's local Basecamp user or an external provider identity. Say **Basecamp user** for the local identity and **linked identity** for Discord or another provider.
- “Member” can mean a person or a season membership. Use **Person** before a season join and **season membership** for the season-specific assignment.
- “Removed” and “suspended” have different scope. Say **removed from the season** or **account suspended** in UI and documentation.
