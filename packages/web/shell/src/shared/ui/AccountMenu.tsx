import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuRadioGroup,
    DropdownMenuRadioItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
    ThemePreference,
    useTheme,
} from '@landed/design-system';
import { EllipsisVertical, Monitor, Moon, Sun, type LucideIcon } from 'lucide-react';
import { useId, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { LEGAL_LINKS } from '../config/legal-links';
import { COMMON_NAMESPACE } from '../i18n/common-messages';

export interface AccountMenuProps {
    readonly userName: string;
    readonly userEmail: string;
    /** The user's role in the workspace, already in the reader's language. */
    readonly roleLabel: string;
    /** Another domain's menu items, last in the menu (ADR 0017). */
    readonly accountActions?: ReactNode;
}

/** The theme choices in the drawn order, as the theme toggle offers them. */
const THEMES: ReadonlyArray<readonly [ThemePreference, LucideIcon]> = [
    [ThemePreference.Dark, Moon],
    [ThemePreference.Light, Sun],
    [ThemePreference.System, Monitor],
];

/** The legal pages in the drawn order. */
const LEGAL_PAGES = ['terms', 'privacy', 'security'] as const satisfies ReadonlyArray<
    keyof typeof LEGAL_LINKS
>;

/**
 * Up to two letters for the avatar: the first of the first and of the last word of `name`; the
 * email's first letter when the user gave no name.
 */
function initialsOf(name: string, email: string): string {
    const words = (name.trim() || email).split(/\s+/).filter(Boolean);
    const first = words[0] ? Array.from(words[0])[0] : undefined;
    const last = words.length > 1 ? Array.from(words.at(-1) ?? '')[0] : undefined;
    return [first, last].filter(Boolean).join('').toLocaleUpperCase();
}

/**
 * The account button at the bottom of the workspace navigation:
 * the user's initials, name (the email without one) and role, which opens the account menu — the email, the theme
 * (dark, light or system, the design system's ThemeProvider), the legal links and the
 * `accountActions` slot (Sign out, ADR 0017). The menu is drawn inline, inside the navigation.
 */
export function AccountMenu({ userName, userEmail, roleLabel, accountActions }: AccountMenuProps) {
    const { t } = useTranslation(COMMON_NAMESPACE);
    const theme = useTheme();
    const themeLabelId = useId();

    return (
        <DropdownMenu>
            <DropdownMenuTrigger className="flex min-h-11 w-full min-w-0 items-center gap-2.5 rounded-ctl px-2 py-1.5 text-start transition-colors duration-150 hover:bg-muted-bg data-[state=open]:bg-muted-bg">
                <span
                    aria-hidden="true"
                    className="inline-flex size-7 shrink-0 items-center justify-center rounded-full bg-primary text-small font-semibold text-primary-foreground"
                >
                    {initialsOf(userName, userEmail)}
                </span>
                <span className="grid min-w-0 flex-1">
                    <span className="truncate text-body font-medium">
                        {userName.trim() || userEmail}
                    </span>
                    {/* Keeps the name and the role apart in the button's accessible name. */}{' '}
                    <span className="truncate text-caption text-muted-foreground">{roleLabel}</span>
                </span>
                <EllipsisVertical
                    aria-hidden="true"
                    className="size-3.5 shrink-0 text-muted-foreground"
                />
            </DropdownMenuTrigger>
            <DropdownMenuContent
                inline
                side="top"
                align="start"
                aria-label={t('workspaceNav.accountMenu')}
                className="w-(--radix-dropdown-menu-trigger-width)"
            >
                <DropdownMenuLabel className="[overflow-wrap:anywhere]">
                    {userEmail}
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuLabel id={themeLabelId}>{t('theme.group')}</DropdownMenuLabel>
                <DropdownMenuRadioGroup
                    aria-labelledby={themeLabelId}
                    value={theme.preference}
                    onValueChange={(preference) =>
                        theme.setPreference(preference as ThemePreference)
                    }
                >
                    {THEMES.map(([preference, Icon]) => (
                        <DropdownMenuRadioItem
                            key={preference}
                            value={preference}
                            // The menu stays open, so the new theme is seen where it was chosen.
                            onSelect={(event) => event.preventDefault()}
                        >
                            <Icon aria-hidden="true" />
                            {t(`theme.${preference}`)}
                        </DropdownMenuRadioItem>
                    ))}
                </DropdownMenuRadioGroup>
                <DropdownMenuSeparator />
                {LEGAL_PAGES.map((page) => (
                    <DropdownMenuItem key={page} asChild>
                        <a href={LEGAL_LINKS[page]}>{t(`footer.${page}`)}</a>
                    </DropdownMenuItem>
                ))}
                {accountActions && (
                    <>
                        <DropdownMenuSeparator />
                        {accountActions}
                    </>
                )}
            </DropdownMenuContent>
        </DropdownMenu>
    );
}
