import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  CalendarDays,
  CalendarPlus,
  ClipboardList,
  Settings2,
  Wallet,
} from 'lucide-react';
import './leave.css';
import { api, useApi, can, today, type Session, type Page } from '../../shared/api';
import type { Structure } from '../organisation/apiTypes';
import type { Employee } from '../employees/types';
import type { Policy, Leave } from './types';

import { ActionForm, TextField, field, number, optional, Loading, Empty } from '../../shared/ui';
type Balance = {
  policyId: string;
  policy: string;
  name?: string;
  configured: boolean;
  unlimited: boolean;
  available: number | null;
};
const pageSize = 25;
const leaveSections = [
  { id: 'requests', label: 'Leave requests', icon: ClipboardList },
  { id: 'calendar', label: 'Leave calendar', icon: CalendarDays },
  { id: 'balances', label: 'Balances & applications', icon: Wallet },
  { id: 'setup', label: 'Leave rules & balances', icon: Settings2 },
] as const;

export function LeavePage({ session }: { session: Session }) {
  const configure = can(session, 'Leave.Configure');
  const review = can(session, 'Leave.Review');
  const [params] = useSearchParams();
  const [section, setSection] = useState<(typeof leaveSections)[number]['id']>(
    params.get('view') === 'calendar' ? 'calendar' : 'requests',
  );
  const [employeeId, setEmployeeId] = useState(session.employeeId ?? ''),
    [offset, setOffset] = useState(0);
  const [ruleEditor, setRuleEditor] = useState<Policy | 'new' | null>(null);
  const [ruleNotice, setRuleNotice] = useState('');
  const rule = ruleEditor === 'new' ? null : ruleEditor;
  const [employeeSearch, setEmployeeSearch] = useState('');
  const [employeeOffset, setEmployeeOffset] = useState(0);
  const [selectedEmployeeName, setSelectedEmployeeName] = useState('');
  const showEmployeeList = section === 'balances' && configure && !employeeId;
  // Use the directory's server-side search and pagination for the full authorised roster.
  const employeeList = useApi<Page<Employee>>(
    showEmployeeList
      ? '/employees?maxResultCount=' +
          pageSize +
          '&skipCount=' +
          employeeOffset +
          '&search=' +
          encodeURIComponent(employeeSearch.trim())
      : null,
  );
  const year = today().slice(0, 4);
  const employeeTotal = employeeList.data?.totalCount ?? 0;
  const policies = useApi<Policy[]>('/leave/policies'),
    requests = useApi<Page<Leave>>(
      '/leave/requests?maxResultCount=' + pageSize + '&skipCount=' + offset,
    ),
    people = useApi<Page<Employee>>(review || configure ? '/employees?maxResultCount=200' : null),
    balances = useApi<Balance[]>(
      employeeId ? '/leave/balances/' + employeeId + '?year=' + today().slice(0, 4) : null,
    ),
    evidence = useApi<{ id: string; name: string; kind: string }[]>(
      employeeId ? '/documents?employeeId=' + employeeId : null,
    );
  const activePolicies = policies.data?.filter((policy) => policy.active) ?? [];
  const name = (id: string) =>
    people.data?.items.find((p) => p.id === id)?.name ?? (id === session.employeeId ? 'You' : id);
  // A leave change can affect both the request list and the available balance. Refresh both after a write.
  function reload() {
    requests.reload();
    balances.reload();
  }
  return (
    <>
      <header className="page-head leave-heading">
        <h1>Leave management</h1>
        {session.employeeId && section !== 'balances' && (
          <button
            className="primary"
            type="button"
            onClick={() => {
              setEmployeeId(session.employeeId ?? '');
              setSelectedEmployeeName('');
              setSection('balances');
            }}
          >
            <CalendarPlus size={17} aria-hidden="true" /> Apply for leave
          </button>
        )}
      </header>
      <nav className="app-section-nav" aria-label="Leave management sections">
        {leaveSections
          .filter(({ id }) =>
            id === 'setup' ? configure : id !== 'balances' || configure || !!session.employeeId,
          )
          .map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              aria-pressed={section === id}
              onClick={() => {
                if (id === 'balances' && configure) setEmployeeId('');
                setSection(id);
              }}
            >
              <Icon size={17} aria-hidden="true" /> {label}
            </button>
          ))}
      </nav>
      {section === 'balances' && (
        <>
          {showEmployeeList && (
            <section className="card leave-employee-list">
              <header>
                <h2>Employee balances</h2>
                <input
                  type="search"
                  aria-label="Search employees by name, number or email"
                  placeholder="Search name, number or email"
                  value={employeeSearch}
                  onChange={(event) => {
                    setEmployeeSearch(event.target.value);
                    setEmployeeOffset(0);
                  }}
                />
              </header>
              <Loading error={employeeList.error} loading={employeeList.loading} />
              {employeeList.data &&
                (employeeList.data.items.length ? (
                  <>
                    <div className="table-wrap">
                      <table>
                        <thead>
                          <tr>
                            <th scope="col">Employee</th>
                            <th scope="col">Employee number</th>
                            <th scope="col">Leave balances</th>
                          </tr>
                        </thead>
                        <tbody>
                          {employeeList.data.items.map((employee) => (
                            <tr key={employee.id}>
                              <td>
                                <strong>{employee.name}</strong>
                              </td>
                              <td>{employee.number}</td>
                              <td>
                                <button
                                  className="secondary"
                                  type="button"
                                  aria-label={'View leave balances for ' + employee.name}
                                  onClick={() => {
                                    setSelectedEmployeeName(employee.name);
                                    setEmployeeId(employee.id);
                                  }}
                                >
                                  View balances
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    {employeeTotal > pageSize && (
                      <div className="form-actions">
                        <button
                          className="secondary"
                          type="button"
                          disabled={!employeeOffset}
                          onClick={() => setEmployeeOffset((offset) => offset - pageSize)}
                        >
                          Previous
                        </button>
                        <span>
                          {employeeOffset + 1}–{employeeOffset + employeeList.data.items.length} of{' '}
                          {employeeTotal}
                        </span>
                        <button
                          className="secondary"
                          type="button"
                          disabled={employeeOffset + pageSize >= employeeTotal}
                          onClick={() => setEmployeeOffset((offset) => offset + pageSize)}
                        >
                          Next
                        </button>
                      </div>
                    )}
                  </>
                ) : (
                  <Empty>
                    {employeeSearch.trim() ? 'No matching employees.' : 'No employee records yet.'}
                  </Empty>
                ))}
            </section>
          )}
          {configure && employeeId && (
            <button
              className="secondary leave-employee-back"
              type="button"
              onClick={() => setEmployeeId('')}
            >
              <ArrowLeft size={16} aria-hidden="true" /> Back to employees
            </button>
          )}
          {employeeId && (
            <div className="leave-employee-detail">
              {selectedEmployeeName && (
                <h2 className="leave-employee-name">{selectedEmployeeName}</h2>
              )}
              <div className="leave-employee-layout">
                <section className="card leave-application">
                  <h2>
                    {employeeId === session.employeeId
                      ? 'Apply for leave'
                      : 'Apply on behalf of employee'}
                  </h2>
                  <Loading error={policies.error} loading={policies.loading} />
                  {policies.data && activePolicies.length === 0 && (
                    <Empty>No active leave policies are available.</Empty>
                  )}
                  {activePolicies.length > 0 && (
                    <ActionForm
                      key={employeeId}
                      submit="Submit application"
                      onSave={async (data) => {
                        const start = field(data, 'start');
                        const end = field(data, 'end');
                        if (end < start)
                          throw Error('The end date must be on or after the start date.');
                        await api(
                          '/leave/requests' +
                            (employeeId !== session.employeeId ? '?employeeId=' + employeeId : ''),
                          'POST',
                          {
                            policyId: field(data, 'policyId'),
                            start,
                            end,
                            reason: field(data, 'reason'),
                            evidenceId: optional(data, 'evidenceId'),
                          },
                        );
                        reload();
                      }}
                    >
                      <label className="leave-application-wide">
                        Leave policy
                        <select name="policyId" required>
                          <option value="">Choose policy</option>
                          {activePolicies.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name}
                            </option>
                          ))}
                        </select>
                      </label>
                      <TextField name="start" label="Start date" type="date" />
                      <TextField name="end" label="End date" type="date" />
                      <label className="leave-application-wide">
                        Reason
                        <textarea name="reason" rows={3} required />
                      </label>
                      <label className="leave-application-wide">
                        Supporting evidence
                        <select name="evidenceId">
                          <option value="">No evidence attached</option>
                          {evidence.data
                            ?.filter((d) => d.kind === 'LeaveEvidence')
                            .map((d) => (
                              <option key={d.id} value={d.id}>
                                {d.name}
                              </option>
                            ))}
                        </select>
                      </label>
                      <div className="leave-application-wide">
                        <small>
                          If the policy requires evidence, upload it under Documents in the
                          employee’s record first.
                        </small>
                        <Loading error={evidence.error} loading={evidence.loading} />
                      </div>
                    </ActionForm>
                  )}
                </section>
                <section className="card leave-balance-panel">
                  <header>
                    <h2>Leave balances</h2>
                    <span>{year}</span>
                  </header>
                  <Loading error={balances.error} loading={balances.loading} />
                  {balances.data &&
                    (balances.data.length ? (
                      <dl>
                        {balances.data.map((balance) => (
                          <div key={balance.policyId}>
                            <dt>
                              {policies.data?.find((policy) => policy.id === balance.policyId)
                                ?.name ??
                                balance.policy ??
                                balance.name}
                            </dt>
                            <dd>
                              {!balance.configured
                                ? 'Not allocated'
                                : balance.unlimited
                                  ? 'Unlimited'
                                  : balance.available == null
                                    ? 'Unavailable'
                                    : balance.available +
                                      (balance.available === 1 ? ' day' : ' days')}
                            </dd>
                          </div>
                        ))}
                      </dl>
                    ) : (
                      <Empty>No leave balances for {year}.</Empty>
                    ))}
                </section>
              </div>
            </div>
          )}
        </>
      )}
      {section === 'calendar' && <LeaveCalendar session={session} />}
      {section === 'requests' && (
        <section className="card">
          <h2>{review ? 'Applications & decisions' : 'My leave requests'}</h2>
          <Loading
            error={requests.error || policies.error}
            loading={requests.loading || policies.loading}
          />
          {requests.data?.items.map((row) => (
            <article className="leave-request" key={row.id}>
              <div>
                <strong>
                  {name(row.employeeId)} ·{' '}
                  {policies.data?.find((p) => p.id === row.policyId)?.name ?? 'Leave'}
                </strong>
                <p>
                  {row.start} — {row.end} · {row.days} working days
                </p>
                <p>{row.reason}</p>
                <span className="leave-request-status" data-status={row.status}>
                  {row.status}
                </span>
                {['Pending', 'Cancellation pending'].includes(row.status) && row.stage && (
                  <span className="leave-request-stage">{row.stage}</span>
                )}
              </div>
              {review &&
                row.employeeId !== session.employeeId &&
                ['Pending', 'Cancellation pending'].includes(row.status) &&
                (row.stage !== 'HR' || configure) && (
                  <details className="leave-request-action">
                    <summary>Review request</summary>
                    <ActionForm
                      submit="Record decision"
                      onSave={async (data) => {
                        await api('/leave/requests/' + row.id + '/review', 'POST', {
                          status: field(data, 'status'),
                          note: field(data, 'note'),
                          concurrencyStamp: row.concurrencyStamp,
                        });
                        reload();
                      }}
                    >
                      <label>
                        Decision
                        <select name="status">
                          <option>Approved</option>
                          <option>Rejected</option>
                        </select>
                      </label>
                      <TextField name="note" label="Decision reason" />
                    </ActionForm>
                  </details>
                )}
              {(row.employeeId === session.employeeId || configure) && row.status === 'Pending' && (
                <details className="leave-request-action">
                  <summary>Withdraw request</summary>
                  <ActionForm
                    submit="Withdraw request"
                    onSave={async () => {
                      await api(
                        '/leave/requests/' + row.id + '/withdraw',
                        'POST',
                        row.concurrencyStamp,
                      );
                      reload();
                    }}
                  >
                    <p>This withdraws the pending application.</p>
                  </ActionForm>
                </details>
              )}
              {row.employeeId === session.employeeId &&
                row.status === 'Approved' &&
                row.start > today() && (
                  <details className="leave-request-action">
                    <summary>Request cancellation</summary>
                    <ActionForm
                      submit="Request cancellation"
                      onSave={async () => {
                        await api(
                          '/leave/requests/' + row.id + '/cancel',
                          'POST',
                          row.concurrencyStamp,
                        );
                        reload();
                      }}
                    >
                      <p>Cancellation follows the original approval stages.</p>
                    </ActionForm>
                  </details>
                )}
            </article>
          ))}
          {requests.data?.totalCount === 0 && <Empty>No leave applications.</Empty>}
          {(requests.data?.totalCount ?? 0) > pageSize && (
            <div className="form-actions">
              <button
                className="secondary"
                disabled={offset === 0}
                onClick={() => setOffset((n) => n - pageSize)}
              >
                Previous
              </button>
              <span>{requests.data?.totalCount ?? 0} requests</span>
              <button
                className="secondary"
                disabled={offset + pageSize >= (requests.data?.totalCount ?? 0)}
                onClick={() => setOffset((n) => n + pageSize)}
              >
                Next
              </button>
            </div>
          )}
        </section>
      )}
      {configure && section === 'setup' && (
        <>
          <section className="card leave-rule-panel">
            <header>
              <div>
                <h2>Leave types</h2>
                <p>
                  Set the balances, evidence requirements and approval steps MataHR uses for leave
                  requests.
                </p>
              </div>
              {!ruleEditor && (
                <button
                  type="button"
                  className="primary"
                  onClick={() => {
                    setRuleNotice('');
                    setRuleEditor('new');
                  }}
                >
                  Add leave type
                </button>
              )}
            </header>
            <Loading error={policies.error} loading={policies.loading} />
            {ruleNotice && <p role="status">{ruleNotice}</p>}
            {policies.data &&
              (activePolicies.length > 0 ? (
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th scope="col">Leave type</th>
                        <th scope="col">Pay</th>
                        <th scope="col">Annual allowance</th>
                        <th scope="col">Approvals</th>
                        <th scope="col">Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {activePolicies.map((policy) => (
                        <tr key={policy.id}>
                          <td>
                            <strong>{policy.name}</strong>
                            <small>Version {policy.version}</small>
                          </td>
                          <td>{policy.paid ? 'Paid' : 'Unpaid'}</td>
                          <td>{policy.limited ? policy.annualDays + ' days' : 'Unlimited'}</td>
                          <td>{policy.requiresHr ? 'Manager, then HR' : 'Manager'}</td>
                          <td>
                            <button
                              className="secondary"
                              type="button"
                              aria-label={'Edit rules for ' + policy.name}
                              onClick={() => {
                                setRuleNotice('');
                                setRuleEditor(policy);
                              }}
                            >
                              Edit rules
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <Empty>No active leave types yet.</Empty>
              ))}
            {ruleEditor && (
              <div className="leave-rule-editor">
                <header>
                  <h3>{rule ? 'Edit ' + rule.name + ' rules' : 'Add leave type'}</h3>
                  <button className="secondary" type="button" onClick={() => setRuleEditor(null)}>
                    Cancel
                  </button>
                </header>
                {rule && (
                  <p>
                    Saving creates a new version for future applications. Limited balances must be
                    allocated again for the new version.
                  </p>
                )}
                <ActionForm
                  key={rule?.id ?? 'new'}
                  submit={rule ? 'Save new version' : 'Add leave type'}
                  onSave={async (data) => {
                    const leaveTypeName = field(data, 'name');
                    if (
                      !rule &&
                      policies.data?.some(
                        (policy) => policy.name.toLowerCase() === leaveTypeName.toLowerCase(),
                      )
                    ) {
                      throw Error(
                        'This leave type already exists. Use Edit rules to create a new version.',
                      );
                    }
                    await api('/leave/policies', 'POST', {
                      name: leaveTypeName,
                      paid: data.has('paid'),
                      limited: data.has('limited'),
                      annualDays: number(data, 'annualDays'),
                      monthlyAccrual: data.has('monthlyAccrual'),
                      carryLimit: number(data, 'carryLimit'),
                      noticeDays: number(data, 'noticeDays'),
                      evidenceAfter: number(data, 'evidenceAfter'),
                      requiresHr: data.has('requiresHr'),
                    });
                    setRuleNotice(rule ? 'New rule version saved.' : 'Leave type added.');
                    setRuleEditor(null);
                    policies.reload();
                  }}
                >
                  <label>
                    Leave type name
                    <input
                      name="name"
                      required
                      maxLength={160}
                      readOnly={!!rule}
                      defaultValue={rule?.name}
                    />
                  </label>
                  <TextField
                    label="Annual allowance (days)"
                    name="annualDays"
                    type="number"
                    value={rule?.annualDays ?? 21}
                  />
                  <TextField
                    label="Maximum carry-over (days)"
                    name="carryLimit"
                    type="number"
                    value={rule?.carryLimit ?? 5}
                  />
                  <TextField
                    label="Minimum notice (days)"
                    name="noticeDays"
                    type="number"
                    value={rule?.noticeDays ?? 0}
                  />
                  <label>
                    Evidence required from (working days)
                    <input
                      type="number"
                      name="evidenceAfter"
                      min={0}
                      required
                      defaultValue={rule?.evidenceAfter ?? 0}
                    />
                    <small>Use 0 for no automatic evidence requirement.</small>
                  </label>
                  <div className="leave-rule-options">
                    {(
                      [
                        ['paid', 'Paid leave', true],
                        ['limited', 'Track a limited balance', true],
                        ['monthlyAccrual', 'Accrue balance monthly', false],
                        ['requiresHr', 'Require HR approval after manager review', false],
                      ] as const
                    ).map(([key, label, initial]) => (
                      <label className="app-check" key={key}>
                        <input name={key} type="checkbox" defaultChecked={rule?.[key] ?? initial} />
                        {label}
                      </label>
                    ))}
                  </div>
                </ActionForm>
              </div>
            )}
          </section>
          <details className="card leave-setup-action">
            <summary>Adjust employee balances</summary>
            <ActionForm
              submit="Save allocation"
              onSave={async (data) => {
                await api('/leave/entitlements', 'PUT', {
                  employeeId: field(data, 'employeeId'),
                  policyId: field(data, 'policyId'),
                  year: number(data, 'year'),
                  allocation: number(data, 'allocation'),
                  carry: number(data, 'carry'),
                  adjustment: number(data, 'adjustment'),
                  reason: field(data, 'reason'),
                });
                reload();
              }}
            >
              <label>
                Employee
                <select name="employeeId" required defaultValue={employeeId}>
                  <option value="">Choose…</option>
                  {people.data?.items.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Leave type
                <select name="policyId" required>
                  <option value="">Choose…</option>
                  {policies.data?.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} · v{p.version}
                    </option>
                  ))}
                </select>
              </label>
              <TextField name="year" label="Year" type="number" value={today().slice(0, 4)} />
              <TextField name="allocation" label="Allocation" type="number" value={21} />
              <TextField name="carry" label="Carry over" type="number" value={0} />
              <TextField name="adjustment" label="Adjustment" type="number" value={0} />
              <TextField name="reason" label="Reason for adjustment" />
            </ActionForm>
          </details>
          <details className="card leave-setup-action">
            <summary>Add a holiday</summary>
            <ActionForm
              submit="Save holiday"
              onSave={async (data) => {
                await api('/leave/holidays', 'POST', {
                  date: field(data, 'date'),
                  name: field(data, 'name'),
                });
                balances.reload();
              }}
            >
              <TextField name="date" label="Date" type="date" />
              <TextField name="name" label="Holiday name" />
            </ActionForm>
          </details>
        </>
      )}
    </>
  );
}

