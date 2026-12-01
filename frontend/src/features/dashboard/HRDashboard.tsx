import {
  ArrowRight,
  Building2,
  CalendarDays,
  ClipboardCheck,
  Clock3,
  UserPlus,
  Users,
  Wallet,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { can, periodQuery, useApi, type Session } from '../../shared/api';
import { Empty, Loading } from '../../shared/ui';
import type { Structure } from '../organisation/apiTypes';
import type { DashboardSummary } from './shared';
import './hr-dashboard.css';

const count = new Intl.NumberFormat('en-ZA');
const currency = new Intl.NumberFormat('en-ZA', { style: 'currency', currency: 'ZAR' });
const departmentColors = ['#863e50', '#315a6b', '#b76b40', '#526c59', '#766087', '#697686'];
const date = new Intl.DateTimeFormat('en-ZA', {
  dateStyle: 'long',
  timeZone: 'Africa/Johannesburg',
});

function departmentBreakdown(structure: Structure) {
  const departments = new Map(
    structure.departments.map(({ id, name }) => [id, { name, total: 0 }]),
  );
  const positions = new Map(structure.positions.map(({ id, departmentId }) => [id, departmentId]));
  let unassigned = 0;

  // Count active employees once, including people who have yet to be placed in the organisation.
  for (const employee of structure.employees) {
    if (!employee.active) continue;
    const department = departments.get(positions.get(employee.positionId ?? '') ?? '');
    if (department) department.total += 1;
    else unassigned += 1;
  }

  return [
    ...Array.from(departments, ([id, department]) => ({ id, ...department })),
    { id: 'unassigned', name: 'Unassigned', total: unassigned },
  ]
    .filter(({ total }) => total > 0)
    .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));
}

