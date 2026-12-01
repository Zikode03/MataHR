import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { CalendarDays, ClipboardList, Clock3, ListChecks, MapPin } from 'lucide-react';
import {
  api,
  useApi,
  can,
  message,
  periodQuery,
  today,
  type Session,
  type Page,
} from '../../shared/api';
import type { Employee } from '../employees/types';
import type { Location, WorkSession } from './types';

import { ActionForm, field, number, optional, TextField, Loading, Empty } from '../../shared/ui';
type Request = {
  id: string;
  employeeId: string;
  kind: string;
  date: string;
  start: string;
  end: string;
  reason: string;
  status: string;
  concurrencyStamp: string;
};
type Schedule = {
  employeeId: string;
  daysMask: number;
  start: string;
  end: string;
  graceMinutes: number;
};
type RegisterSection = 'daily' | 'records' | 'requests' | 'personal' | 'setup';

const registerSections = [
  { id: 'daily', label: 'Daily roster', icon: CalendarDays },
  { id: 'records', label: 'Attendance records', icon: ClipboardList },
  { id: 'requests', label: 'Corrections & overtime', icon: ListChecks },
  { id: 'personal', label: 'My clock', icon: Clock3 },
  { id: 'setup', label: 'Locations & schedules', icon: MapPin },
] as const;

