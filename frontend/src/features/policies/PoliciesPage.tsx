import { useState } from 'react';
import { ArrowLeft, BookOpen, ChevronRight, FileText, Plus } from 'lucide-react';
import { api, can, download, message, useApi, type Page, type Session } from '../../shared/api';
import { ActionForm, field, Loading } from '../../shared/ui';
import './policies.css';

type PolicySummary = {
  id: string;
  title: string;
  publishedAt: string | null;
  acknowledgedAt: string | null;
  acknowledgementCount: number | null;
};
type PolicyDetail = Omit<PolicySummary, 'acknowledgementCount'> & {
  body: string;
  fileName: string | null;
  concurrencyStamp: string;
};
type PolicyPdf = Parameters<typeof download>[0];
const pageSize = 25;
const date = new Intl.DateTimeFormat('en-ZA', {
  dateStyle: 'medium',
  timeZone: 'Africa/Johannesburg',
});

async function readPdf(file: File) {
  if (file.size > 5 * 1024 * 1024) throw Error('Choose a PDF that is 5 MB or smaller.');
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(Error('Could not read the selected file.'));
    reader.onload = () => resolve(String(reader.result).split(',')[1]);
    reader.readAsDataURL(file);
  });
}

export function PoliciesPage({ session }: { session: Session }) {
  const manage = session.roles.includes('HR') && can(session, 'People.Write');
  const [selected, setSelected] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [offset, setOffset] = useState(0);
  const [notice, setNotice] = useState('');
  const [downloadError, setDownloadError] = useState('');
  const path = '/company-policies';
  const list = useApi<Page<PolicySummary>>(
    path + '?maxResultCount=' + pageSize + '&skipCount=' + offset,
  );
  const detailPath = selected ? path + '/' + selected : null;
  const detail = useApi<PolicyDetail>(detailPath);
  const policy = detail.data;
  const rows = list.data?.items ?? [];
  const total = list.data?.totalCount ?? 0;

  function open(id: string | null, edit = false) {
    setSelected(id);
    setEditing(edit);
    setNotice('');
    setDownloadError('');
  }

  function refresh() {
    detail.reload();
    list.reload();
  }

  return (
    <div className="company-policies">
      <header className="page-head company-policy-heading">
        <div>
          <h1>Company policies</h1>
          {!selected && !editing && (
            <p>
              {manage
                ? 'Draft, publish and track company policies.'
                : 'Read and acknowledge policies shared by HR.'}
            </p>
          )}
        </div>
        {manage && !selected && !editing && (
          <button type="button" className="primary" onClick={() => open(null, true)}>
            <Plus size={17} aria-hidden="true" /> New policy
          </button>
        )}
      </header>
      {(selected || editing) && (
        <button type="button" className="secondary company-policy-back" onClick={() => open(null)}>
          <ArrowLeft size={16} aria-hidden="true" /> Back to policies
        </button>
      )}
      {notice && (
        <p role="status" className="notice">
          {notice}
        </p>
      )}

      {!selected && !editing && (
        <section className="company-policy-library" aria-labelledby="policy-library-title">
          <header>
            <h2 id="policy-library-title">Policy library</h2>
            {list.data && (
              <span>
                {total} {total === 1 ? 'policy' : 'policies'}
              </span>
            )}
          </header>
          {list.error ? (
            <div className="company-policy-library-state">
              <p role="alert">Couldn’t load company policies.</p>
              <button type="button" className="secondary" onClick={list.reload}>
                Try again
              </button>
            </div>
          ) : (
            <Loading error="" loading={list.loading} />
          )}
          {list.data &&
            (rows.length ? (
              <ul className="company-policy-list">
                {rows.map((row) => (
                  <li key={row.id}>
                    <button type="button" onClick={() => open(row.id)}>
                      <span className="company-policy-file-icon">
                        <FileText size={19} aria-hidden="true" />
                      </span>
                      <span className="company-policy-row-title">
                        <strong>{row.title}</strong>
                        {row.publishedAt && (
                          <small>Published {date.format(new Date(row.publishedAt))}</small>
                        )}
                      </span>
                      <span
                        className="company-policy-status"
                        data-acknowledged={!!row.acknowledgedAt}
                      >
                        {!row.publishedAt
                          ? 'Draft'
                          : row.acknowledgedAt
                            ? 'Acknowledged'
                            : manage
                              ? 'Published'
                              : 'Acknowledgement due'}
                      </span>
                      {row.publishedAt && row.acknowledgementCount !== null && (
                        <small>{row.acknowledgementCount} acknowledged</small>
                      )}
                      <ChevronRight size={17} aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="company-policy-library-state">
                <span className="company-policy-file-icon">
                  <BookOpen size={23} aria-hidden="true" />
                </span>
                <h3>{manage ? 'No policies yet' : 'No published policies yet'}</h3>
                {manage && (
                  <p>Write a policy or upload an existing PDF to create your first draft.</p>
                )}
              </div>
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
                {offset + 1}â€“{offset + rows.length} of {total}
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
      )}

      {selected && <Loading error={detail.error} loading={detail.loading} />}
      {manage && editing && (!selected || (policy && !policy.publishedAt)) && (
        <section className="card company-policy-editor">
          <ActionForm
            key={selected ?? 'new'}
            title={selected ? 'Edit policy draft' : 'New policy draft'}
            submit="Save draft"
            onSave={async (data) => {
              const file = data.get('pdf');
              const contentBase64 = file instanceof File && file.size ? await readPdf(file) : null;
              const body = field(data, 'body');
              const removeAttachment = data.has('removeAttachment');
              if (!body && !contentBase64 && (!policy?.fileName || removeAttachment)) {
                throw Error('Write the policy or attach a PDF.');
              }
              const saved = await api<PolicyDetail>(
                detailPath ?? path,
                detailPath ? 'PUT' : 'POST',
                {
                  title: field(data, 'title'),
                  body,
                  fileName: contentBase64 && file instanceof File ? file.name : null,
                  contentBase64,
                  removeAttachment,
                  concurrencyStamp: policy?.concurrencyStamp ?? null,
                },
              );
              open(saved.id);
              refresh();
              setNotice('Policy draft saved.');
            }}
          >
            <label>
              Policy title
              <input name="title" required maxLength={180} defaultValue={policy?.title} />
            </label>
            <label>
              Policy text
              <textarea name="body" rows={10} maxLength={40000} defaultValue={policy?.body} />
            </label>
            <label>
              Attach PDF
              <input name="pdf" type="file" accept="application/pdf,.pdf" />
              <small>Up to 5 MB.</small>
            </label>
            {policy?.fileName && (
              <label className="app-check">
                <input name="removeAttachment" type="checkbox" /> Remove {policy.fileName}
              </label>
            )}
          </ActionForm>
        </section>
      )}

      {!editing && policy && detailPath && (
        <article className="card company-policy-reader">
          <header>
            <div>
              <h2>{policy.title}</h2>
              <p>
                {policy.publishedAt
                  ? 'Published ' + date.format(new Date(policy.publishedAt))
                  : 'Draft'}
              </p>
            </div>
            {manage && !policy.publishedAt && (
              <button
                type="button"
                className="secondary"
                onClick={() => {
                  setNotice('');
                  setEditing(true);
                }}
              >
                Edit draft
              </button>
            )}
          </header>
          {policy.body && <div className="company-policy-body">{policy.body}</div>}
          {policy.fileName && (
            <button
              type="button"
              className="secondary"
              onClick={async () => {
                setDownloadError('');
                try {
                  download(await api<PolicyPdf>(detailPath + '/download'));
                } catch (error) {
                  setDownloadError(message(error));
                }
              }}
            >
              <FileText size={17} aria-hidden="true" /> Download {policy.fileName}
            </button>
          )}
          {downloadError && <p role="alert">{downloadError}</p>}
          {manage && !policy.publishedAt && (
            <ActionForm
              submit="Publish to company"
              onSave={async () => {
                await api(detailPath + '/publish', 'POST', {
                  concurrencyStamp: policy.concurrencyStamp,
                });
                refresh();
                setNotice('Policy published to the company library.');
              }}
            >
              <label className="app-check">
                <input type="checkbox" required /> Make this policy available to everyone in the
                company workspace.
              </label>
            </ActionForm>
          )}
          {policy.publishedAt &&
            (policy.acknowledgedAt ? (
              <p className="company-policy-status" data-acknowledged="true">
                Acknowledged on {date.format(new Date(policy.acknowledgedAt))}
              </p>
            ) : (
              <ActionForm
                submit="Acknowledge policy"
                onSave={async () => {
                  await api(detailPath + '/acknowledge', 'POST');
                  refresh();
                  setNotice('Acknowledgement recorded.');
                }}
              >
                <label className="app-check">
                  <input type="checkbox" required /> I have read and understood this policy.
                </label>
              </ActionForm>
            ))}
        </article>
      )}
    </div>
  );
}
