import type { TestEnvironment } from '@landed/contracts';
import { Badge } from '@landed/design-system';
import { FlaskConical } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { LIBRARY_NAMESPACE } from '../../../shared/i18n/library-messages';
import { RailCard } from '../../../shared/ui/RailCard';

export interface TestEnvironmentCardProps {
    readonly environment: TestEnvironment;
}

/**
 * A test environment skill's card: its url and start/stop commands, whether tests may change
 * its data, the worker secrets it names (names only), the roles it signs in as, and its data
 * hooks — the ones that change data marked refused where changes are forbidden.
 */
export function TestEnvironmentCard({ environment }: TestEnvironmentCardProps) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const forbidden = environment.dbChanges === 'forbidden';
    return (
        <RailCard title={t('tests.env.heading')}>
            <p className="flex items-center gap-2 text-small">
                <FlaskConical aria-hidden="true" className="size-3.5 text-info-text" />
                <span className="font-mono text-mono-sm font-semibold">{environment.name}</span>
            </p>
            <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1.5 text-small">
                <dt className="text-muted-foreground">{t('tests.env.url')}</dt>
                <dd className="font-mono text-mono-sm [overflow-wrap:anywhere]">
                    {environment.url || '—'}
                </dd>
                {environment.start !== '' && (
                    <>
                        <dt className="text-muted-foreground">{t('tests.env.start')}</dt>
                        <dd className="font-mono text-mono-sm [overflow-wrap:anywhere]">
                            {environment.start}
                        </dd>
                    </>
                )}
                {environment.stop !== '' && (
                    <>
                        <dt className="text-muted-foreground">{t('tests.env.stop')}</dt>
                        <dd className="font-mono text-mono-sm [overflow-wrap:anywhere]">
                            {environment.stop}
                        </dd>
                    </>
                )}
                <dt className="text-muted-foreground">{t('tests.env.dbChanges')}</dt>
                <dd>
                    <Badge variant={forbidden ? 'warn' : 'ok'}>
                        {forbidden ? t('tests.env.forbidden') : t('tests.env.allowed')}
                    </Badge>
                </dd>
                <dt className="text-muted-foreground">{t('tests.env.secrets')}</dt>
                <dd className="flex flex-wrap gap-1">
                    {environment.secrets.length === 0
                        ? t('tests.env.none')
                        : environment.secrets.map((name) => (
                              <span
                                  key={name}
                                  className="rounded-[5px] bg-muted-bg px-1.5 font-mono text-caption"
                              >
                                  {name}
                              </span>
                          ))}
                </dd>
                <dt className="text-muted-foreground">{t('tests.env.logins')}</dt>
                <dd>
                    {environment.logins.map(({ role }) => role).join(', ') || t('tests.env.none')}
                </dd>
            </dl>
            {environment.hooks.length > 0 && (
                <div className="flex flex-col gap-1">
                    <p className="text-small text-muted-foreground">{t('tests.env.hooks')}</p>
                    <ul className="flex flex-col gap-1 text-small">
                        {environment.hooks.map((hook) => {
                            const refused = hook.changesData && forbidden;
                            return (
                                <li key={hook.name} className="flex flex-wrap items-center gap-1.5">
                                    <span
                                        className={`font-mono text-mono-sm ${refused ? 'text-muted-foreground line-through' : ''}`}
                                    >
                                        {hook.name}
                                    </span>
                                    <span className="text-caption text-muted-foreground">
                                        {hook.kind} ·{' '}
                                        {hook.changesData
                                            ? t('tests.env.changesData')
                                            : t('tests.env.readOnly')}
                                    </span>
                                    {refused && (
                                        <Badge variant="err">{t('tests.env.refused')}</Badge>
                                    )}
                                </li>
                            );
                        })}
                    </ul>
                </div>
            )}
        </RailCard>
    );
}
