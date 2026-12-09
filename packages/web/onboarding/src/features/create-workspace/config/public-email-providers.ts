// Public email providers (TRD open questions; spec workspace-name-suggestion, criterion 4): an
// address at one of them says nothing about a company, so its domain is never suggested as a
// workspace name. A closed list, extended by a code change, never by configuration.
export const PUBLIC_EMAIL_PROVIDERS: readonly string[] = [
    'gmail.com',
    'googlemail.com',
    'outlook.com',
    'hotmail.com',
    'live.com',
    'yahoo.com',
    'icloud.com',
    'proton.me',
    'protonmail.com',
    'gmx.de',
    'web.de',
    'wp.pl',
    'o2.pl',
    'onet.pl',
    'interia.pl',
];
