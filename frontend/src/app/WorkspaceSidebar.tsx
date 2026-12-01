import { LogOut, X } from 'lucide-react';
import { Link, NavLink } from 'react-router-dom';

import type { WorkspaceShellContext } from './useWorkspaceShell';
export function WorkspaceSidebar({
  context,
}: {
  context: Pick<
    WorkspaceShellContext,
    'busy' | 'signOut' | 'collapsed' | 'menu' | 'setMenu' | 'admin' | 'nav'
  >;
}) {
  const { busy, signOut, collapsed, menu, setMenu, admin, nav } = context;
  const sections = [
    { label: null, items: nav.filter(({ to }) => to === '/dashboard') },
    {
      label: 'People & work',
      items: nav.filter(({ to }) =>
        ['/employees', '/organisation', '/register', '/leave', '/payroll'].includes(to),
      ),
    },
    { label: 'Policies', items: nav.filter(({ to }) => to === '/policies') },
    {
      label: 'Administration',
      items: nav.filter(
        ({ to }) =>
          to.startsWith('/administration') ||
          to === '/imports' ||
          (admin && to.startsWith('/settings')),
      ),
    },
    { label: null, items: nav.filter(({ to }) => !admin && to.startsWith('/settings')) },
  ];
  return (
    <aside id="workspace-navigation" className={'sidebar app-sidebar ' + (menu ? 'open' : '')}>
      <Link
        to="/dashboard"
        className="app-logo"
        aria-label="MataHR home"
        onClick={() => setMenu(false)}
      >
        <img src="/brand/matateni-emblem.png" alt="" />
        <div className="app-wordmark">
          <strong>
            Mata<span>HR</span>
          </strong>
          <small>BY MATATENI</small>
        </div>
      </Link>
      <button
        className="app-mobile-close"
        type="button"
        aria-label="Close menu"
        onClick={() => setMenu(false)}
      >
        <X size={19} />
      </button>
      <nav aria-label="Main navigation">
        {sections.map(
          ({ label, items }) =>
            items.length > 0 && (
              <div className="app-nav-section" key={label ?? items[0].to}>
                {label && <p>{label}</p>}
                {items.map((item) => (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    end={item.to === '/dashboard'}
                    aria-label={item.label}
                    title={collapsed ? item.label : undefined}
                    onClick={() => setMenu(false)}
                  >
                    <item.icon size={19} aria-hidden="true" />
                    <span>{item.label}</span>
                  </NavLink>
                ))}
              </div>
            ),
        )}
      </nav>
      <div className="app-sidebar-logout">
        <button
          type="button"
          disabled={busy}
          aria-label="Log out"
          title="Log out"
          onClick={() => {
            setMenu(false);
            void signOut();
          }}
        >
          <LogOut size={18} aria-hidden="true" />
          <span>{busy ? 'Logging out…' : 'Log out'}</span>
        </button>
      </div>
    </aside>
  );
}