export function AttendancePage({ session }: { session: Session }) {
  const canReview = can(session, 'Attendance.Review');
  const canConfigure = can(session, 'Attendance.Configure');
  const staffWorkspace = canReview || canConfigure;
  const [params] = useSearchParams();
  const [section, setSection] = useState<RegisterSection>(() => {
    const requested = params.get('view');
    if (staffWorkspace && (requested === 'records' || requested === 'requests')) return requested;
    return canReview ? 'daily' : 'records';
  });
  const [range, setRange] = useState({ from: today().slice(0, 7) + '-01', to: today() }),
    [location, setLocation] = useState(''),
    [code, setCode] = useState(''),
    [exception, setException] = useState(false),
    [reason, setReason] = useState(''),
    [busy, setBusy] = useState(false),
    [feedback, setFeedback] = useState(''),
    [siteCode, setSiteCode] = useState<{ code: string; expiresAt: string } | null>(null),
    [displaySite, setDisplaySite] = useState(''),
    [now, setNow] = useState(Date.now());
  const [autoRotate, setAutoRotate] = useState(false);
  const query = 'from=' + range.from + '&to=' + range.to;
  const records = useApi<Page<WorkSession>>('/attendance?' + query + '&maxResultCount=200'),
    locations = useApi<Location[]>('/attendance/locations'),
    requests = useApi<Request[]>('/attendance/requests?' + query),
    people = useApi<Page<Employee>>(
      can(session, 'Attendance.Review') ? '/employees?maxResultCount=200' : null,
    ),
    schedules = useApi<Schedule[]>(
      can(session, 'Attendance.Configure') ? '/attendance/schedules' : null,
    );
  const current = useApi<WorkSession>(session.employeeId ? '/attendance/current' : null);
  const own = current.data;
  const showClock = !staffWorkspace || section === 'personal';
  const sections = registerSections.filter(({ id }) =>
    id === 'daily'
      ? canReview
      : id === 'setup'
        ? canConfigure
        : id === 'personal'
          ? !!session.employeeId
          : true,
  );

  function openSection(next: RegisterSection) {
    // Stop issuing codes when the authorised operator leaves the office display.
    if (section === 'setup' && next !== 'setup') {
      setAutoRotate(false);
      setSiteCode(null);
    }
    setFeedback('');
    setSection(next);
  }
  useEffect(() => {
    if (!showClock && !siteCode) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [showClock, siteCode]);
  useEffect(() => {
    if (!autoRotate || !displaySite) return;
    const controller = new AbortController();
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    async function rotate() {
      try {
        const generated = await api<{ code: string; expiresAt: string }>(
          '/attendance/locations/' + displaySite + '/code',
          'POST',
          {},
          controller.signal,
        );
        if (stopped) return;
        setSiteCode(generated);
        timer = setTimeout(
          rotate,
          Math.max(1000, Date.parse(generated.expiresAt) - Date.now() - 500),
        );
      } catch (error) {
        if (!stopped) {
          setFeedback(message(error));
          setAutoRotate(false);
        }
      }
    }
    void rotate();
    return () => {
      stopped = true;
      controller.abort();
      if (timer) clearTimeout(timer);
    };
  }, [autoRotate, displaySite]);
  function reload() {
    records.reload();
    requests.reload();
    current.reload();
  }
  async function clock() {
    setBusy(true);
    setFeedback('');
    try {
      if (own) await api('/attendance/clock-out', 'POST');
      else {
        const site = locations.data?.find((s) => s.id === location);
        if (!site) throw Error('Choose a work location.');
        let proof: Record<string, unknown> = {};
        if (exception) {
          if (!reason.trim()) throw Error('Explain why this attendance needs an exception.');
          proof = { exceptionReason: reason.trim() };
        } else if (!['Remote', 'Business travel'].includes(site.kind)) {
          if (!code.trim()) throw Error('Enter the current code displayed at your worksite.');
          // Request a fresh device reading for on-site clock-in. Remote work and exceptions follow separate review paths.
          const position = await new Promise<GeolocationPosition>((resolve, reject) => {
            if (!navigator.geolocation) {
              reject(Error('This browser does not support location. Submit an exception instead.'));
              return;
            }
            navigator.geolocation.getCurrentPosition(
              resolve,
              () =>
                reject(
                  Error(
                    'Location was unavailable. Allow location access or submit an exception for review.',
                  ),
                ),
              { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 },
            );
          });
          proof = {
            siteCode: code.trim(),
            latitude: position.coords.latitude,
            longitude: position.coords.longitude,
            accuracyMeters: position.coords.accuracy,
            observedAt: new Date(position.timestamp).toISOString(),
          };
        }
        await api('/attendance/clock-in', 'POST', { locationId: location, ...proof });
      }
      setFeedback(
        own
          ? 'Clocked out. Your completed attendance is awaiting review.'
          : 'Clocked in successfully.',
      );
      setCode('');
      reload();
    } catch (error) {
      setFeedback(message(error));
    } finally {
      setBusy(false);
    }
  }
  const name = (id: string) =>
    people.data?.items.find((p) => p.id === id)?.name ?? (id === session.employeeId ? 'You' : id);
  return (
    <>
      <header className="page-head">
        <h1>Digital register</h1>
      </header>
      {staffWorkspace && (
        <nav className="app-section-nav" aria-label="Digital register sections">
          {sections.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              aria-pressed={section === id}
              onClick={() => openSection(id)}
            >
              <Icon size={17} aria-hidden="true" /> {label}
            </button>
          ))}
        </nav>
      )}
      {canReview && section === 'daily' && <DailyRegister />}
      {showClock && (
        <section className="card app-clock">
          <span className="eyebrow">{today()}</span>
          <h2>{own ? 'You’re clocked in' : 'Start your working day'}</h2>
          <strong className="app-clock-time">
            {own
              ? new Date(Math.max(0, now - Date.parse(own.start))).toISOString().slice(11, 19)
              : new Intl.DateTimeFormat('en-ZA', {
                  timeZone: 'Africa/Johannesburg',
                  timeStyle: 'short',
                }).format(now)}
          </strong>
          {own ? (
            <>
              <p>
                Started {new Date(own.start).toLocaleTimeString()} · {own.evidence}
              </p>
              {own.exceptionReason && <p>{own.exceptionReason}</p>}
            </>
          ) : (
            <div className="app-clock-fields">
              <label>
                Work location
                <select
                  value={location}
                  onChange={(e) => {
                    setLocation(e.target.value);
                    setCode('');
                  }}
                >
                  <option value="">Choose location</option>
                  {locations.data?.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} · {s.kind}
                    </option>
                  ))}
                </select>
              </label>
              <label className="app-check">
                <input
                  type="checkbox"
                  checked={exception}
                  onChange={(e) => setException(e.target.checked)}
                />
                Request an attendance exception
              </label>
              {exception ? (
                <label>
                  Reason for review
                  <textarea
                    required
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    placeholder="Explain remote work, location access problems or another exception."
                  />
                </label>
              ) : location &&
                !['Remote', 'Business travel'].includes(
                  locations.data?.find((s) => s.id === location)?.kind ?? '',
                ) ? (
                <>
                  <label>
                    Current on-site code
                    <input
                      value={code}
                      onChange={(e) => setCode(e.target.value)}
                      inputMode="numeric"
                      autoComplete="off"
                      maxLength={8}
                    />
                  </label>
                  <small>
                    This checks your location at clock-in; it does not prove continuous presence.
                    Your device location must be accurate to 50 metres and fully inside HR’s
                    configured workplace boundary.
                  </small>
                </>
              ) : (
                <p>Remote attendance is unverified until independently reviewed.</p>
              )}
            </div>
          )}
          <button
            className="primary"
            disabled={busy || current.loading || !session.employeeId || (!own && !location)}
            onClick={clock}
          >
            {busy ? 'Recording…' : own ? 'Clock out' : 'Clock in'}
          </button>
          {!session.employeeId && (
            <p>Ask an administrator to link your account to an employee record.</p>
          )}
          {feedback && <p role="status">{feedback}</p>}
          <Loading
            error={locations.error || current.error}
            loading={locations.loading || current.loading}
          />
        </section>
      )}

      {(!staffWorkspace || section === 'records' || section === 'requests') && (
        <div className="register-date-toolbar">
          <div className="app-date-filter">
            <label>
              From
              <input
                type="date"
                value={range.from}
                max={range.to}
                onChange={(e) =>
                  e.target.value &&
                  e.target.value <= range.to &&
                  setRange({ ...range, from: e.target.value })
                }
              />
            </label>
            <label>
              To
              <input
                type="date"
                value={range.to}
                min={range.from}
                onChange={(e) =>
                  e.target.value &&
                  e.target.value >= range.from &&
                  setRange({ ...range, to: e.target.value })
                }
              />
            </label>
          </div>
        </div>
      )}
      {(!staffWorkspace || section === 'records') && (
        <section className="card">
          <h2>Attendance records</h2>
          <Loading error={records.error} loading={records.loading} />
          {!!records.data?.items.length && (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Employee</th>
                    <th>Date</th>
                    <th>Clock in / out</th>
                    <th>Presence evidence</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {records.data?.items.map((row) => (
                    <tr key={row.id}>
                      <td>{name(row.employeeId)}</td>
                      <td>{row.date}</td>
                      <td>
                        {new Date(row.start).toLocaleTimeString()} —{' '}
                        {row.end ? new Date(row.end).toLocaleTimeString() : 'Open'}
                      </td>
                      <td>
                        {row.evidence}
                        <small>{row.exceptionReason}</small>
                      </td>
                      <td>
                        {row.status}
                        {can(session, 'Attendance.Review') &&
                          row.status === 'Pending review' &&
                          row.employeeId !== session.employeeId && (
                            <details className="register-review">
                              <summary>Review exception</summary>
                              <ActionForm
                                submit="Record decision"
                                onSave={async (data) => {
                                  await api('/attendance/' + row.id + '/review', 'POST', {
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
                                <TextField name="note" label="Review reason" />
                              </ActionForm>
                            </details>
                          )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {records.data?.totalCount === 0 && <Empty>No attendance in this date range.</Empty>}
          {(records.data?.totalCount ?? 0) > 200 && (
            <p>Showing the first 200 records. Narrow the date range.</p>
          )}
        </section>
      )}
      {(!staffWorkspace || section === 'requests') && (
        <section className="card">
          <h2>Corrections & overtime</h2>
          <Loading error={requests.error} loading={requests.loading} />
          {requests.data?.length === 0 && (
            <Empty>No correction or overtime requests in this date range.</Empty>
          )}
          {requests.data?.map((row) => (
            <div className="app-document" key={row.id}>
              <div>
                <strong>
                  {name(row.employeeId)} · {row.kind}
                </strong>
                <p>
                  {row.date} · {row.reason} · {row.status}
                </p>
              </div>
              {can(session, 'Attendance.Review') &&
                row.status === 'Pending' &&
                row.employeeId !== session.employeeId && (
                  <ActionForm
                    submit="Record decision"
                    onSave={async (data) => {
                      await api('/attendance/requests/' + row.id + '/review', 'POST', {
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
                    <TextField label="Review reason" name="note" />
                  </ActionForm>
                )}
            </div>
          ))}
          {session.employeeId && (
            <ActionForm
              title="Request a correction or overtime"
              submit="Submit request"
              onSave={async (data) => {
                await api('/attendance/requests', 'POST', {
                  kind: field(data, 'kind'),
                  sessionId: field(data, 'sessionId'),
                  date: field(data, 'date'),
                  start: new Date(field(data, 'start')).toISOString(),
                  end: new Date(field(data, 'end')).toISOString(),
                  reason: field(data, 'reason'),
                });
                reload();
              }}
            >
              <label>
                Request
                <select name="kind">
                  <option>Correction</option>
                  <option>Overtime</option>
                </select>
              </label>
              <label>
                Work session
                <select name="sessionId" required>
                  <option value="">Choose your session</option>
                  {records.data?.items
                    .filter((r) => r.employeeId === session.employeeId)
                    .map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.date} · {r.status}
                      </option>
                    ))}
                </select>
              </label>
              <TextField name="date" label="Work date" type="date" />
              <TextField
                name="start"
                label="Correct start / overtime start"
                type="datetime-local"
              />
              <TextField name="end" label="Correct end / overtime end" type="datetime-local" />
              <TextField name="reason" label="Reason" />
            </ActionForm>
          )}
        </section>
      )}
      {canConfigure && section === 'setup' && (
        <>
          <section className="card">
            <h2>Work locations & verification</h2>
            <ActionForm
              title="Add a location"
              onSave={async (data) => {
                await api('/attendance/locations', 'POST', {
                  name: field(data, 'name'),
                  kind: field(data, 'kind'),
                });
                locations.reload();
              }}
            >
              <TextField name="name" label="Location name" />
              <label>
                Type
                <select name="kind">
                  <option>Office</option>
                  <option>Remote</option>
                  <option>Client site</option>
                  <option>Business travel</option>
                  <option>Training venue</option>
                </select>
              </label>
            </ActionForm>
            {locations.data
              ?.filter((s) => !['Remote', 'Business travel'].includes(s.kind))
              .map((site) => (
                <ActionForm
                  key={site.id}
                  title={site.name + ' · GPS boundary'}
                  onSave={async (data) => {
                    await api('/attendance/locations/' + site.id + '/boundary', 'PUT', {
                      latitude: number(data, 'latitude'),
                      longitude: number(data, 'longitude'),
                      radiusMeters: number(data, 'radius'),
                    });
                    locations.reload();
                  }}
                >
                  <label>
                    Latitude
                    <input
                      name="latitude"
                      type="number"
                      step="any"
                      min="-90"
                      max="90"
                      defaultValue={site.latitude ?? ''}
                      required
                    />
                  </label>
                  <label>
                    Longitude
                    <input
                      name="longitude"
                      type="number"
                      step="any"
                      min="-180"
                      max="180"
                      defaultValue={site.longitude ?? ''}
                      required
                    />
                  </label>
                  <label>
                    Radius (metres)
                    <input
                      name="radius"
                      type="number"
                      min="50"
                      max="1000"
                      defaultValue={site.radiusMeters >= 50 ? site.radiusMeters : 150}
                      required
                    />
                  </label>
                  <p>
                    Enter the actual workplace coordinates. An unconfigured site cannot verify
                    on-site clock-ins.
                  </p>
                </ActionForm>
              ))}
          </section>
          <section className="card app-site-display">
            <h2>On-site code display</h2>
            <p>
              Display this only at the workplace. Employees still need a fresh GPS check within the
              boundary. The display rotates the code automatically every two minutes while open.
            </p>
            <label>
              Site
              <select
                value={displaySite}
                onChange={(e) => {
                  setDisplaySite(e.target.value);
                  setSiteCode(null);
                  setAutoRotate(false);
                }}
              >
                <option value="">Choose configured site</option>
                {locations.data
                  ?.filter((s) => s.latitude !== null)
                  .map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
              </select>
            </label>
            <button
              className="primary"
              disabled={!displaySite || busy}
              onClick={() => {
                setFeedback('');
                setAutoRotate((value) => !value);
              }}
            >
              {autoRotate ? 'Stop rotating display' : 'Generate / rotate code'}
            </button>
            {siteCode && (
              <>
                <output className="app-site-code">
                  {Date.parse(siteCode.expiresAt) > now ? siteCode.code : 'Expired'}
                </output>
                <p>
                  {Math.max(0, Math.ceil((Date.parse(siteCode.expiresAt) - now) / 1000))} seconds
                  remaining
                </p>
              </>
            )}
          </section>
          <section className="card">
            <h2>Working schedules</h2>
            <Loading loading={schedules.loading} error={schedules.error} />
            {schedules.data?.map((s) => (
              <p key={s.employeeId}>
                {name(s.employeeId)} · {s.start}–{s.end} · {s.graceMinutes} minutes grace
              </p>
            ))}
            <ActionForm
              title="Set an employee schedule"
              onSave={async (data) => {
                await api('/attendance/schedules', 'PUT', {
                  employeeId: field(data, 'employeeId'),
                  daysMask: number(data, 'daysMask'),
                  start: field(data, 'start') + ':00',
                  end: field(data, 'end') + ':00',
                  graceMinutes: number(data, 'graceMinutes'),
                });
                schedules.reload();
              }}
            >
              <label>
                Employee
                <select required name="employeeId">
                  <option value="">Choose…</option>
                  {people.data?.items.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Working days
                <select name="daysMask">
                  <option value="62">Monday–Friday</option>
                  <option value="126">Monday–Saturday</option>
                  <option value="127">Every day</option>
                </select>
              </label>
              <TextField name="start" label="Start" type="time" value="08:00" />
              <TextField name="end" label="End" type="time" value="17:00" />
              <TextField name="graceMinutes" label="Grace minutes" type="number" value={15} />
            </ActionForm>
          </section>
        </>
      )}
    </>
  );
}

type DailyRegisterRow = {
  employeeId: string;
  employeeName: string;
  employeeNumber: string;
  status: string;
  firstClockIn: string | null;
  lastClockOut: string | null;
  location: string | null;
  presenceEvidence: string | null;
  lateMinutes: number | null;
  openSession: boolean;
};

const dailyPageSize = 25;
const registerTime = new Intl.DateTimeFormat('en-ZA', {
  timeStyle: 'short',
  timeZone: 'Africa/Johannesburg',
});

function dailyRegisterPath(day: string, offset: number, size: number) {
  return (
    '/attendance/daily-register?date=' + day + '&skipCount=' + offset + '&maxResultCount=' + size
  );
}

function DailyRegister() {
  const [day, setDay] = useState(today);
  const [offset, setOffset] = useState(0);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState('');
  const roster = useApi<Page<DailyRegisterRow>>(dailyRegisterPath(day, offset, dailyPageSize));
  const rows = roster.data?.items ?? [];
  const total = roster.data?.totalCount ?? 0;
  const time = (value: string | null) => (value ? registerTime.format(new Date(value)) : '—');

  async function exportRoster() {
    setExporting(true);
    setExportError('');
    try {
      const headings = [
        'Employee',
        'Number',
        'Date',
        'Status',
        'First clock-in',
        'Last clock-out',
        'Location',
        'Presence evidence',
        'Late minutes beyond grace',
      ];
      const lines = [headings];
      const exportSize = 200;
      let skip = 0;
      while (true) {
        const page = await api<Page<DailyRegisterRow>>(dailyRegisterPath(day, skip, exportSize));
        for (const row of page.items) {
          lines.push([
            row.employeeName,
            row.employeeNumber,
            day,
            row.status,
            row.firstClockIn ?? '',
            row.lastClockOut ?? '',
            row.location ?? '',
            row.presenceEvidence ?? '',
            row.lateMinutes?.toString() ?? '',
          ]);
        }
        skip += page.items.length;
        if (!page.items.length || skip >= page.totalCount) break;
      }

      // Prevent spreadsheet applications from treating employee-controlled values as formulas.
      const csv = lines
        .map((line) =>
          line
            .map((cell) => {
              const safe = /^[\s]*[=+@-]|^[\t\r\n]/.test(cell) ? "'" + cell : cell;
              return '"' + safe.replaceAll('"', '""') + '"';
            })
            .join(','),
        )
        .join('\r\n');
      const url = URL.createObjectURL(
        new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8' }),
      );
      const link = document.createElement('a');
      link.href = url;
      link.download = 'matahr-daily-roster-' + day + '.csv';
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) {
      setExportError(message(error));
    } finally {
      setExporting(false);
    }
  }

  return (
    <section className="card daily-register">
      <header>
        <div>
          <h2>Daily roster</h2>
          <p>A missing clock entry is listed as “No record”.</p>
        </div>
        <div className="daily-register-actions">
          <label>
            Work date
            <input
              type="date"
              max={today()}
              value={day}
              disabled={exporting}
              onChange={(event) => {
                const value = event.target.value;
                if (value && value <= today()) {
                  setDay(value);
                  setOffset(0);
                  setExportError('');
                }
              }}
            />
          </label>
          <button
            className="secondary"
            type="button"
            disabled={!total || exporting}
            onClick={() => void exportRoster()}
          >
            {exporting ? 'Exporting…' : 'Export CSV'}
          </button>
        </div>
      </header>
      <Loading error={roster.error || exportError} loading={roster.loading} />
      {roster.data && !rows.length && <Empty>No employees were active on this date.</Empty>}
      {rows.length > 0 && (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th scope="col">Employee</th>
                <th scope="col">Status</th>
                <th scope="col">Clock in / out</th>
                <th scope="col">First clock-in location</th>
                <th scope="col">Presence evidence</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.employeeId}>
                  <td>
                    <strong>{row.employeeName}</strong>
                    <small>{row.employeeNumber}</small>
                  </td>
                  <td>
                    {row.status}
                    {!!row.lateMinutes && <small>{row.lateMinutes} min beyond grace</small>}
                  </td>
                  <td>
                    {time(row.firstClockIn)} / {time(row.lastClockOut)}
                  </td>
                  <td>{row.location ?? '—'}</td>
                  <td>{row.presenceEvidence ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {total > dailyPageSize && (
        <div className="form-actions">
          <button
            className="secondary"
            type="button"
            disabled={!offset}
            onClick={() => setOffset(offset - dailyPageSize)}
          >
            Previous
          </button>
          <span>
            {offset + 1}–{offset + rows.length} of {total}
          </span>
          <button
            className="secondary"
            type="button"
            disabled={offset + dailyPageSize >= total}
            onClick={() => setOffset(offset + dailyPageSize)}
          >
            Next
          </button>
        </div>
      )}
    </section>
  );
}
