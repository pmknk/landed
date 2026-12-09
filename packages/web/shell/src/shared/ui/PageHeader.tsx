import { Theme, ThemePreference, useTheme } from '@landed/design-system';
import { Moon, Sun } from 'lucide-react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { COMMON_NAMESPACE } from '../i18n/common-messages';
import { Brand } from './Brand';

export interface PageHeaderProps {
    /** The signed-in person's email, shown as plain text; nothing when signed out. */
    readonly email?: string;
    /** Another domain's actions, placed by `apps/web` after the theme switch (ADR 0017). */
    readonly actions?: ReactNode;
}

/**
 * The page's banner, drawn outside its `main`: the Landed brand, the signed-in email, the theme
 * switch and the actions slot, in that order, rising in as the page opens. Presentational only:
 * the page passes the email, the shell never reads the session (ADR 0017). A long email wraps
 * instead of widening the page.
 */
export function PageHeader({ email, actions }: PageHeaderProps) {
    return (
        <header className="flex flex-wrap items-center justify-between gap-4">
            <Brand />
            <div className="flex min-w-0 flex-wrap items-center justify-end gap-x-3 gap-y-2">
                {email !== undefined && (
                    <span className="min-w-0 text-small text-muted-foreground [overflow-wrap:anywhere]">
                        {email}
                    </span>
                )}
                <ThemeSwitch />
                {actions}
            </div>
        </header>
    );
}

/**
 * The theme switch of a page outside the workspace frame, as the frame's top bar draws it: one
 * press toggles dark and light, and the sun and the moon turn into each other.
 */
function ThemeSwitch() {
    const { t } = useTranslation(COMMON_NAMESPACE);
    const { theme, setPreference } = useTheme();
    const dark = theme === Theme.Dark;
    return (
        <button
            type="button"
            aria-label={t(dark ? 'theme.switchToLight' : 'theme.switchToDark')}
            onClick={() => setPreference(dark ? ThemePreference.Light : ThemePreference.Dark)}
            className="relative inline-flex size-8 items-center justify-center overflow-hidden rounded-ctl text-text-2 transition-colors duration-150 hover:bg-muted-bg hover:text-foreground focus-visible:shadow-focus focus-visible:outline-2 focus-visible:outline-transparent [&>svg]:absolute [&>svg]:size-4 [&>svg]:transition-[transform,opacity] [&>svg]:duration-500 [&>svg]:ease-(--spring)"
        >
            <Sun
                aria-hidden="true"
                className={dark ? 'rotate-0 opacity-100' : '-rotate-90 scale-50 opacity-0'}
            />
            <Moon
                aria-hidden="true"
                className={dark ? 'rotate-90 scale-50 opacity-0' : 'rotate-0 opacity-100'}
            />
        </button>
    );
}
