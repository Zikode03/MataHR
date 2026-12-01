import { useMemo, useState } from 'react';
import { Building2, BriefcaseBusiness, Layers, Network, Plus } from 'lucide-react';
import './organisation-directory.css';
import { OrganisationChart } from './OrganisationChart';
import type { ChartRecord, Org } from './types';

import { api, can, message, useApi, type Session } from '../../shared/api';
import type { Employee } from '../employees/types';
import type { Structure } from './apiTypes';

import { ActionForm, Empty, field, Loading, TextField } from '../../shared/ui';
// The API stores normalised records. The canvas uses a drawing model, so adapt at this boundary.
function adapt(source: Structure): Org {
  const positions: Org['chartLayout'] = {
    positions: {},
    company: source.company ?? { x: 400, y: 0 },
    routes: {},
  };
  for (const item of source.layout) {
    positions.positions[item.employeeId] = { x: item.x, y: item.y };
    try {
      const points = JSON.parse(item.connector);
      if (points[0])
        positions.routes![item.employeeId] = {
          manager: source.employees.find((e) => e.id === item.employeeId)?.managerId ?? '',
          point: points[0],
        };
    } catch {
      /* Old routes without points use automatic connectors. */
    }
  }
  return {
    branches: source.branches.map(({ id, name, location }) => ({
      id,
      name,
      address: location ?? '',
    })),
    departments: source.departments.map((d) => ({ id: d.id, name: d.name, branch: d.branchId })),
    positions: source.positions.map((p) => ({
      id: p.id,
      name: p.name,
      department: p.departmentId,
    })),
    assignments: source.employees.map((e) => ({
      employee: e.id,
      position: e.positionId ?? '',
      manager: e.managerId ?? '',
    })),
    chartLayout: source.layout.length || source.company ? positions : undefined,
  };
}
export function OrganisationPage({ session }: { session: Session }) {
  const query = useApi<Structure>('/organisation/structure'),
    [busy, setBusy] = useState(false),
    [feedback, setFeedback] = useState(''),
    [tab, setTab] = useState<'chart' | 'branches' | 'departments' | 'positions'>('chart');
  const org = useMemo(() => (query.data ? adapt(query.data) : null), [query.data]);
  const write = can(session, 'Organisation.Write');
  const rows: ChartRecord[] =
    query.data?.employees.map((e) => ({
      id: e.id,
      status: e.active ? 'Active' : 'Exited',
      values: [
        e.number,
        e.name,
        query.data?.departments.find(
          (d) => d.id === query.data?.positions.find((p) => p.id === e.positionId)?.departmentId,
        )?.name ?? '',
        query.data?.positions.find((p) => p.id === e.positionId)?.name ?? '',
        '',
      ],
    })) ?? [];
  async function save(next: Org) {
    if (!query.data || busy || !write) return;
    setBusy(true);
    setFeedback('Saving organisation…');
    try {
      const source = query.data,
        ids = new Map<string, string>();
      // Positions created in the chart have local IDs. Resolve their database IDs before assigning people.
      for (const position of next.positions.filter(
        (p) => !source.positions.some((old) => old.id === p.id),
      )) {
        const saved = await api<{ id: string }>('/organisation/positions', 'POST', {
          name: position.name,
          departmentId: position.department,
        });
        ids.set(position.id, saved.id);
      }
      for (const assignment of next.assignments) {
        const employee = source.employees.find((e) => e.id === assignment.employee);
        if (!employee) continue;
        const positionId = ids.get(assignment.position) || assignment.position || null;
        const managerId = assignment.manager || null;
        if (positionId !== employee.positionId || managerId !== employee.managerId)
          await api<Employee>('/organisation/assignments', 'PUT', {
            employeeId: employee.id,
            positionId,
            managerId,
            concurrencyStamp: employee.concurrencyStamp,
          });
      }
      if (next.chartLayout) {
        await api(
          '/organisation/layout',
          'PUT',
          source.employees
            .filter((e) => next.chartLayout?.positions[e.id])
            .map((e) => ({
              employeeId: e.id,
              ...next.chartLayout!.positions[e.id],
              connector: JSON.stringify(
                next.chartLayout?.routes?.[e.id] ? [next.chartLayout.routes[e.id].point] : [],
              ),
            })),
        );
        await api('/organisation/canvas', 'PUT', next.chartLayout.company);
      }
      setFeedback('Organisation saved.');
    } catch (error) {
      setFeedback(message(error));
    } finally {
      setBusy(false);
      // A chart save spans several endpoints. Reload even after a failure to show what actually persisted.
      query.reload();
    }
  }
  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow">PEOPLE / ORGANISATION</div>
          <h1>Organisation</h1>
          <p>
            {write
              ? 'Arrange your organisation and maintain reporting lines.'
              : 'Your organisation and reporting relationships.'}
          </p>
        </div>
      </div>
      <Loading error={query.error} loading={query.loading} />
      {feedback && (
        <p role="status" className="notice">
          {feedback}
        </p>
      )}
      {write && (
        <nav className="organisation-section-nav" aria-label="Organisation sections">
          {(
            [
              { id: 'branches', label: 'Branches', icon: Building2 },
              { id: 'departments', label: 'Departments', icon: Layers },
              { id: 'positions', label: 'Positions', icon: BriefcaseBusiness },
              { id: 'chart', label: 'Organisation chart', icon: Network },
            ] as const
          ).map(({ id, label, icon: Icon }) => (
            <button key={id} type="button" aria-pressed={tab === id} onClick={() => setTab(id)}>
              <Icon size={17} aria-hidden="true" />
              {label}
            </button>
          ))}
        </nav>
      )}
      {query.data && org && (
        <>
          {write && tab === 'chart' ? (
            <div className={busy ? 'app-disabled' : ''} aria-busy={busy}>
              <OrganisationChart
                org={org}
                setOrg={(next) => void save(next)}
                employees={rows}
                companyName="Matateni Technologies"
                onManage={setTab}
              />
            </div>
          ) : !write ? (
            <section className="card">
              <h2>Reporting structure</h2>
              {!query.data.employees.length ? (
                <Empty>No employees are linked to your workspace.</Empty>
              ) : (
                <ReadOnlyTree structure={query.data} />
              )}
            </section>
          ) : tab !== 'chart' ? (
            <OrganisationDirectory
              key={tab}
              tab={tab}
              structure={query.data}
              reload={query.reload}
            />
          ) : null}
        </>
      )}
    </>
  );
}

