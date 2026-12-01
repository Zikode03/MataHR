import { useState } from 'react';
import { api, message, useApi } from '../../shared/api';
import { ActionForm, Empty, field, Loading } from '../../shared/ui';
import {
  isLetterheadImage,
  letterheadPath,
  type LetterheadProfile,
  type LetterheadSettings,
} from '../organisation/letterheads';

const assets = [
  ['header', 'Header banner'],
  ['footer', 'Footer banner'],
  ['logo', 'Company logo'],
] as const;

async function readImage(file: File) {
  if (file.type !== 'image/png' || file.size > 500 * 1024) {
    throw Error('Choose a PNG image of 500 KB or less.');
  }
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result;
      if (typeof result === 'string' && isLetterheadImage(result)) resolve(result);
      else reject(Error('Could not read the image.'));
    };
    reader.onerror = () => reject(Error('Could not read the image.'));
    reader.readAsDataURL(file);
  });
}

async function readProfile(
  data: FormData,
  existing?: LetterheadProfile,
): Promise<LetterheadProfile> {
  const legalName = field(data, 'legalName');
  if (!legalName) throw Error('Enter the legal employer name.');
  async function asset(key: (typeof assets)[number][0]) {
    const upload = data.get(key);
    if (upload instanceof File && upload.size) return readImage(upload);
    return data.has('remove-' + key) ? null : (existing?.[key] ?? null);
  }
  const [header, footer, logo] = await Promise.all([
    asset('header'),
    asset('footer'),
    asset('logo'),
  ]);
  return {
    id: existing?.id ?? crypto.randomUUID(),
    legalName,
    tradingName: field(data, 'tradingName') || null,
    contactDetails: field(data, 'contactDetails') || null,
    header,
    footer,
    logo,
  };
}

export function LetterheadSettingsPanel() {
  const settings = useApi<LetterheadSettings>(letterheadPath);
  const [selected, setSelected] = useState<string | null>(null);
  const profile = settings.data?.profiles.find((item) => item.id === selected);
  const [saved, setSaved] = useState('');
  const [preview, setPreview] = useState<LetterheadProfile | null>(null);
  const [previewError, setPreviewError] = useState('');
  function open(id: string | null) {
    setSelected(id);
    setPreview(null);
    setPreviewError('');
  }
  return (
    <section className="settings-v2-panel settings-letterheads">
      <div className="settings-v2-heading">
        <h2>Company letterheads</h2>
        <p>
          Set the default branding for appointment letters, or add a letterhead for another legal
          employer.
        </p>
      </div>
      <Loading loading={settings.loading} error={settings.error} />
      {saved && <p role="status">{saved}</p>}
      {settings.data && (
        <>
          <div className="form-actions">
            <button
              className="secondary"
              type="button"
              onClick={() => {
                open('new');
                setSaved('');
              }}
            >
              Add letterhead
            </button>
            {settings.data.profiles.map((item) => (
              <button
                className="secondary"
                key={item.id}
                type="button"
                aria-pressed={selected === item.id}
                onClick={() => {
                  open(item.id);
                  setSaved('');
                }}
              >
                {item.legalName}
                {settings.data?.defaultId === item.id ? ' (default)' : ''}
              </button>
            ))}
          </div>
          {selected && (
            <ActionForm
              key={selected}
              title={profile ? 'Edit letterhead' : 'New letterhead'}
              submit="Save letterhead"
              onSave={async (data) => {
                const current = settings.data!;
                const updated = await readProfile(data, profile);
                await api(letterheadPath, 'PUT', {
                  profiles: profile
                    ? current.profiles.map((item) => (item.id === updated.id ? updated : item))
                    : [...current.profiles, updated],
                  defaultId:
                    data.has('default') || !current.defaultId ? updated.id : current.defaultId,
                  concurrencyStamp: current.concurrencyStamp,
                });
                setSaved('Letterhead saved for this workspace.');
                open(null);
                settings.reload();
              }}
            >
              <label>
                Legal employer name
                <input
                  required
                  maxLength={180}
                  name="legalName"
                  defaultValue={profile?.legalName}
                />
              </label>
              <label>
                Trading name
                <input
                  maxLength={180}
                  name="tradingName"
                  defaultValue={profile?.tradingName ?? ''}
                />
              </label>
              <label>
                Contact details
                <textarea
                  name="contactDetails"
                  rows={3}
                  maxLength={1000}
                  defaultValue={profile?.contactDetails ?? ''}
                />
              </label>
              <p>
                Upload header and footer artwork or use a logo and contact details. PNG files up to
                500 KB each.
              </p>
              {assets.map(([key, label]) => (
                <div className="letterhead-asset" key={key}>
                  <label>
                    {label}
                    <input name={key} type="file" accept="image/png" />
                  </label>
                  {isLetterheadImage(profile?.[key]) && (
                    <>
                      <img src={profile[key]} alt={label} />
                      <label className="app-check">
                        <input name={'remove-' + key} type="checkbox" /> Remove{' '}
                        {label.toLowerCase()}
                      </label>
                    </>
                  )}
                </div>
              ))}
              <label className="app-check">
                <input
                  name="default"
                  type="checkbox"
                  defaultChecked={!settings.data.defaultId || settings.data.defaultId === selected}
                />{' '}
                Use as workspace default
              </label>
              <div>
                <button
                  className="secondary"
                  type="button"
                  onClick={async (event) => {
                    const form = event.currentTarget.form;
                    if (!form || !form.reportValidity()) return;
                    setPreviewError('');
                    try {
                      setPreview(await readProfile(new FormData(form), profile));
                    } catch (error) {
                      setPreview(null);
                      setPreviewError(message(error));
                    }
                  }}
                >
                  Preview letterhead
                </button>
                {previewError && <p role="alert">{previewError}</p>}
              </div>
            </ActionForm>
          )}
          {preview && (
            <section className="letterhead-paper" aria-label="A4 letterhead preview">
              <header>
                {isLetterheadImage(preview.header) ? (
                  <img src={preview.header} alt="Header banner" />
                ) : (
                  <>
                    {isLetterheadImage(preview.logo) && (
                      <img className="letterhead-logo" src={preview.logo} alt="" />
                    )}
                    <strong>{preview.tradingName || preview.legalName}</strong>
                  </>
                )}
              </header>
              <div>
                <strong>CONFIDENTIAL</strong>
                <h3>Appointment Letter</h3>
              </div>
              <footer>
                {isLetterheadImage(preview.footer) && (
                  <img src={preview.footer} alt="Footer banner" />
                )}
                {preview.contactDetails}
              </footer>
            </section>
          )}
          {!selected && settings.data.profiles.length === 0 && (
            <Empty>No company letterheads saved yet.</Empty>
          )}
        </>
      )}
    </section>
  );
}
