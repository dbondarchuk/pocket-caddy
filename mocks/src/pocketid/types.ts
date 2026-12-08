export type PocketIdGroup = {
  id: string;
  name: string;
  friendlyName?: string;
  userCount?: number;
};

export type PocketIdOidcClient = {
  id: string;
  name: string;
  callbackURLs?: string[] | null;
  launchURL?: string | null;
  isPublic?: boolean;
  pkceEnabled?: boolean;
  skipConsent?: boolean;
  hasLogo?: boolean;
  hasDarkLogo?: boolean;
  createdSecret?: { secret?: string; id?: string; prefix?: string };
  isGroupRestricted?: boolean;
  disabled?: boolean;
};

export type PocketIdLogoPreset = {
  name: string;
  reference: string;
  logoUrl: string;
  darkLogoUrl?: string | null;
};

export type StoredClient = PocketIdOidcClient & {
  allowedUserGroupIds: string[];
  secrets: { id: string; secret: string; prefix: string }[];
};