const directorySections = {
  branches: { heading: 'Branches', item: 'branch', icon: Building2 },
  departments: { heading: 'Departments', item: 'department', icon: Layers },
  positions: { heading: 'Positions', item: 'position', icon: BriefcaseBusiness },
} as const;

function OrganisationDirectory({
  tab,
  structure,
  reload,
}: {
  tab: keyof typeof directorySections;
  structure: Structure;
  reload: () => void;
}) {
  const [adding, setAdding] = useState(false);
  const [notice, setNotice] = useState('');
  const [unfilledOnly, setUnfilledOnly] = useState(false);
  const { heading, item, icon: Icon } = directorySections[tab];
  const branches = new Map(structure.branches.map((branch) => [branch.id, branch.name]));
  const departments = new Map(
    structure.departments.map((department) => [department.id, department]),
  );
  const parents = tab === 'departments' ? structure.branches : structure.departments;
  const needsParent = tab !== 'branches';
  const parentLabel = tab === 'departments' ? 'Branch' : 'Department';
  const parentMissing = needsParent && !parents.length;
  // A position may have several active employees assigned to it.
  const assignments = new Map<string, number>();
  for (const employee of structure.employees) {
    if (employee.active && employee.positionId) {
      assignments.set(employee.positionId, (assignments.get(employee.positionId) ?? 0) + 1);
    }
  }
  const rows = structure[tab]
    .filter((row) => tab !== 'positions' || !unfilledOnly || !assignments.has(row.id))
    .sort((a, b) => a.name.localeCompare(b.name));

  return (
    <section className="organisation-directory" aria-label={heading}>
      <header>
        <h2>
          {heading} <small>{structure[tab].length}</small>
        </h2>
        <button
          className={adding ? 'secondary' : 'primary'}
          type="button"
          aria-expanded={adding}
          disabled={parentMissing}
          onClick={() => {
            setNotice('');
            setAdding(!adding);
          }}
        >
          {!adding && <Plus size={16} aria-hidden="true" />}
          {adding ? 'Cancel' : 'Add ' + item}
        </button>
      </header>
      {tab === 'positions' && structure.positions.length > 0 && (
        <label className="organisation-directory-filter">
          <input
            type="checkbox"
            checked={unfilledOnly}
            onChange={(event) => setUnfilledOnly(event.target.checked)}
          />
          Show unfilled positions only
        </label>
      )}
      {parentMissing && (
        <p className="organisation-directory-note">
          Create a {parentLabel.toLowerCase()} before adding a {item}.
        </p>
      )}
      {notice && (
        <p className="organisation-directory-note" role="status">
          {notice}
        </p>
      )}
      {adding && !parentMissing && (
        <div className="organisation-directory-editor">
          <ActionForm
            submit={'Save ' + item}
            onSave={async (data) => {
              const location = field(data, 'location');
              if (tab === 'branches' && !location) throw Error('Enter the branch location.');
              await api('/organisation/' + tab, 'POST', {
                name: field(data, 'name'),
                ...(tab === 'branches' ? { location } : {}),
                ...(tab === 'departments' ? { branchId: field(data, 'parent') } : {}),
                ...(tab === 'positions' ? { departmentId: field(data, 'parent') } : {}),
              });
              setNotice(item[0].toUpperCase() + item.slice(1) + ' added.');
              setAdding(false);
              reload();
            }}
          >
            <TextField name="name" label={item[0].toUpperCase() + item.slice(1) + ' name'} />
            {tab === 'branches' && (
              <label>
                Location
                <input
                  name="location"
                  required
                  maxLength={250}
                  placeholder="Street address or city and province"
                />
              </label>
            )}
            {needsParent && (
              <label>
                {parentLabel}
                <select name="parent" required defaultValue="">
                  <option value="" disabled>
                    Choose a {parentLabel.toLowerCase()}
                  </option>
                  {parents.map((parent) => (
                    <option value={parent.id} key={parent.id}>
                      {parent.name}
                      {'branchId' in parent &&
                      typeof parent.branchId === 'string' &&
                      branches.has(parent.branchId)
                        ? ' · ' + branches.get(parent.branchId)
                        : ''}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </ActionForm>
        </div>
      )}
      {rows.length ? (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th scope="col">Name</th>
                {tab === 'branches' && <th scope="col">Location</th>}
                {tab === 'positions' && <th scope="col">Department</th>}
                {needsParent && <th scope="col">Branch</th>}
                {tab === 'positions' && <th scope="col">Active assignments</th>}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const department =
                  'departmentId' in row ? departments.get(row.departmentId) : undefined;
                const branchId = 'branchId' in row ? row.branchId : department?.branchId;
                return (
                  <tr key={row.id}>
                    <td>
                      <span className="organisation-directory-name">
                        <Icon size={18} aria-hidden="true" />
                        {row.name}
                      </span>
                    </td>
                    {tab === 'branches' && (
                      <td>
                        {'location' in row
                          ? row.location || 'Location not recorded'
                          : 'Location not recorded'}
                      </td>
                    )}
                    {tab === 'positions' && <td>{department?.name ?? 'Unavailable'}</td>}
                    {needsParent && (
                      <td>
                        {branchId ? (branches.get(branchId) ?? 'Unavailable') : 'Unavailable'}
                      </td>
                    )}
                    {tab === 'positions' && <td>{assignments.get(row.id) ?? 'Unfilled'}</td>}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="organisation-directory-empty">
          <Empty>{unfilledOnly ? 'No unfilled positions.' : 'No ' + tab + ' yet.'}</Empty>
        </div>
      )}
    </section>
  );
}

function ReadOnlyTree({ structure }: { structure: Structure }) {
  const people = structure.employees.filter((e) => e.active),
    ids = new Set(people.map((e) => e.id));
  function node(person: (typeof people)[number], seen: Set<string>): React.ReactNode {
    if (seen.has(person.id)) return null;
    const next = new Set([...seen, person.id]),
      children = people.filter((e) => e.managerId === person.id);
    return (
      <li key={person.id}>
        <article>
          <strong>{person.name}</strong>
          <span>
            {structure.positions.find((p) => p.id === person.positionId)?.name ??
              'Position not assigned'}
          </span>
          <small>{person.number}</small>
        </article>
        {children.length > 0 && <ul>{children.map((child) => node(child, next))}</ul>}
      </li>
    );
  }
  return (
    <div className="app-tree" role="region" aria-label="Organisation reporting chart" tabIndex={0}>
      <article className="app-tree-company">
        <strong>Matateni Technologies</strong>
      </article>
      <ul>
        {people
          .filter((e) => !e.managerId || !ids.has(e.managerId))
          .map((root) => node(root, new Set()))}
      </ul>
    </div>
  );
}
