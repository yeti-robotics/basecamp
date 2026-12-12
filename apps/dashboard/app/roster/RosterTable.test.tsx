import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { type ComponentProps, useEffect, useState } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';
import type { RosterMember } from '@/lib/roster';
import { renderDashboard } from '@/src/render-dashboard';
import { downloadCsv } from '../../lib/csv';
import { RosterTable } from './RosterTable';

const mockRefresh = vi.fn();
const mockPush = vi.fn();
vi.mock('../../lib/auth-client', () => ({ switchAuthUser: vi.fn() }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: mockRefresh, push: mockPush }),
}));

vi.mock('../../lib/csv', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/csv')>()),
  downloadCsv: vi.fn(),
}));

const season = { id: 4, name: '2027–28', startsOn: '2027-05-15', endsOn: '2028-05-14' };
const alex: RosterMember = {
  id: 1,
  userId: 'member-1',
  name: 'Alex Member',
  image: null,
  role: 'student',
  studentExperience: 'rookie',
  state: 'active',
};
const morgan: RosterMember = {
  id: 2,
  userId: 'mentor-1',
  name: 'Morgan Mentor',
  image: null,
  role: 'mentor',
  studentExperience: null,
  state: 'active',
};
const removed: RosterMember = {
  ...alex,
  id: 3,
  userId: 'removed-1',
  name: 'Taylor Former',
  state: 'removed',
};

function rosterElement(overrides: Partial<ComponentProps<typeof RosterTable>> = {}) {
  return (
    <RosterTable
      season={season}
      members={[alex, morgan]}
      ownMember={null}
      canManage
      {...overrides}
    />
  );
}

function renderRoster(overrides?: Partial<ComponentProps<typeof RosterTable>>) {
  return renderDashboard(rosterElement(overrides));
}

function renderWithRefresh(initial: RosterMember[], refreshed: RosterMember[]) {
  function RefreshableRoster() {
    const [members, setMembers] = useState(initial);
    useEffect(() => {
      mockRefresh.mockImplementation(() => setMembers(refreshed));
    }, []);
    return rosterElement({ members });
  }

  return renderDashboard(<RefreshableRoster />);
}

async function chooseSelect(label: string, option: string, container: HTMLElement = document.body) {
  const trigger = within(container).getByRole('combobox', { name: label });
  fireEvent.keyDown(trigger, { key: 'ArrowDown' });
  fireEvent.click(await screen.findByRole('option', { name: option }));
}

function search(value: string) {
  fireEvent.change(screen.getByRole('searchbox', { name: 'Search members' }), {
    target: { value },
  });
}

function rowFor(name: string) {
  return screen.getByRole('row', { name: new RegExp(name) });
}

async function openAccessAction(name: string, action: string) {
  fireEvent.keyDown(screen.getByRole('button', { name: `Actions for ${name}` }), {
    key: 'Enter',
  });
  fireEvent.click(await screen.findByRole('menuitem', { name: action }));
  return screen.findByRole('alertdialog');
}

function successfulResponse() {
  return { ok: true, json: async () => ({}) };
}

const request = vi.fn();

beforeEach(() => {
  request.mockReset().mockResolvedValue(successfulResponse());
  global.fetch = request;
  mockRefresh.mockReset();
  mockPush.mockClear();
  vi.mocked(downloadCsv).mockClear();
});

it('shows the season and its active membership count while filtering the roster', async () => {
  renderRoster({ members: [alex, morgan, removed] });
  expect(screen.getByText(season.name)).toBeVisible();
  expect(screen.getByText('May 15, 2027')).toHaveAttribute('datetime', season.startsOn);
  expect(screen.getByText('May 14, 2028')).toHaveAttribute('datetime', season.endsOn);
  expect(screen.getByText('2 active')).toBeVisible();
  expect(rowFor(alex.name)).toHaveTextContent('Rookie');
  expect(screen.queryByRole('row', { name: /Taylor Former/ })).not.toBeInTheDocument();

  await chooseSelect('Role', 'Mentor');
  expect(screen.getByText('Showing 1 of 3 members')).toBeVisible();
  expect(screen.getByText('2 active')).toBeVisible();
  expect(rowFor(morgan.name)).toBeVisible();
});

