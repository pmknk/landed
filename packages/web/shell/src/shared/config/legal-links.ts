// The footer's legal pages: fixed URLs on the public Landed website, built in (ADR 0005).
// The domain is pending confirmation by the product owner.
const LANDED_WEBSITE = 'https://landed.dev';

export const LEGAL_LINKS = {
    terms: `${LANDED_WEBSITE}/terms`,
    privacy: `${LANDED_WEBSITE}/privacy`,
    security: `${LANDED_WEBSITE}/security`,
} as const;
