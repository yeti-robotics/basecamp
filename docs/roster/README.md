# Manage the roster

Open **Membership → Roster** and check the season before editing. Use search and filters to narrow the list. The active count refers to the season, while the count below search reflects the current filters.

![Compact roster with aligned roles and a suspended member](compact.png)

## Invite someone to the team

Check **Administration → Admission settings**. With **Discord server membership**, ask the person to join the configured server and sign in. With **Invitation only**, follow these steps as a Team Admin.

1. Confirm the person's identity and ask them for their numeric Discord user ID. [Discord’s instructions for copying an ID](https://support.discord.com/hc/en-us/articles/206346498-Where-can-I-find-my-User-Server-Message-ID) cover desktop and mobile.
2. Enter the 17–20 digit ID in **Discord user ID** and select **Invite**. Check the pending list. If you entered the wrong ID, select **Revoke** immediately. If the person accepted while you had the page open, Basecamp warns you that access is still active. Suspend the account in **Roster** to block access.
3. Give the person the dashboard address privately. Basecamp does not send a message. Ask them to sign in with that Discord account within seven days. An expired invitation disappears from the list and can be issued again.
4. After sign-in, check the current roster. With no current season, approval still carries forward. Returning members keep their assignment under the [season rules](../../CONTEXT.md#joining-a-season).

During an active season, a new member can use the bot’s `/signin` command with the current facility code before visiting the dashboard. With **Discord server membership**, they must run it in the configured server. With **Invitation only**, they need a live invitation for their Discord ID. A successful check-in creates their Basecamp account and adds them to the roster. They can sign in on the dashboard later with the same Discord account to complete their profile. If the first check-in fails, Basecamp leaves the account and invitation unchanged.

An invitation grants sign-in approval, never an admin role. To restore someone removed from the current season, use the roster. To stop an approved person from signing in, suspend their account. [Changing admission policies](../../apps/api/README.md#admission-settings) affects the entire team.

## Update assignments as a Team Admin

Open a member to edit their role or experience. To change several roles together, select the members using the checkboxes and review the selected names before saving. Season membership and account access have separate controls. Suspending access affects the whole account.

When a member has linked providers, expand **Connected accounts** in the editor to see their names. A second name in the list is the Basecamp account name and may differ from the preferred name. It may be a display name, so avoid using it as a verified handle.

![Member editor with two linked providers and season assignment fields](editor.png)