it('searches across preferred and account names and recovers from no matches', () => {
  renderRoster({ members: [{ ...alex, preferredName: 'Sam Rivers' }, morgan] });

  expect(screen.getByPlaceholderText('Search members')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Sam Rivers' })).toHaveAccessibleDescription(
    /Account name: Alex Member/,
  );
  expect(rowFor('Sam Rivers')).toHaveTextContent('Alex Member');
  search('  mEmBeR   saM  ');
  expect(rowFor('Sam Rivers')).toBeVisible();
  expect(screen.queryByRole('row', { name: /Morgan Mentor/ })).not.toBeInTheDocument();
  search('Alex Morgan');
  expect(screen.getByText('No members match your search')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Clear search' }));
  expect(screen.getByRole('searchbox')).toHaveFocus();
  expect(rowFor(morgan.name)).toBeVisible();
  expect(rowFor('Sam Rivers')).toBeVisible();
});

it('shows one name when the preferred and account names agree or either is blank', async () => {
  renderRoster({
    members: [
      { ...alex, preferredName: '  ALEX member  ', linkedProviders: [] },
      { ...morgan, preferredName: '   ' },
      { ...removed, state: 'active', preferredName: 'Taylor', name: '   ' },
    ],
  });
  for (const name of ['ALEX member', 'Morgan Mentor', 'Taylor']) {
    const opener = screen.getByRole('button', { name });
    expect(opener).toHaveAccessibleDescription('Enabled');
    expect(opener.textContent?.match(new RegExp(name, 'gi'))).toHaveLength(1);
  }
  fireEvent.click(screen.getByRole('button', { name: 'ALEX member' }));
  const dialog = await screen.findByRole('dialog');
  expect(dialog.textContent?.match(/alex member/gi)).toHaveLength(1);
  expect(within(dialog).queryByText('Connected accounts')).not.toBeInTheDocument();
});

it('reveals only the connected provider names in a single member editor', async () => {
  renderRoster({
    members: [{ ...alex, linkedProviders: ['discord', 'github', 'district-sso', 'discord'] }],
  });
  expect(screen.queryByText('Connected accounts')).not.toBeInTheDocument();
  search('discord');
  expect(screen.getByText('No members match your search')).toBeVisible();
  search('');
  fireEvent.click(screen.getByRole('button', { name: alex.name }));
  const editor = within(await screen.findByRole('dialog'));
  expect(editor.getByText('Discord')).not.toBeVisible();
  fireEvent.click(editor.getByText('Connected accounts'));
  for (const provider of ['Discord', 'GitHub', 'District SSO'])
    expect(editor.getByText(provider)).toBeVisible();
  expect(editor.getByRole('button', { name: 'Save assignment' })).toBeDisabled();
});

it('filters removed memberships separately from account suspension', async () => {
  renderRoster({ members: [alex, { ...morgan, suspended: true }, removed] });
  await chooseSelect('Account status', 'Suspended');
  expect(rowFor(morgan.name)).toBeVisible();
  expect(screen.queryByRole('row', { name: /Taylor Former/ })).not.toBeInTheDocument();

  await chooseSelect('Membership status', 'Removed members');
  expect(screen.getByText('No members match your search')).toBeVisible();
  await chooseSelect('Account status', 'Enabled');
  expect(rowFor(removed.name)).toBeVisible();
  expect(screen.queryByRole('row', { name: /Morgan Mentor/ })).not.toBeInTheDocument();
});

it('combines role, experience, and name filters and resets them together', async () => {
  const riley = {
    ...alex,
    id: 5,
    userId: 'member-5',
    name: 'Riley Student',
    studentExperience: 'veteran',
  } as const;
  renderRoster({ members: [alex, riley, morgan, removed] });
  await chooseSelect('Role', 'Mentor');
  await chooseSelect('Experience', 'Rookie');
  expect(screen.getByText('No members match your search')).toBeVisible();
  await chooseSelect('Role', 'Student');
  expect(rowFor(alex.name)).toBeVisible();
  search('Riley');
  expect(screen.getByText('No members match your search')).toBeVisible();

  fireEvent.click(screen.getByRole('button', { name: 'Reset filters' }));
  expect(screen.getByRole('searchbox')).toHaveValue('');
  expect(rowFor(alex.name)).toBeVisible();
  expect(rowFor(riley.name)).toBeVisible();
  expect(rowFor(morgan.name)).toBeVisible();
  expect(screen.queryByRole('row', { name: /Taylor Former/ })).not.toBeInTheDocument();
});

it('shows an explicit empty state for a new season roster', () => {
  renderRoster({ members: [] });
  expect(screen.getByText('No one has joined this season yet.')).toBeVisible();
  expect(screen.queryByRole('searchbox')).not.toBeInTheDocument();
});

it('updates displayed roster records after refreshed props arrive', () => {
  const { rerender } = renderRoster();
  rerender(
    <RosterTable
      season={{ ...season, id: 9, name: 'Updated season' }}
      members={[{ ...alex, name: 'New database name' }]}
      ownMember={null}
      canManage
    />,
  );
  expect(screen.getByText('Updated season')).toBeVisible();
  expect(rowFor('New database name')).toBeVisible();
  expect(screen.queryByRole('row', { name: /Morgan Mentor/ })).not.toBeInTheDocument();
  expect(screen.getByText('Showing 1 of 1 members')).toBeVisible();
});

it('opens the editor by preferred name and confirms before discarding a changed assignment', async () => {
  renderRoster({ members: [{ ...alex, preferredName: 'Sam Rivers' }, morgan] });
  const opener = screen.getByRole('button', { name: 'Sam Rivers' });
  fireEvent.click(opener);
  const dialog = await screen.findByRole('dialog', { name: 'Edit member' });
  expect(within(dialog).getByText('Sam Rivers')).toBeVisible();
  expect(within(dialog).getByText(/Alex Member/)).toBeVisible();
  expect(within(dialog).getByText(/2027–28/)).toBeVisible();
  expect(within(dialog).getByRole('button', { name: 'Save assignment' })).toBeDisabled();
  await chooseSelect('Role', 'Mentor', dialog);
  expect(within(dialog).queryByRole('combobox', { name: 'Experience' })).not.toBeInTheDocument();

  fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
  let confirmation = await screen.findByRole('alertdialog', { name: 'Discard changes?' });
  fireEvent.click(within(confirmation).getByRole('button', { name: 'Keep editing' }));
  expect(within(dialog).getByRole('combobox', { name: 'Role' })).toHaveTextContent('Mentor');

  fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
  confirmation = await screen.findByRole('alertdialog', { name: 'Discard changes?' });
  fireEvent.click(within(confirmation).getByRole('button', { name: 'Discard changes' }));
  await waitFor(() => expect(opener).toHaveFocus());
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  fireEvent.click(opener);
  expect(
    within(await screen.findByRole('dialog')).getByRole('combobox', { name: 'Role' }),
  ).toHaveTextContent('Student');
  expect(request).not.toHaveBeenCalled();
});

it('keeps a failed assignment draft and retries it without changing the saved roster role early', async () => {
  request.mockRejectedValueOnce(new TypeError('fetch failed'));
  renderWithRefresh(
    [alex, morgan],
    [{ ...alex, role: 'student_leader', studentExperience: 'veteran' }, morgan],
  );
  const savedRow = rowFor(alex.name);
  fireEvent.click(screen.getByRole('button', { name: 'Edit Alex Member' }));
  const dialog = await screen.findByRole('dialog');
  const editor = within(dialog);
  await chooseSelect('Role', 'Student Leader', dialog);
  expect(editor.getByRole('checkbox', { name: 'Leader at season start' })).not.toBeChecked();
  await chooseSelect('Experience', 'Veteran', dialog);
  expect(editor.getByText('Student → Student Leader')).toBeVisible();
  expect(editor.getByText('Rookie → Veteran')).toBeVisible();
  const save = editor.getByRole('button', { name: 'Save assignment' });
  fireEvent.click(save);
  expect(await editor.findByRole('alert')).toHaveTextContent(
    'Check your connection and try again.',
  );
  expect(savedRow).toHaveTextContent('Rookie');
  expect(savedRow).not.toHaveTextContent('Student Leader');
  expect(editor.getByRole('combobox', { name: 'Role' })).toHaveTextContent('Student Leader');
  expect(editor.getByRole('combobox', { name: 'Experience' })).toHaveTextContent('Veteran');
  expect(mockRefresh).not.toHaveBeenCalled();

  await act(async () => {
    fireEvent.click(save);
  });
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(request).toHaveBeenCalledTimes(2);
  expect(request).toHaveBeenLastCalledWith(
    '/api/roster/members/1',
    expect.objectContaining({
      method: 'PATCH',
      body: JSON.stringify({ role: 'student_leader', studentExperience: 'veteran' }),
    }),
  );
  expect(rowFor(alex.name)).toHaveTextContent('Student Leader');
  expect(rowFor(alex.name)).toHaveTextContent('Veteran');
  expect(mockRefresh).toHaveBeenCalled();
});

it('focuses the next result after a saved role no longer matches the filter', async () => {
  const riley = { ...alex, id: 5, userId: 'member-5', name: 'Riley Student' };
  renderWithRefresh(
    [alex, riley, morgan],
    [{ ...alex, role: 'mentor', studentExperience: null }, riley, morgan],
  );
  await chooseSelect('Role', 'Student');
  fireEvent.click(screen.getByRole('button', { name: 'Edit Alex Member' }));
  const dialog = await screen.findByRole('dialog');
  await chooseSelect('Role', 'Mentor', dialog);
  await act(async () => {
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save assignment' }));
  });

  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(screen.queryByRole('row', { name: /Alex Member/ })).not.toBeInTheDocument();
  expect(within(rowFor(riley.name)).getByRole('button', { name: riley.name })).toHaveFocus();
});

it('navigates to the selected historical season', async () => {
  renderRoster({ seasons: [{ ...season, id: 3, name: '2026–27', readOnly: true }] });
  await chooseSelect('Season', '2026–27');
  expect(mockPush).toHaveBeenCalledExactlyOnceWith('/roster?seasonId=3');
});

it('saves historical corrections through the selected season route', async () => {
  renderRoster({
    season: { ...season, id: 3, readOnly: true },
    selectedSeasonId: 3,
  });
  expect(screen.getByText(/admins can correct historical assignments/)).toBeVisible();
  expect(
    screen.queryByRole('button', { name: 'Actions for Morgan Mentor' }),
  ).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Edit Morgan Mentor' }));
  const dialog = await screen.findByRole('dialog');
  await chooseSelect('Role', 'Student Leader', dialog);
  expect(
    within(dialog).queryByRole('checkbox', { name: 'Leader at season start' }),
  ).not.toBeInTheDocument();
  fireEvent.click(within(dialog).getByRole('button', { name: 'Save assignment' }));
  await waitFor(() =>
    expect(request).toHaveBeenCalledWith(
      '/api/roster/seasons/3/members/2',
      expect.objectContaining({
        method: 'PATCH',
        body: JSON.stringify({ role: 'student_leader', studentExperience: 'rookie' }),
      }),
    ),
  );
});

it('retries only failed bulk assignments and preserves each member’s experience', async () => {
  request.mockResolvedValueOnce(successfulResponse()).mockResolvedValueOnce({
    ok: false,
    json: async () => ({ message: 'Try again later.' }),
  });
  renderRoster({
    members: [
      { ...alex, studentExperience: 'veteran', linkedProviders: ['discord'] },
      morgan,
      removed,
    ],
  });
  await chooseSelect('Membership status', 'All members');
  expect(rowFor(removed.name)).toBeVisible();
  expect(screen.queryByRole('checkbox', { name: 'Select Taylor Former' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('checkbox', { name: 'Select all active matches' }));
  fireEvent.click(screen.getByRole('button', { name: 'Edit roles' }));
  const dialog = await screen.findByRole('dialog', { name: 'Assign role' });
  const editor = within(dialog);
  expect(editor.getByText('2 members selected')).toBeVisible();
  expect(dialog).not.toHaveTextContent(/Connected accounts|Discord/);
  await chooseSelect('Role', 'Student Leader', dialog);
  fireEvent.click(editor.getByRole('button', { name: 'Save assignments' }));

  const alexAssignment = [
    '/api/roster/members/1',
    expect.objectContaining({
      method: 'PATCH',
      body: JSON.stringify({ role: 'student_leader', studentExperience: 'veteran' }),
    }),
  ] as const;
  const morganAssignment = [
    '/api/roster/members/2',
    expect.objectContaining({
      method: 'PATCH',
      body: JSON.stringify({ role: 'student_leader', studentExperience: 'rookie' }),
    }),
  ] as const;
  const error = await editor.findByRole('alert');
  expect(error).toHaveTextContent('Morgan Mentor');
  expect(error).toHaveTextContent('Try again later.');
  expect(error).not.toHaveTextContent('Alex Member');
  expect(request).toHaveBeenCalledTimes(2);
  expect(request).toHaveBeenNthCalledWith(1, ...alexAssignment);
  expect(request).toHaveBeenNthCalledWith(2, ...morganAssignment);

  fireEvent.click(editor.getByRole('button', { name: 'Save assignments' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(request).toHaveBeenCalledTimes(3);
  expect(request).toHaveBeenLastCalledWith(...morganAssignment);
});

it('shows a member their own assignment without exposing the roster', () => {
  renderRoster({ ownMember: alex, members: [], canManage: false });
  expect(screen.getByText('Your current membership')).toBeVisible();
  expect(screen.getByText('Rookie')).toBeVisible();
  expect(screen.queryByRole('table')).not.toBeInTheDocument();
  expect(screen.queryByRole('searchbox')).not.toBeInTheDocument();
});

it('does not offer search when there is no season', () => {
  renderRoster({ season: null, members: [], canManage: false });
  expect(screen.getByText('No active season is configured yet.')).toBeVisible();
  expect(screen.queryByRole('searchbox')).not.toBeInTheDocument();
});

it.each([
  {
    action: 'Remove from season',
    member: alex,
    path: '/api/roster/members/1/remove',
    reason: 'Left the team',
  },
  {
    action: 'Suspend account access',
    member: alex,
    path: '/api/access/users/member-1/suspend',
    reason: 'Account misuse',
  },
  {
    action: 'Restore account access',
    member: { ...alex, suspended: true },
    path: '/api/access/users/member-1/restore',
  },
])(
  'requires confirmation for $action and sends the corresponding request',
  async ({ action, member, path, reason }) => {
    renderRoster({ members: [member] });
    const dialog = await openAccessAction(member.name, action);
    expect(request).not.toHaveBeenCalled();
    if (reason) {
      fireEvent.change(within(dialog).getByRole('textbox', { name: 'Optional reason' }), {
        target: { value: reason },
      });
    }
    fireEvent.click(within(dialog).getByRole('button', { name: action }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    expect(request).toHaveBeenCalledExactlyOnceWith(
      path,
      expect.objectContaining({
        method: 'POST',
        ...(reason && { body: JSON.stringify({ reason }) }),
      }),
    );
  },
);

it('preserves an access reason after a rejected request and lets the administrator cancel', async () => {
  request.mockResolvedValueOnce({
    ok: false,
    json: async () => ({ message: 'This account cannot currently be suspended.' }),
  });
  renderRoster();
  const dialog = await openAccessAction(alex.name, 'Suspend account access');
  const confirmation = within(dialog);
  const reason = confirmation.getByRole('textbox', { name: 'Optional reason' });
  fireEvent.change(reason, { target: { value: 'Account misuse' } });
  fireEvent.click(confirmation.getByRole('button', { name: 'Suspend account access' }));
  expect(await confirmation.findByRole('alert')).toHaveTextContent(
    'This account cannot currently be suspended.',
  );
  expect(reason).toHaveValue('Account misuse');
  expect(confirmation.getByRole('button', { name: 'Suspend account access' })).toBeEnabled();
  expect(mockRefresh).not.toHaveBeenCalled();

  fireEvent.click(confirmation.getByRole('button', { name: 'Cancel' }));
  await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
  expect(request).toHaveBeenCalledTimes(1);
});

it('exports only matching members using the historical season ID', async () => {
  renderRoster({ season: { ...season, id: 3, readOnly: true }, members: [alex, morgan, removed] });
  search('Member');
  await chooseSelect('Role', 'Student');
  fireEvent.click(screen.getByRole('button', { name: 'Export CSV' }));
  expect(downloadCsv).toHaveBeenCalledExactlyOnceWith(
    'roster-season-3.csv',
    expect.stringContaining(
      '"Alex Member","Alex Member","student","rookie","active","No","2027–28"',
    ),
  );
  const csv = vi.mocked(downloadCsv).mock.calls[0]?.[1];
  expect(csv).not.toMatch(/Morgan Mentor|Taylor Former/);
  expect(request).not.toHaveBeenCalled();

  search('Nobody');
  const button = screen.getByRole('button', { name: 'Export CSV' });
  expect(button).toBeDisabled();
  fireEvent.click(button);
  expect(downloadCsv).toHaveBeenCalledTimes(1);
});

it('hides management actions and removed records from roster viewers', () => {
  renderRoster({ canManage: false, members: [alex, morgan, removed] });
  expect(rowFor(alex.name)).toBeVisible();
  expect(screen.queryByRole('row', { name: /Taylor Former/ })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Export CSV' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Edit Alex Member' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Actions for Alex Member' })).not.toBeInTheDocument();
  expect(screen.queryByRole('checkbox', { name: 'Select Alex Member' })).not.toBeInTheDocument();
});

it('keeps the saved decision and draft reason visible when an override fails', async () => {
  global.fetch = vi
    .fn()
    .mockResolvedValue(Response.json({ message: 'Season changed.' }, { status: 409 }));
  renderDashboard(
    <RosterTable
      season={season}
      members={[alex, morgan]}
      ownMember={null}
      canManage
      eligibilityByUser={
        new Map([
          [
            'member-1',
            {
              eligible: true,
              calculatedEligible: true,
              override: null,
              noMeetings: true,
              results: [
                {
                  metric: 'attendance',
                  audience: 'member',
                  operator: 'gte',
                  enabled: true,
                  threshold: 75,
                  actual: 100,
                  met: true,
                },
              ],
            },
          ],
        ])
      }
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Edit Alex Member' }));
  fireEvent.click(screen.getByRole('radio', { name: 'Ineligible' }));
  const save = screen.getByRole('button', { name: 'Save decision' });
  expect(save).toBeDisabled();
  fireEvent.change(screen.getByLabelText('Override reason'), {
    target: { value: 'Pending review' },
  });
  fireEvent.click(save);
  expect(await screen.findByText('Season changed.')).toBeVisible();
  expect(within(screen.getByRole('dialog')).getByText('Eligible')).toBeVisible();
  expect(screen.getByText('Attendance · No hours due yet')).toBeVisible();
  expect(screen.getByLabelText('Override reason')).toHaveValue('Pending review');
  expect(save).toBeEnabled();
});

it('lets an admin correct the attendance classification independently of current leadership', async () => {
  renderDashboard(
    <RosterTable
      season={season}
      members={[{ ...alex, role: 'student_leader', leadershipAtStart: true }]}
      ownMember={null}
      canManage
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Edit Alex Member' }));
  const classification = screen.getByRole('checkbox', { name: 'Leader at season start' });
  expect(classification).toBeChecked();
  fireEvent.click(classification);
  fireEvent.click(screen.getByRole('button', { name: 'Save assignment' }));
  await waitFor(() =>
    expect(global.fetch).toHaveBeenCalledWith(
      '/api/roster/members/1',
      expect.objectContaining({
        method: 'PATCH',
        body: JSON.stringify({
          role: 'student_leader',
          studentExperience: 'rookie',
          leadershipAtStart: false,
        }),
      }),
    ),
  );
});
