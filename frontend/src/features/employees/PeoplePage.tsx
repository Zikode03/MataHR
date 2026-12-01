import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  isLetterheadImage,
  letterheadPath,
  type LetterheadSettings,
} from '../organisation/letterheads';
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  FileText,
  Plus,
  Printer,
  Search,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import './employee-directory.css';

import { api, useApi, can, download, today, type Session, type Page } from '../../shared/api';
import type { Employee } from './types';
import type { Structure } from '../organisation/apiTypes';

import { ActionForm, TextField, field, optional, Loading, Empty } from '../../shared/ui';
const pageSize = 25;
const contractStages: Record<string, { label: string; next?: string; action?: string }> = {
  Draft: { label: 'Draft', next: 'InReview', action: 'Submit for review' },
  InReview: { label: 'In review', next: 'Approved', action: 'Approve contract' },
  Approved: { label: 'Approved', next: 'AwaitingSignature', action: 'Mark awaiting signature' },
  AwaitingSignature: {
    label: 'Awaiting signature',
    next: 'Signed',
    action: 'Record signed contract',
  },
  Signed: { label: 'Signed' },
};
const recordSections = ['Overview', 'Documents', 'Contracts', 'History'] as const;
const employmentDate = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeZone: 'UTC' });
const contractTypes = ['Permanent', 'Fixed term', 'Internship', 'Part-time', 'Consultancy'];