export function HRDashboard({ session }: { session: Session }) {
  const summary = useApi<DashboardSummary>(
    can(session, 'Dashboard') ? '/dashboard?' + periodQuery() : null,
  );
  const organisation = useApi<Structure>(
    can(session, 'Organisation.Read') ? '/organisation/structure' : null,
  );
  const people = can(session, 'People.Read');
  const attendance = can(session, 'Attendance.Own');
  const leave = can(session, 'Leave.Own');
  const payroll = can(session, 'Payroll.Own') && can(session, 'Payroll.Manage');
  const data = summary.data;
  const departments = organisation.data ? departmentBreakdown(organisation.data) : [];
  const departmentTotal = departments.reduce((total, department) => total + department.total, 0);
  // Use the same colours and ordering in the chart and its labelled breakdown.
  let employeesPlotted = 0;
  const departmentSegments = departments.map(({ total }, index) => {
    const start = employeesPlotted / departmentTotal;
    employeesPlotted += total;
    return `${departmentColors[index % departmentColors.length]} ${start}turn ${employeesPlotted / departmentTotal}turn`;
  });
  const metrics = data
    ? [
        {
          label: 'Total employees',
          value: data.headcount,
          icon: Users,
          to: '/employees',
          show: people,
        },
        {
          label: 'New joiners',
          value: data.newJoiners,
          icon: UserPlus,
          to: '/employees',
          show: people,
        },
        {
          label: 'Clocked in today',
          value: data.recordedToday,
          icon: Clock3,
          to: '/register',
          show: attendance,
        },
        {
          label: 'Payroll inputs',
          value: data.preparedPayrollInputs,
          icon: Wallet,
          to: '/payroll',
          show: payroll,
        },
      ].filter((metric) => metric.show)
    : [];
  const approvals = data
    ? [
        {
          label: 'Leave requests',
          value: data.pendingLeave,
          to: '/leave',
          show: leave && can(session, 'Leave.Review'),
        },
        {
          label: 'Attendance reviews',
          value: data.pendingAttendance,
          to: '/register?view=records',
          show: attendance && can(session, 'Attendance.Review'),
        },
        {
          label: 'Corrections & overtime',
          value: data.pendingTimeRequests,
          to: '/register?view=requests',
          show: attendance && can(session, 'Attendance.Review'),
        },
      ].filter((approval) => approval.show)
    : [];

  return (
    <div className="hr-dashboard">
      <header className="hr-dashboard-heading">
        <h1>HR dashboard</h1>
        <span className="hr-dashboard-date">
          <CalendarDays size={16} aria-hidden="true" />
          {date.format(new Date())}
        </span>
      </header>

      <Loading loading={summary.loading} error={summary.error} />
      {metrics.length > 0 && (
        <section className="hr-dashboard-metrics" aria-label="Key workforce figures">
          {metrics.map(({ label, icon: Icon, value, to }) => (
            <Link className="hr-dashboard-metric" key={label} to={to}>
              <span className="hr-metric-label">
                <span className="hr-metric-icon">
                  <Icon size={18} aria-hidden="true" />
                </span>
                {label}
              </span>
              <strong className={value == null ? 'hr-metric-unavailable' : undefined}>
                {value == null
                  ? 'Not prepared'
                  : to === '/payroll'
                    ? currency.format(value)
                    : count.format(value)}
              </strong>
              <ArrowRight className="hr-metric-arrow" size={16} aria-hidden="true" />
            </Link>
          ))}
        </section>
      )}

      <div className="hr-dashboard-panels">
        {can(session, 'Organisation.Read') && (
          <section className="hr-dashboard-panel">
            <header>
              <h2>
                <Building2 size={19} aria-hidden="true" /> Employees by department
              </h2>
              <Link to="/organisation">
                Organisation <ArrowRight size={15} aria-hidden="true" />
              </Link>
            </header>
            <Loading loading={organisation.loading} error={organisation.error} />
            {organisation.data &&
              (departments.length ? (
                <div className="hr-department-breakdown">
                  <div
                    className="hr-department-ring"
                    aria-hidden="true"
                    style={{ background: `conic-gradient(${departmentSegments.join(', ')})` }}
                  >
                    <span>
                      <strong>{count.format(departmentTotal)}</strong>Active employees
                    </span>
                  </div>
                  <ul className="hr-department-list">
                    {departments.map(({ id, name, total }, index) => (
                      <li key={id}>
                        <i
                          aria-hidden="true"
                          style={{ background: departmentColors[index % departmentColors.length] }}
                        />
                        <span>{name}</span>
                        <strong>{count.format(total)}</strong>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : (
                <Empty>No active employees to display.</Empty>
              ))}
          </section>
        )}

        {data && (approvals.length > 0 || leave) && (
          <div className="hr-dashboard-side">
            {approvals.length > 0 && (
              <section className="hr-dashboard-panel">
                <header>
                  <h2>
                    <ClipboardCheck size={19} aria-hidden="true" /> Pending approvals
                  </h2>
                  <span className="hr-review-period">This month</span>
                </header>
                <ul className="hr-review-list">
                  {approvals.map(({ label, value, to }) => (
                    <li key={label}>
                      <Link to={to}>
                        <span>{label}</span>
                        <strong>{count.format(value)}</strong>
                        <ArrowRight size={15} aria-hidden="true" />
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            {leave && (
              <Link className="hr-dashboard-panel hr-dashboard-leave" to="/leave?view=calendar">
                <h2>
                  <CalendarDays size={19} aria-hidden="true" /> On leave today
                </h2>
                <strong>{count.format(data.onLeaveToday)}</strong>
                <ArrowRight size={15} aria-hidden="true" />
              </Link>
            )}
          </div>
        )}
      </div>
      {data && people && data.employmentTypes && (
        <section className="hr-dashboard-panel">
          <header>
            <h2>
              <Users size={19} aria-hidden="true" /> Employment breakdown
            </h2>
            <Link to="/employees">
              Employee directory <ArrowRight size={15} aria-hidden="true" />
            </Link>
          </header>
          <dl className="hr-employment-breakdown">
            {data.employmentTypes.map(({ name, count: employees }) => (
              <div key={name}>
                <dt>{name}</dt>
                <dd>{count.format(employees)}</dd>
              </div>
            ))}
            <div>
              <dt>Exits this month</dt>
              <dd>{count.format(data.exits)}</dd>
            </div>
          </dl>
        </section>
      )}
      {data?.employerBenefitCosts != null && payroll && (
        <Link className="hr-dashboard-panel hr-dashboard-leave" to="/payroll">
          <h2>
            <Wallet size={19} aria-hidden="true" /> Employer benefit costs in prepared payroll
          </h2>
          <strong>{currency.format(data.employerBenefitCosts)}</strong>
          <ArrowRight size={15} aria-hidden="true" />
        </Link>
      )}
    </div>
  );
}
