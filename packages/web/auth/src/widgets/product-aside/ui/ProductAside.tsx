import { Check, Rocket, ShieldCheck, UserCheck, Workflow, type LucideIcon } from 'lucide-react';
import { useId, type CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import { AUTH_NAMESPACE } from '../../../shared/i18n/auth-messages';

/** Each card's message key under `aside.cards`, its decorative icon and its tile, in the drawn order. */
const CARDS: ReadonlyArray<readonly [string, LucideIcon, string]> = [
    ['flow', Workflow, 'bg-tile-1 text-tile-1-text'],
    ['checked', ShieldCheck, 'bg-tile-2 text-tile-2-text'],
    ['gates', UserCheck, 'bg-tile-3 text-tile-3-text'],
    ['ships', Rocket, 'bg-tile-4 text-tile-4-text'],
];

/** The steps every run goes through, in order: message keys under `aside.steps`. */
type Step = 'ticket' | 'spec' | 'code' | 'review' | 'verify' | 'deploy';

/** What Landed works with, as chips under the cards: message keys under `aside.worksWith`. */
const WORKS_WITH = ['tracker', 'repos', 'ci'] as const;

/** How far the drawn run has got with a step. */
const StepState = { Done: 'done', Running: 'running', Gate: 'gate' } as const;
type StepState = (typeof StepState)[keyof typeof StepState];

/**
 * The drawn run: each step's state and what it shows on its right. Ticket keys, file names
 * and diff counts are data, the same in every language; `label` is a message key.
 */
const PREVIEW_STEPS: ReadonlyArray<{
    readonly step: Step;
    readonly state: StepState;
    readonly detail?: string;
    readonly label?: string;
}> = [
    { step: 'ticket', state: StepState.Done, detail: 'LND-142' },
    { step: 'spec', state: StepState.Done, detail: 'spec.md' },
    { step: 'code', state: StepState.Done, detail: '+412 −38' },
    { step: 'review', state: StepState.Done, label: 'aside.preview.approved' },
    { step: 'verify', state: StepState.Running, detail: '14/18' },
    { step: 'deploy', state: StepState.Gate, label: 'aside.preview.approval' },
];

/** The ticket the drawn run works on: data, the same in every language. */
const PREVIEW_TICKET = 'LND-142 · Add CSV export to reports';

/** The round marker of a drawn step. */
const MARKER =
    'relative z-10 inline-flex size-[1.125rem] shrink-0 items-center justify-center rounded-full';

/** A step's marker: a check when done, a turning ring while running, a dashed gate waiting. */
function StepMarker({ state }: { readonly state: StepState }) {
    if (state === StepState.Done) {
        return (
            <span className={`${MARKER} bg-ok text-primary-foreground`}>
                <Check className="size-2.5" strokeWidth={3.5} />
            </span>
        );
    }
    if (state === StepState.Running) {
        return (
            <span className={`${MARKER} bg-background`}>
                <span className="m-spin size-3.5 rounded-full border-2 border-link border-t-transparent" />
            </span>
        );
    }
    return (
        <span
            className={`${MARKER} border-[1.5px] border-dashed border-warn bg-background text-warn-text`}
        >
            <UserCheck className="size-2.5" strokeWidth={2.5} />
        </span>
    );
}

/** A step's progress bar: full when done, sweeping while running, empty at a gate. */
function StepBar({ state }: { readonly state: StepState }) {
    if (state === StepState.Running) {
        return <span className="m-indet h-1.5 flex-1 rounded-[3px] bg-line-2" />;
    }
    return (
        <span className="flex h-1.5 flex-1 overflow-hidden rounded-[3px] bg-line-2">
            {state === StepState.Done && <span className="m-bar h-full w-full bg-ok-line" />}
        </span>
    );
}

/**
 * A drawn run, decorative (hidden from assistive technology): a window frame with the ticket
 * it works on, the six steps from ticket to deploy, each checked off in turn, verification
 * under way and deploy waiting at a human gate, and the run's tally.
 */
function PipelinePreview() {
    const { t } = useTranslation(AUTH_NAMESPACE);
    return (
        <div
            aria-hidden="true"
            className="shrink-0 overflow-hidden rounded-box border border-line bg-background shadow-lift"
        >
            <div className="flex items-center gap-2.5 border-b border-line px-3 py-2">
                <span className="flex gap-[5px]">
                    <span className="size-2 rounded-full bg-line-3" />
                    <span className="size-2 rounded-full bg-line-3" />
                    <span className="size-2 rounded-full bg-line-3" />
                </span>
                <span className="min-w-0 flex-1 truncate rounded-sm bg-muted-bg px-2.5 py-0.5 font-mono text-mono-sm text-muted-foreground">
                    {PREVIEW_TICKET}
                </span>
                <span className="inline-flex items-center gap-1.5 text-caption font-normal text-info-text">
                    <span className="m-pulse size-1.5 rounded-full bg-link" />
                    {t('aside.preview.running')}
                </span>
            </div>
            <ol className="relative flex h-48 flex-col justify-between p-3.5">
                {/* The rail the markers sit on. */}
                <span className="absolute top-6 bottom-6 left-[1.3125rem] w-px bg-line-2" />
                {PREVIEW_STEPS.map(({ step, state, detail, label }, index) => (
                    <li
                        key={step}
                        className="m-rise flex items-center gap-3"
                        style={{ '--d': index } as CSSProperties}
                    >
                        <StepMarker state={state} />
                        <span
                            className={`w-13 font-mono text-mono-sm ${
                                state === StepState.Done
                                    ? 'text-foreground'
                                    : 'text-muted-foreground'
                            }`}
                        >
                            {t(`aside.steps.${step}`)}
                        </span>
                        <StepBar state={state} />
                        {label ? (
                            <span
                                className={`w-17 rounded-[4px] px-1.5 py-px text-center font-mono text-[0.625rem] leading-3.5 ${
                                    state === StepState.Gate
                                        ? 'bg-warn-bg text-warn-text'
                                        : 'bg-ok-bg text-ok-text'
                                }`}
                            >
                                {t(label)}
                            </span>
                        ) : (
                            <span className="w-17 text-end font-mono text-[0.625rem] leading-3.5 text-muted-foreground">
                                {detail}
                            </span>
                        )}
                    </li>
                ))}
            </ol>
            <div className="flex items-center justify-between border-t border-line px-3 py-2 text-small text-muted-foreground">
                <span>{t('aside.preview.run')}</span>
                <span className="flex items-center gap-1.5">
                    <span className="font-mono font-bold text-foreground">4</span>
                    {t('aside.preview.passed')}
                    <span className="font-mono font-bold text-foreground">1</span>
                    {t('aside.preview.gate')}
                </span>
            </div>
        </div>
    );
}

/**
 * The product summary beside the sign-in and sign-up forms (below them on narrow screens), as
 * drawn: the headline, a drawn run, four cards that lift on hover and what Landed works with.
 */
export function ProductAside() {
    const { t } = useTranslation(AUTH_NAMESPACE);
    const headlineId = useId();
    return (
        <aside
            aria-labelledby={headlineId}
            className="flex min-w-0 flex-[1_1_23.75rem] flex-col gap-5 border-t border-line bg-surface px-[clamp(1.25rem,3vw,2.5rem)] py-10 min-[56.25rem]:h-dvh min-[56.25rem]:max-w-130 min-[56.25rem]:overflow-y-auto min-[56.25rem]:border-t-0 min-[56.25rem]:border-s min-[56.25rem]:[scrollbar-width:thin]"
        >
            <div className="flex flex-col gap-2.5">
                <h2
                    id={headlineId}
                    className="text-h1 tracking-[-0.015em] [overflow-wrap:anywhere]"
                >
                    {t('aside.headline')}
                </h2>
                <p className="text-[0.875rem] leading-[1.375rem] text-muted-foreground">
                    {t('aside.intro')}
                </p>
            </div>
            <PipelinePreview />
            <ul className="flex flex-col gap-2.5">
                {CARDS.map(([card, Icon, tile], index) => (
                    <li
                        key={card}
                        className={`lift flex gap-3.5 rounded-box border border-line bg-background p-3.5 ${
                            index === CARDS.length - 1 ? '[@media(max-height:50rem)]:hidden' : ''
                        }`}
                    >
                        <span
                            aria-hidden="true"
                            className={`inline-flex size-9 shrink-0 items-center justify-center rounded-ctl ${tile}`}
                        >
                            <Icon className="size-[1.125rem]" strokeWidth={1.8} />
                        </span>
                        <div>
                            <h3 className="text-h4">{t(`aside.cards.${card}.title`)}</h3>
                            <p className="text-small text-muted-foreground">
                                {t(`aside.cards.${card}.body`)}
                            </p>
                        </div>
                    </li>
                ))}
            </ul>
            <ul aria-label={t('aside.worksWithLabel')} className="flex flex-wrap gap-2">
                {WORKS_WITH.map((tool) => (
                    <li
                        key={tool}
                        className="rounded-full border border-line px-2.5 py-0.5 font-mono text-mono-sm text-muted-foreground"
                    >
                        {t(`aside.worksWith.${tool}`)}
                    </li>
                ))}
            </ul>
        </aside>
    );
}
