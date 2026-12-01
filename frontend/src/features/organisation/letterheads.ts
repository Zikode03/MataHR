export const letterheadPath = '/organisation/letterheads';

export type LetterheadProfile = {
  id: string;
  legalName: string;
  tradingName: string | null;
  contactDetails: string | null;
  header: string | null;
  footer: string | null;
  logo: string | null;
};

export type LetterheadSettings = {
  profiles: LetterheadProfile[];
  defaultId: string | null;
  concurrencyStamp: string | null;
};

export const isLetterheadImage = (value: string | null | undefined): value is string =>
  !!value && /^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(value);