type Document = {
  id: string;
  name: string;
  kind: string;
  size: number;
  verified: boolean;
  expires: string | null;
};
type Contract = {
  id: string;
  reference: string;
  start: string;
  end: string | null;
  status: string;
  documentId: string | null;
  concurrencyStamp: string;
};
// The directory is broader than the confidential tabs. Only fetch those tabs for the employee or an authorised editor.
export function PeoplePage({ session }: { session: Session }) {
  const [search, setSearch] = useState(''),
    [offset, setOffset] = useState(0),
    [selected, setSelected] = useState<string | null>(null),
    [editing, setEditing] = useState(false),
    [recordSection, setRecordSection] = useState<(typeof recordSections)[number]>('Overview');
  const people = useApi<Page<Employee>>(
    '/employees?maxResultCount=' +
      pageSize +
      '&skipCount=' +
      offset +
      '&search=' +
      encodeURIComponent(search.trim()),
  );
  const structure = useApi<Structure>('/organisation/structure');
  const employee = useApi<Employee>(selected ? '/employees/' + selected : null),
    docs = useApi<Document[]>(
      selected && (can(session, 'People.Write') || selected === session.employeeId)
        ? '/documents?employeeId=' + selected
        : null,
    ),
    contracts = useApi<Contract[]>(
      selected && (can(session, 'People.Write') || selected === session.employeeId)
        ? '/employees/' + selected + '/contracts'
        : null,
    );
  const history = useApi<
    {
      id: string;
      effectiveDate: string;
      description: string;
      beforeStateJson: string;
      afterStateJson: string;
    }[]
  >(
    selected && (can(session, 'People.Write') || selected === session.employeeId)
      ? '/employees/' + selected + '/history'
      : null,
  );
  const write = can(session, 'People.Write');
  const contractType = employee.data?.contractType || 'Permanent';
  const letterheads = useApi<LetterheadSettings>(
    write && recordSection === 'Contracts' ? letterheadPath : null,
  );
  const positions = structure.data?.positions ?? [];
  const departmentNames = new Map(structure.data?.departments.map(({ id, name }) => [id, name]));
  const positionOptions = positions
    .map(({ id, name, departmentId }) => ({
      id,
      label: departmentNames.has(departmentId)
        ? name + ' · ' + departmentNames.get(departmentId)
        : name,
    }))
    .sort((a, b) => a.label.localeCompare(b.label));
  const canReadRecordSections = write || selected === session.employeeId;
  const profile = employee.data;
  const status =
    profile &&
    (profile.exited && profile.exited <= today()
      ? 'Exited'
      : profile.started > today()
        ? 'Upcoming'
        : 'Active');
  const selectedPosition = employee.data?.positionId ?? '';
  function refresh() {
    people.reload();
    employee.reload();
    history.reload();
  }
  const directoryTitle = write
    ? 'Employees'
    : session.roles.includes('Manager')
      ? 'Team directory'
      : 'My profile';
  const total = people.data?.totalCount ?? 0;
  const rows = people.data?.items ?? [];
  const isSearching = search.trim().length > 0;

  function updateSearch(value: string) {
    setSearch(value);
    setOffset(0);
  }

  function startEmployee() {
    setSelected(null);
    setEditing(true);
  }

  return (
    <>
      {!selected && !editing ? (
        <div className="employee-directory">
          <header className="employee-directory-heading">
            <h1>{directoryTitle}</h1>
            {write && (
              <button className="primary" type="button" onClick={startEmployee}>
                <UserPlus size={17} aria-hidden="true" /> Add employee
              </button>
            )}
          </header>
          <section className="employee-directory-panel" aria-label="Employee directory">
            <div className="employee-directory-toolbar">
              <div className="employee-directory-search">
                <Search size={18} aria-hidden="true" />
                <input
                  type="search"
                  aria-label="Search by name, employee number or email"
                  value={search}
                  onChange={(event) => updateSearch(event.target.value)}
                  placeholder="Search name, number or email"
                />
                {search && (
                  <button
                    type="button"
                    aria-label="Clear employee search"
                    onClick={() => updateSearch('')}
                  >
                    <X size={16} aria-hidden="true" />
                  </button>
                )}
              </div>
              {people.data && (
                <span className="employee-directory-count" aria-live="polite">
                  {total}{' '}
                  {isSearching
                    ? total === 1
                      ? 'match'
                      : 'matches'
                    : total === 1
                      ? 'employee'
                      : 'employees'}
                </span>
              )}
            </div>
            <Loading error={people.error} loading={people.loading} />
            {people.data &&
              (rows.length ? (
                <>
                  <div className="table-wrap">
                    <table>
                      <thead>
                        <tr>
                          <th scope="col">Employee</th>
                          <th scope="col">Work email</th>
                          <th scope="col">Employment</th>
                        </tr>
                      </thead>
                      <tbody>
                        {rows.map((person) => (
                          <tr key={person.id}>
                            <td>
                              <button
                                className="employee-directory-person"
                                type="button"
                                onClick={() => setSelected(person.id)}
                              >
                                <span className="employee-directory-avatar" aria-hidden="true">
                                  {person.name
                                    .trim()
                                    .split(/\s+/)
                                    .slice(0, 2)
                                    .map((part) => part[0])
                                    .join('')
                                    .toUpperCase()}
                                </span>
                                <span>
                                  <strong>{person.name}</strong>
                                  <small>{person.number}</small>
                                </span>
                                <ChevronRight size={16} aria-hidden="true" />
                              </button>
                            </td>
                            <td>{person.email || '—'}</td>
                            <td>
                              <span className="employee-directory-contract">
                                {person.contractType || 'Unspecified'}
                              </span>
                              {person.exited && (
                                <small className="employee-directory-exit">
                                  Exit date {person.exited}
                                </small>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {total > pageSize && (
                    <footer className="employee-directory-pagination">
                      <span>
                        {offset + 1}–{offset + rows.length} of {total}
                      </span>
                      <div>
                        <button
                          className="secondary"
                          type="button"
                          disabled={offset === 0}
                          onClick={() => setOffset((n) => Math.max(0, n - pageSize))}
                        >
                          <ChevronLeft size={16} aria-hidden="true" /> Previous
                        </button>
                        <button
                          className="secondary"
                          type="button"
                          disabled={offset + pageSize >= total}
                          onClick={() => setOffset((n) => n + pageSize)}
                        >
                          Next <ChevronRight size={16} aria-hidden="true" />
                        </button>
                      </div>
                    </footer>
                  )}
                </>
              ) : (
                <div className="employee-directory-empty">
                  <span>
                    {isSearching ? (
                      <Search size={24} aria-hidden="true" />
                    ) : (
                      <Users size={24} aria-hidden="true" />
                    )}
                  </span>
                  <h2>{isSearching ? 'No matching employees' : 'No employee records yet'}</h2>
                  {isSearching ? (
                    <button className="secondary" type="button" onClick={() => updateSearch('')}>
                      Clear search
                    </button>
                  ) : (
                    write && <p>Use Add employee to create your first record.</p>
                  )}
                </div>
              ))}
          </section>
        </div>
      ) : (
        <button
          className="secondary employee-directory-back"
          type="button"
          onClick={() => {
            setSelected(null);
            setEditing(false);
            setRecordSection('Overview');
          }}
        >
          <ArrowLeft size={16} aria-hidden="true" /> Back to {directoryTitle.toLowerCase()}
        </button>
      )}
      {selected && <Loading error={employee.error} loading={employee.loading} />}
      {profile && selected && (
        <>
          <header className="employee-record-header">
            <div className="employee-record-identity">
              <span className="employee-directory-avatar" aria-hidden="true">
                {profile.name
                  .trim()
                  .split(/\s+/)
                  .slice(0, 2)
                  .map((part) => part[0])
                  .join('')
                  .toUpperCase()}
              </span>
              <div>
                <div className="employee-record-name">
                  <h1>{profile.name}</h1>
                  <span className="employee-record-status" data-active={status === 'Active'}>
                    {status}
                  </span>
                </div>
                <p>Employee no. {profile.number}</p>
              </div>
            </div>
            {write && (
              <button
                className="secondary"
                type="button"
                onClick={() => {
                  setRecordSection('Overview');
                  setEditing(!editing);
                }}
              >
                {editing ? 'Cancel edit' : 'Edit employee'}
              </button>
            )}
          </header>
          {canReadRecordSections && !editing && (
            <nav className="app-section-nav" aria-label="Employee record sections">
              {recordSections.map((section) => (
                <button
                  key={section}
                  type="button"
                  aria-pressed={recordSection === section}
                  onClick={() => setRecordSection(section)}
                >
                  {section}
                </button>
              ))}
            </nav>
          )}
          {recordSection === 'Overview' && !editing && (
            <section className="card employee-record-overview">
              <h2>Employment details</h2>
              <dl className="app-details">
                <div>
                  <dt>Work email</dt>
                  <dd>{profile.email || 'Not supplied'}</dd>
                </div>
                <div>
                  <dt>Start date</dt>
                  <dd>{employmentDate.format(new Date(profile.started + 'T00:00:00Z'))}</dd>
                </div>
                <div>
                  <dt>Position</dt>
                  <dd>
                    {positions.find((p) => p.id === profile.positionId)?.name ??
                      (profile.positionId ? 'Unavailable' : 'Not assigned')}
                  </dd>
                </div>
                <div>
                  <dt>Reports to</dt>
                  <dd>
                    {structure.data?.employees.find((p) => p.id === profile.managerId)?.name ??
                      (profile.managerId ? 'Unavailable' : 'No reporting manager')}
                  </dd>
                </div>
                <div>
                  <dt>Contract type</dt>
                  <dd>{profile.contractType}</dd>
                </div>
                {profile.exited && (
                  <div>
                    <dt>Exit date</dt>
                    <dd>{employmentDate.format(new Date(profile.exited + 'T00:00:00Z'))}</dd>
                  </div>
                )}
              </dl>
            </section>
          )}
        </>
      )}
      {editing && write && (!selected || employee.data) && (
        <section className="card">
          <ActionForm
            key={selected ?? 'new'}
            title={selected ? 'Edit employment details' : 'Create employee'}
            onSave={async (data) => {
              const saved = await api<Employee>(
                selected ? '/employees/' + selected : '/employees',
                selected ? 'PUT' : 'POST',
                {
                  number: field(data, 'number'),
                  name: field(data, 'name'),
                  email: field(data, 'email'),
                  started: field(data, 'started'),
                  exited: optional(data, 'exited'),
                  contractType: field(data, 'contractType'),
                  managerId: optional(data, 'managerId'),
                  positionId: optional(data, 'positionId'),
                  concurrencyStamp: employee.data?.concurrencyStamp,
                },
              );
              setSelected(saved.id);
              setEditing(false);
              refresh();
            }}
          >
            <TextField label="Employee number" name="number" value={employee.data?.number} />
            <TextField label="Full name" name="name" value={employee.data?.name} />
            <TextField
              label="Work email"
              name="email"
              type="email"
              required={false}
              value={employee.data?.email}
            />
            <TextField
              label="Start date"
              name="started"
              type="date"
              value={employee.data?.started ?? today()}
            />
            <TextField
              label="Exit date"
              name="exited"
              type="date"
              required={false}
              value={employee.data?.exited ?? ''}
            />
            <label>
              Contract type
              <select name="contractType" defaultValue={contractType} required>
                {/* Keep an existing custom value selectable when editing an older record. */}
                {!contractTypes.includes(contractType) && <option>{contractType}</option>}
                {contractTypes.map((type) => (
                  <option key={type}>{type}</option>
                ))}
              </select>
            </label>
            <div>
              <label>
                Position
                <select
                  name="positionId"
                  defaultValue={selectedPosition}
                  aria-describedby="employee-position-help"
                >
                  <option value="">Not assigned</option>
                  {/* Preserve the current assignment if the organisation list is unavailable. */}
                  {selectedPosition && !positions.some(({ id }) => id === selectedPosition) && (
                    <option value={selectedPosition}>Current position</option>
                  )}
                  {positionOptions.map(({ id, label }) => (
                    <option key={id} value={id}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <small id="employee-position-help">
                {structure.loading
                  ? 'Loading positions…'
                  : structure.error
                    ? 'Could not load positions.'
                    : positions.length === 0
                      ? 'No positions have been created yet.'
                      : 'Positions are managed in Organisation.'}{' '}
                {can(session, 'Organisation.Write') && (
                  <>
                    <a href="/organisation" target="_blank" rel="noopener">
                      Open Organisation
                    </a>
                    {' in a new tab, then choose Positions. '}
                    <button
                      type="button"
                      className="secondary"
                      onClick={structure.reload}
                      disabled={structure.loading}
                    >
                      Reload positions
                    </button>
                  </>
                )}
              </small>
            </div>
            <label>
              Reports to
              <select name="managerId" defaultValue={employee.data?.managerId ?? ''}>
                <option value="">Top level</option>
                {structure.data?.employees
                  .filter((p) => p.id !== selected)
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
              </select>
            </label>
          </ActionForm>
        </section>
      )}
      {selected && profile && canReadRecordSections && !editing && (
        <>
          {recordSection === 'Documents' && (
            <section className="card">
              <h2>Documents</h2>
              <Loading error={docs.error} loading={docs.loading} />
              {docs.data?.map((doc) => (
                <div className="app-document" key={doc.id}>
                  <span>
                    <strong>{doc.name}</strong>
                    <small>
                      {doc.kind} · {Math.ceil(doc.size / 1024)} KB ·{' '}
                      {doc.verified ? 'Verified' : 'Awaiting verification'}
                    </small>
                  </span>
                  <button
                    className="secondary"
                    onClick={async () => {
                      try {
                        download(await api('/documents/' + doc.id + '/download'));
                      } catch (error) {
                        window.alert(
                          error instanceof Error ? error.message : 'Unable to download document.',
                        );
                      }
                    }}
                  >
                    Download
                  </button>
                  {write && !doc.verified && (
                    <ActionForm
                      submit="Verify"
                      onSave={async (data) => {
                        await api('/documents/' + doc.id + '/verify', 'POST', {
                          purpose: field(data, 'purpose'),
                          attestation: field(data, 'attestation'),
                          signedOn: optional(data, 'signedOn'),
                        });
                        docs.reload();
                      }}
                    >
                      <label>
                        Evidence type
                        <select name="purpose">
                          <option>General</option>
                          <option>UnsignedContract</option>
                          <option>SignedContract</option>
                          <option>Payslip</option>
                        </select>
                      </label>
                      <TextField label="Verification note" name="attestation" />
                      <TextField
                        label="Signature date (signed contracts)"
                        name="signedOn"
                        type="date"
                        required={false}
                      />
                    </ActionForm>
                  )}
                </div>
              ))}
              {docs.data?.length === 0 && !docs.loading && <Empty>No accessible documents.</Empty>}
              {(write || selected === session.employeeId) && (
                <ActionForm
                  title="Upload employee document"
                  submit="Upload"
                  onSave={async (data) => {
                    const file = data.get('file');
                    if (!(file instanceof File) || file.size > 5 * 1024 * 1024)
                      throw Error('Choose a PDF, PNG or JPEG up to 5 MB.');
                    const contentBase64 = await new Promise<string>((resolve, reject) => {
                      const reader = new FileReader();
                      reader.onload = () => resolve(String(reader.result).split(',')[1]);
                      reader.onerror = () => reject(Error('Unable to read file.'));
                      reader.readAsDataURL(file);
                    });
                    await api('/documents', 'POST', {
                      employeeId: selected,
                      name: file.name,
                      contentType: file.type,
                      contentBase64,
                      kind: field(data, 'kind'),
                      employeeVisible: data.has('employeeVisible'),
                      expires: optional(data, 'expires'),
                    });
                    docs.reload();
                  }}
                >
                  <label>
                    File
                    <input
                      name="file"
                      type="file"
                      accept="application/pdf,image/png,image/jpeg"
                      required
                    />
                  </label>
                  <label>
                    Document kind
                    <select name="kind">
                      <option>Employee</option>
                      {write && <option>Contract</option>}
                      {can(session, 'Payroll.Manage') && <option>Payslip</option>}
                      <option value="LeaveEvidence">Leave evidence</option>
                    </select>
                  </label>
                  <TextField label="Expiry date" name="expires" type="date" required={false} />
                  <label className="app-check">
                    <input type="checkbox" name="employeeVisible" defaultChecked />
                    Visible to employee
                  </label>
                </ActionForm>
              )}
            </section>
          )}
          {recordSection === 'Contracts' && (
            <section className="card employee-contracts">
              {write && <Loading loading={letterheads.loading} error={letterheads.error} />}
              <h2>Employment contracts</h2>
              <Loading error={contracts.error} loading={contracts.loading} />
              {contracts.data?.length === 0 && <Empty>No contracts recorded.</Empty>}
              {contracts.data?.map((contract) => {
                const stage = contractStages[contract.status];
                const next = stage?.next;
                const needsEvidence = next === 'InReview' || next === 'Signed';
                // The API validates the verification purpose and checks that signed evidence differs from the original.
                const evidence =
                  docs.data?.filter(
                    (doc) =>
                      doc.kind === 'Contract' &&
                      doc.verified &&
                      (next !== 'Signed' || doc.id !== contract.documentId),
                  ) ?? [];
                return (
                  <article className="employee-contract-entry" key={contract.id}>
                    <div className="employee-contract-heading">
                      <strong>{contract.reference}</strong>
                      <span className="employee-record-status">
                        {stage?.label ?? contract.status}
                      </span>
                    </div>
                    <p>
                      {employmentDate.format(new Date(contract.start + 'T00:00:00Z'))} ·{' '}
                      {contract.end
                        ? 'Ends ' + employmentDate.format(new Date(contract.end + 'T00:00:00Z'))
                        : 'Ongoing'}
                    </p>
                    {write && contract.status === 'Draft' && (
                      <AppointmentLetter
                        letterheads={letterheads.data}
                        contract={contract}
                        employee={profile}
                        position={positions.find((item) => item.id === profile.positionId)?.name}
                      />
                    )}
                    {write && next && (
                      <details key={next}>
                        <summary>{stage.action}</summary>
                        {next === 'Approved' && (
                          <p>
                            Approval must come from a different authorised user than the person who
                            submitted the contract.
                          </p>
                        )}
                        {needsEvidence && (
                          <div className="employee-contract-evidence">
                            <p>
                              {next === 'Signed'
                                ? 'Upload the signed copy and have it verified as signed contract evidence.'
                                : 'Upload the agreement and have it verified as unsigned contract evidence.'}
                            </p>
                            <button
                              type="button"
                              className="secondary"
                              onClick={() => setRecordSection('Documents')}
                            >
                              Open documents
                            </button>
                            <Loading error={docs.error} loading={docs.loading} />
                          </div>
                        )}
                        {(!needsEvidence || evidence.length > 0) && (
                          <ActionForm
                            submit={stage.action}
                            onSave={async (data) => {
                              await api('/contracts/' + contract.id + '/transition', 'POST', {
                                status: next,
                                note: field(data, 'note'),
                                documentId: needsEvidence ? optional(data, 'documentId') : null,
                                concurrencyStamp: contract.concurrencyStamp,
                              });
                              contracts.reload();
                            }}
                          >
                            <TextField label="Review note" name="note" />
                            {needsEvidence && (
                              <label>
                                {next === 'Signed'
                                  ? 'Verified signed copy'
                                  : 'Verified unsigned agreement'}
                                <select name="documentId" required defaultValue="">
                                  <option value="" disabled>
                                    Select a verified document
                                  </option>
                                  {evidence.map((doc) => (
                                    <option key={doc.id} value={doc.id}>
                                      {doc.name}
                                    </option>
                                  ))}
                                </select>
                              </label>
                            )}
                          </ActionForm>
                        )}
                      </details>
                    )}
                  </article>
                );
              })}
              {write && (
                <ContractDraftCreator
                  letterheads={letterheads.data}
                  key={selected}
                  employee={profile}
                  position={positions.find((item) => item.id === profile.positionId)?.name}
                  onSaved={contracts.reload}
                />
              )}
            </section>
          )}
          {recordSection === 'History' && (
            <section className="card">
              <h2>Employment history</h2>
              <Loading error={history.error} loading={history.loading} />
              {history.data?.map((item) => (
                <div key={item.id} className="app-document">
                  <strong>{item.effectiveDate}</strong>
                  <p>{item.description}</p>
                </div>
              ))}
              {history.data?.length === 0 && <Empty>No employment changes recorded.</Empty>}
            </section>
          )}
        </>
      )}
    </>
  );
}

type LetterContract = Pick<Contract, 'reference' | 'start' | 'end'>;

function ContractDraftCreator({
  employee,
  position,
  onSaved,
  letterheads,
}: {
  employee: Employee;
  position?: string;
  onSaved: () => void;
  letterheads: LetterheadSettings | null;
}) {
  const [contract, setContract] = useState<LetterContract>({
    reference: '',
    start: employee.started,
    end: null,
  });
  const [saved, setSaved] = useState(false);
  const [letterRevision, setLetterRevision] = useState(0);

  return (
    <details className="employee-contract-create">
      <summary>
        <Plus size={18} aria-hidden="true" /> Create contract draft
      </summary>
      <h3 className="employee-contract-form-title">Contract details</h3>
      {saved ? (
        <div className="employee-contract-heading">
          <p role="status">Draft saved. You can still print the letter below.</p>
          <button
            className="secondary"
            type="button"
            onClick={() => {
              setContract({ reference: '', start: employee.started, end: null });
              setSaved(false);
              setLetterRevision((revision) => revision + 1);
            }}
          >
            Start another draft
          </button>
        </div>
      ) : (
        <ActionForm
          submit="Save draft"
          onSave={async () => {
            const reference = contract.reference.trim();
            if (!reference) throw Error('Enter the contract reference.');
            if (contract.end && contract.end < contract.start)
              throw Error('End date must be on or after the effective date.');
            await api('/contracts', 'POST', { employeeId: employee.id, ...contract, reference });
            setSaved(true);
            onSaved();
          }}
        >
          <label>
            Contract reference
            <input
              name="reference"
              required
              value={contract.reference}
              onChange={(event) => setContract({ ...contract, reference: event.target.value })}
            />
          </label>
          <label>
            Effective date
            <input
              name="start"
              type="date"
              required
              value={contract.start}
              onChange={(event) => setContract({ ...contract, start: event.target.value })}
            />
          </label>
          <label>
            End date (optional)
            <input
              name="end"
              type="date"
              min={contract.start}
              value={contract.end ?? ''}
              onChange={(event) => setContract({ ...contract, end: event.target.value || null })}
            />
          </label>
        </ActionForm>
      )}
      <AppointmentLetter
        key={letterRevision}
        contract={contract}
        employee={employee}
        position={position}
        expanded
        letterheads={letterheads}
      />
    </details>
  );
}

const escapeLetterText = (value: string) =>
  value.replace(
    /[&<>"']/g,
    (character) =>
      ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;',
      })[character]!,
  );

function AppointmentLetter({
  contract,
  employee,
  position,
  expanded = false,
  letterheads,
}: {
  contract: LetterContract;
  employee: Employee;
  position?: string;
  expanded?: boolean;
  letterheads: LetterheadSettings | null;
}) {
  const [selectedLetterhead, setSelectedLetterhead] = useState<string | null>(null);
  const employerId = selectedLetterhead ?? letterheads?.defaultId ?? '';
  const letterhead = letterheads?.profiles.find((profile) => profile.id === employerId);
  const preview = useRef<HTMLIFrameElement>(null);
  const signaturePad = useRef<HTMLCanvasElement>(null);
  const signaturePointer = useRef<number | null>(null);
  const [signatureMode, setSignatureMode] = useState<'none' | 'type' | 'draw'>('none');
  const [hasDrawing, setHasDrawing] = useState(false);
  const [html, setHtml] = useState('');
  const [previewOpen, setPreviewOpen] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [previewDetails, setPreviewDetails] = useState('');
  const contractDetails = JSON.stringify([
    contract.reference.trim(),
    contract.start,
    contract.end,
    employerId,
  ]);
  const showPreview = previewOpen && !!html && previewDetails === contractDetails;
  const [letterError, setLetterError] = useState('');
  const title = contract.reference + ' — Appointment letter';
  const letterDate = (value: string) => employmentDate.format(new Date(value + 'T00:00:00Z'));

  return (
    <details className="employee-contract-letter" open={expanded || undefined}>
      <summary>
        <FileText size={18} aria-hidden="true" /> Appointment letter
      </summary>
      <div className="employee-letter-workspace">
        <form
          hidden={showPreview}
          onSubmit={(event) => {
            event.preventDefault();
            const data = new FormData(event.currentTarget);
            const read = (key: string) => escapeLetterText(field(data, key));
            const paragraph = (key: string) => (field(data, key) ? '<p>' + read(key) + '</p>' : '');
            const salary = Number(field(data, 'salary'));
            const allowance = Number(field(data, 'allowance'));
            setLetterError('');
            if (
              !contract.reference.trim() ||
              !contract.start ||
              (contract.end && contract.end < contract.start)
            ) {
              setLetterError(
                'Enter a contract reference and valid contract dates before previewing.',
              );
              return;
            }
            if (
              !Number.isFinite(salary) ||
              salary <= 0 ||
              !Number.isFinite(allowance) ||
              allowance < 0 ||
              allowance > salary
            ) {
              setLetterError(
                'Enter a positive monthly amount and an included allowance between zero and that amount.',
              );
              return;
            }
            const money = new Intl.NumberFormat('en-ZA', { style: 'currency', currency: 'ZAR' });
            const typedSignature = read('typedSignature');
            if (
              (signatureMode === 'type' && !typedSignature) ||
              (signatureMode === 'draw' && !hasDrawing)
            ) {
              setLetterError('Enter or draw your signature, or select Leave blank.');
              return;
            }
            const signature =
              signatureMode === 'type'
                ? '<span class="typed-signature">' + typedSignature + '</span>'
                : signatureMode === 'draw'
                  ? '<img alt="Employer signature" src="' +
                    signaturePad.current!.toDataURL('image/png') +
                    '">'
                  : '';
            const company = read('employer');
            const trading = read('trading');
            const name = escapeLetterText(employee.name);
            const headerArtwork = isLetterheadImage(letterhead?.header)
              ? '<img class="letterhead-banner" src="' + letterhead.header + '" alt="">'
              : (isLetterheadImage(letterhead?.logo)
                  ? '<img src="' + letterhead.logo + '" alt="">'
                  : '') +
                '<strong>' +
                (trading || company) +
                '</strong>';
            const footerArtwork = isLetterheadImage(letterhead?.footer)
              ? '<img class="letterhead-banner" src="' + letterhead.footer + '" alt="">'
              : '';
            if (!showPreview) setLoaded(false);
            setPreviewDetails(contractDetails);
            setPreviewOpen(true);
            setHtml(`<!doctype html><html lang="en"><meta charset="utf-8"><title>${escapeLetterText(title)}</title>
          <style>
            @page{size:A4;margin:18mm 20mm}
            *{box-sizing:border-box}body{margin:0;padding:24px;color:#171a1b;background:#eef0f2;font:11pt/1.45 Georgia,serif}
            article{max-width:210mm;margin:auto;padding:10mm;background:white;overflow-wrap:anywhere}
            header{display:flex;align-items:center;gap:16px;border-bottom:5px solid #485458;padding-bottom:6mm;margin-bottom:8mm;color:#485458}
            header img{width:52px;height:52px;object-fit:contain}header strong{font:700 18pt Arial,sans-serif;letter-spacing:.1em}
            .letterhead-banner, header img.letterhead-banner{width:100%;height:auto;max-height:34mm;object-fit:contain;object-position:left center}
            footer .letterhead-banner{max-height:22mm;display:block;margin-bottom:2mm}
            h1{font-size:17pt;margin:5mm 0 0}p{white-space:pre-wrap;margin:0 0 4mm}section{margin-top:6mm}
            .signatures{display:flex;gap:9mm;margin:12mm 0 7mm;break-inside:avoid}.signatures div{flex:1;min-width:0}
            .signature-mark{display:flex;align-items:flex-end;min-height:14mm;border-bottom:1px solid;margin-bottom:2mm;overflow-wrap:anywhere}
            .signature-mark img{display:block;width:58mm;max-width:100%;height:14mm;object-fit:contain;object-position:left bottom}
            .typed-signature{font:italic 22pt "Segoe Script", cursive}
            footer{border-top:3px solid #485458;padding-top:3mm;color:#485458;font:9pt/1.5 Arial,sans-serif;white-space:pre-wrap}
            @media print{body,article{background:white;padding:0}p{orphans:3;widows:3}}
          </style>
          <article>
            <header>${headerArtwork}</header>
            <strong>CONFIDENTIAL</strong><div>${letterDate(field(data, 'issued'))}</div>
            <h1>Appointment Letter</h1>
            <div><strong>By ${company}</strong>${trading ? '<br><em>(t/a ' + trading + ')</em>' : ''}</div>
            <section>
              <p>Dear ${name},</p>
              <p>We are pleased to offer you the position of ${read('position')}, effective ${letterDate(contract.start)}${contract.end ? ' until ' + letterDate(contract.end) : ''}. Employment type: ${escapeLetterText(employee.contractType)}.</p>
              ${paragraph('responsibilities')}
              <p>Your monthly total cost to company is <strong>${money.format(salary)}</strong>.${allowance ? ' This includes a monthly cellphone allowance of ' + money.format(allowance) + '.' : ''}</p>
              ${paragraph('benefits')}
              <p>Work location: ${read('location')}</p>
              ${paragraph('equipment')}
              ${paragraph('terms')}
              <p>Yours sincerely,</p>
              <div class="signatures">
                <div><span class="signature-mark">${signature}</span><strong>${read('signer')}</strong><br>${read('signerTitle')}<br>Employer signature and date</div>
                <div><span class="signature-mark"></span><strong>${name}</strong><br>Employee signature and date</div>
              </div>
            </section>
            <footer>${footerArtwork}${read('footer') || (footerArtwork ? '' : company)}<br>Contract reference ${escapeLetterText(contract.reference)}</footer>
          </article></html>`);
          }}
          onChange={() => {
            if (html) setHtml('');
          }}
        >
          <fieldset className="employee-letter-fields">
            <legend>Appointment details</legend>
            <div className="employee-letter-context">
              <strong>{employee.name}</strong>
              <span>
                {employee.number} · {employee.contractType}
              </span>
            </div>
            <div className="form-grid">
              <label className="employee-letter-wide">
                Issuing company
                <select
                  value={employerId}
                  onChange={(event) => {
                    setSelectedLetterhead(event.target.value);
                    setHtml('');
                  }}
                >
                  <option value="">Enter company details manually</option>
                  {letterheads?.profiles.map((profile) => (
                    <option key={profile.id} value={profile.id}>
                      {profile.legalName}
                    </option>
                  ))}
                </select>
                <Link to="/settings/letterheads" target="_blank" rel="noopener">
                  Manage letterheads
                </Link>
              </label>
              <TextField name="issued" label="Issue date" type="date" value={today()} />
              <TextField
                key={'legal-' + employerId}
                name="employer"
                label="Legal company name"
                value={letterhead?.legalName ?? ''}
                readOnly={!!letterhead}
              />
              <TextField
                key={'trading-' + employerId}
                name="trading"
                label="Trading name"
                value={letterhead?.tradingName ?? ''}
                readOnly={!!letterhead}
                required={false}
              />
              <TextField name="position" label="Position offered" value={position} />
              <TextField name="location" label="Work location" />
            </div>
          </fieldset>
          <fieldset className="employee-letter-fields">
            <legend>Pay and benefits</legend>
            <div className="form-grid">
              <label>
                Monthly cost to company (ZAR)
                <input name="salary" type="number" min="0.01" step="0.01" required />
              </label>
              <label>
                Included cellphone allowance (ZAR)
                <input name="allowance" type="number" min="0" step="0.01" />
              </label>
              <label className="employee-letter-wide">
                Benefits
                <textarea name="benefits" rows={2} />
              </label>
            </div>
          </fieldset>
          <fieldset className="employee-letter-fields">
            <legend>Responsibilities and terms</legend>
            <div className="form-grid">
              {[
                ['responsibilities', 'Role and responsibilities'],
                ['equipment', 'Equipment and connectivity'],
                ['terms', 'Additional terms'],
              ].map(([key, label]) => (
                <label key={key}>
                  {label}
                  <textarea name={key} rows={3} />
                </label>
              ))}
            </div>
          </fieldset>
          <fieldset className="employee-letter-fields">
            <legend>Signatory and letterhead</legend>
            <div className="form-grid">
              <TextField name="signer" label="Employer signatory" />
              <TextField name="signerTitle" label="Signatory title" />
              <div className="employee-letter-wide employee-signature">
                <p id="employer-signature-label">Employer signature</p>
                <div
                  className="employee-signature-options"
                  role="group"
                  aria-labelledby="employer-signature-label"
                >
                  {(
                    [
                      ['none', 'Leave blank'],
                      ['type', 'Type'],
                      ['draw', 'Draw'],
                    ] as const
                  ).map(([mode, label]) => (
                    <button
                      key={mode}
                      type="button"
                      aria-pressed={signatureMode === mode}
                      onClick={() => {
                        setSignatureMode(mode);
                        setHtml('');
                      }}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                {signatureMode === 'type' && (
                  <label>
                    Type your signature
                    <input name="typedSignature" required maxLength={100} />
                  </label>
                )}
                <div hidden={signatureMode !== 'draw'}>
                  <canvas
                    ref={signaturePad}
                    width={640}
                    height={160}
                    aria-label="Draw your signature"
                    onPointerDown={(event) => {
                      if (!event.isPrimary || event.button !== 0) return;
                      const canvas = event.currentTarget;
                      const context = canvas.getContext('2d');
                      if (!context) return;
                      const rect = canvas.getBoundingClientRect();
                      canvas.setPointerCapture(event.pointerId);
                      signaturePointer.current = event.pointerId;
                      context.beginPath();
                      context.strokeStyle = '#202936';
                      context.lineWidth = 3;
                      context.lineCap = 'round';
                      context.lineJoin = 'round';
                      context.moveTo(
                        ((event.clientX - rect.left) * canvas.width) / rect.width,
                        ((event.clientY - rect.top) * canvas.height) / rect.height,
                      );
                    }}
                    onPointerMove={(event) => {
                      if (signaturePointer.current !== event.pointerId) return;
                      const canvas = event.currentTarget;
                      const context = canvas.getContext('2d');
                      if (!context) return;
                      const rect = canvas.getBoundingClientRect();
                      context.lineTo(
                        ((event.clientX - rect.left) * canvas.width) / rect.width,
                        ((event.clientY - rect.top) * canvas.height) / rect.height,
                      );
                      context.stroke();
                      setHasDrawing(true);
                      if (html) setHtml('');
                    }}
                    onLostPointerCapture={() => {
                      signaturePointer.current = null;
                    }}
                  />
                  <button
                    type="button"
                    className="secondary"
                    disabled={!hasDrawing}
                    onClick={() => {
                      const canvas = signaturePad.current;
                      if (canvas)
                        canvas.getContext('2d')?.clearRect(0, 0, canvas.width, canvas.height);
                      setHasDrawing(false);
                      setHtml('');
                    }}
                  >
                    Clear signature
                  </button>
                </div>
              </div>
              <label className="employee-letter-wide">
                Company contact details
                <textarea
                  key={employerId}
                  name="footer"
                  rows={2}
                  defaultValue={letterhead?.contactDetails ?? ''}
                />
              </label>
            </div>
          </fieldset>
          <button className="primary" type="submit">
            Preview letter
          </button>
          {letterError && <p role="alert">{letterError}</p>}
        </form>
        {showPreview && (
          <section className="employee-letter-preview" aria-label="Letter preview">
            <header className="employee-letter-preview-toolbar">
              <button className="secondary" type="button" onClick={() => setPreviewOpen(false)}>
                <ArrowLeft size={16} aria-hidden="true" /> Back to editor
              </button>
              <button
                className="primary"
                type="button"
                disabled={!loaded}
                onClick={() => preview.current?.contentWindow?.print()}
              >
                <Printer size={16} aria-hidden="true" /> Print / Save as PDF
              </button>
            </header>
            <p>
              Upload the unsigned PDF under Documents and have it verified before submitting the
              contract for review.
            </p>
            <iframe
              ref={preview}
              title={title}
              sandbox="allow-same-origin allow-modals"
              srcDoc={html}
              onLoad={() => setLoaded(true)}
            />
          </section>
        )}
      </div>
    </details>
  );
}
