// Moved from web-projects so web-runs can add a section to Project settings; the Landed look
// (ADR 0050).
import { useId, type ReactNode } from 'react';

export interface SettingsSectionProps {
    /** The section's `h2`, which names it. */
    readonly title: ReactNode;
    /** Muted text under the title. */
    readonly description?: ReactNode;
    /** The `h2`'s id, when a control inside is named by it; a fresh one otherwise. */
    readonly headingId?: string;
    /** `danger` tints the edge, the title and the footer's line for an action that cannot be undone. */
    readonly tone?: 'default' | 'danger';
    /** Kept for callers; entrances were dropped (too much motion). */
    readonly step?: number;
    readonly children?: ReactNode;
}

/**
 * One part of a settings page (spec project-settings-sections): a `<section>` named by its `h2`,
 * drawn as a `surface` card rising in — a header with the title and an optional description, then
 * its body and footer (`SettingsSectionBody`, `SettingsSectionFooter`), which a form may wrap.
 */
export function SettingsSection({
    title,
    description,
    headingId,
    tone = 'default',
    children,
}: SettingsSectionProps) {
    const ownId = useId();
    const id = headingId ?? ownId;
    const danger = tone === 'danger';
    return (
        <section
            aria-labelledby={id}
            data-tone={tone}
            className={`group/settings flex min-w-0 flex-col overflow-hidden rounded-box border bg-surface ${
                danger ? 'border-err-line' : 'border-line'
            }`}
        >
            <header className={`flex flex-col gap-0.5 px-5 pt-4.5 ${danger ? 'pb-4.5' : 'pb-1'}`}>
                <h2 id={id} className={`text-h2 ${danger ? 'text-err-text' : ''}`}>
                    {title}
                </h2>
                {description && (
                    <p className="text-muted-foreground wrap-break-word">{description}</p>
                )}
            </header>
            {children}
        </section>
    );
}

/** A settings section's controls, between its header and its footer. */
export function SettingsSectionBody({ children }: { readonly children: ReactNode }) {
    return <div className="flex min-w-0 flex-col gap-5 px-5 pt-3 pb-5">{children}</div>;
}

/**
 * A settings section's action bar: a `bg` strip under a line, its actions at the row's end (at
 * its start in a danger section).
 */
export function SettingsSectionFooter({ children }: { readonly children: ReactNode }) {
    return (
        <div
            className={[
                'flex flex-wrap items-center justify-end gap-3 border-t border-line bg-background px-5 py-3',
                'group-data-[tone=danger]/settings:justify-start group-data-[tone=danger]/settings:border-err-line',
            ].join(' ')}
        >
            {children}
        </div>
    );
}