type CalendarEntry = {
  id: string;
  employeeName: string;
  department: string | null;
  start: string;
  end: string;
  leaveDates: string[];
  status: string;
};

const calendarDate = new Intl.DateTimeFormat('en-ZA', {
  dateStyle: 'medium',
  timeZone: 'UTC',
});
const displayCalendarDate = (day: string) => calendarDate.format(new Date(day + 'T00:00:00Z'));

function LeaveCalendar({ session }: { session: Session }) {
  const [month, setMonth] = useState(() => today().slice(0, 7));
  const [department, setDepartment] = useState('');
  const [offset, setOffset] = useState(0);
  const organisation = useApi<Structure>(
    can(session, 'Leave.Review') && can(session, 'Organisation.Read')
      ? '/organisation/structure'
      : null,
  );
  const [year, monthNumber] = month.split('-').map(Number);
  const lastDay = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
  const from = month + '-01';
  const to = month + '-' + lastDay;
  const calendar = useApi<Page<CalendarEntry>>(
    '/leave/calendar?from=' +
      from +
      '&to=' +
      to +
      '&maxResultCount=' +
      pageSize +
      '&skipCount=' +
      offset +
      (department ? '&departmentId=' + department : ''),
  );
  const total = calendar.data?.totalCount ?? 0;

  return (
    <section className="card leave-employee-list">
      <header>
        <div>
          <h2>Leave calendar</h2>
          <p>Approved leave for the selected month.</p>
        </div>
        <div className="leave-calendar-controls">
          <label>
            Month
            <input
              type="month"
              min="2000-01"
              max="2100-12"
              value={month}
              onChange={(event) => {
                if (event.target.value) {
                  setMonth(event.target.value);
                  setOffset(0);
                }
              }}
            />
          </label>
          {!!organisation.data?.departments.length && (
            <label>
              Department
              <select
                value={department}
                onChange={(event) => {
                  setDepartment(event.target.value);
                  setOffset(0);
                }}
              >
                <option value="">All departments</option>
                {organisation.data.departments.map((team) => (
                  <option key={team.id} value={team.id}>
                    {team.name}
                    {organisation.data?.branches.find((branch) => branch.id === team.branchId)?.name
                      ? ' · ' +
                        organisation.data.branches.find((branch) => branch.id === team.branchId)
                          ?.name
                      : ''}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
      </header>
      <Loading error={calendar.error} loading={calendar.loading} />
      {calendar.data &&
        (calendar.data.items.length ? (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th scope="col">Employee</th>
                  <th scope="col">Department</th>
                  <th scope="col">Leave period</th>
                  <th scope="col">Working days this month</th>
                  <th scope="col">Status</th>
                </tr>
              </thead>
              <tbody>
                {calendar.data.items.map((entry) => (
                  <tr key={entry.id}>
                    <td>{entry.employeeName}</td>
                    <td>{entry.department ?? 'Unassigned'}</td>
                    <td>
                      {displayCalendarDate(entry.start)} – {displayCalendarDate(entry.end)}
                    </td>
                    <td>{entry.leaveDates.length}</td>
                    <td>{entry.status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty>No approved leave for this selection.</Empty>
        ))}
      {total > pageSize && (
        <div className="form-actions">
          <button
            type="button"
            className="secondary"
            disabled={!offset}
            onClick={() => setOffset(offset - pageSize)}
          >
            Previous
          </button>
          <span>
            {offset + 1}–{offset + (calendar.data?.items.length ?? 0)} of {total}
          </span>
          <button
            type="button"
            className="secondary"
            disabled={offset + pageSize >= total}
            onClick={() => setOffset(offset + pageSize)}
          >
            Next
          </button>
        </div>
      )}
    </section>
  );
}
