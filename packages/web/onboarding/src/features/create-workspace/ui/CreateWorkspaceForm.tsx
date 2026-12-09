import { useQueryClient } from '@tanstack/react-query';
import {
    Alert,
    AlertDescription,
    AlertTitle,
    Button,
    Field,
    Input,
    type InputProps,
} from '@landed/design-system';
import { sessionQueries } from '@landed/web-auth';
import { useApiClient, type FieldIssue } from '@landed/web-shell';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { ONBOARDING_NAMESPACE } from '../../../shared/i18n/onboarding-messages';
import { useCreateWorkspace } from '../api/create-workspace.mutation';
import {
    createWorkspaceFailure,
    CreateWorkspaceFailureKind,
} from '../model/create-workspace-error';
import { CreateWorkspaceOutcome } from '../model/create-workspace-outcome';
import {
    createWorkspaceIssueMessage,
    isCreateWorkspaceField,
    useCreateWorkspaceForm,
} from '../model/create-workspace.form';
import { suggestWorkspaceName } from '../model/suggest-workspace-name';

export interface CreateWorkspaceFormProps {
    /** The signed-in user's email and name, which the suggested name comes from. */
    readonly email: string;
    readonly name: string;
    /**
     * Called once the user has a workspace (created now, or already there, as `outcome` says)
     * and the session has been fetched again; where they land is not the form's.
     */
    readonly onCreated: (outcome: CreateWorkspaceOutcome) => void;
    /** Told when the banner appears or goes, so the page can put "Error: " in its title. */
    readonly onFailureChange?: (failed: boolean) => void;
}

/** The first letter of the name as its tile shows it; "?" while there is none. */
function initialOf(name: string | undefined): string {
    const [first] = Array.from((name ?? '').trim());
    return first ? first.toLocaleUpperCase() : '?';
}

interface NameInputProps extends InputProps {
    /** The name's first letter, drawn in a tile inside the field's start. */
    readonly initial: string;
}

/**
 * The name's input with the workspace's tile, decorative, inside its start; every other prop,
 * and the ARIA wiring `Field` adds, go to the `<input>`.
 */
function NameInput({ initial, className, ...props }: NameInputProps) {
    return (
        <div className="relative">
            <span
                aria-hidden="true"
                className="pointer-events-none absolute top-2 left-2 inline-flex size-6 items-center justify-center rounded-sm bg-primary font-mono text-[0.6875rem] font-bold text-primary-foreground"
            >
                {initial}
            </span>
            <Input {...props} className={`ps-[2.625rem] ${className ?? ''}`} />
        </div>
    );
}

/** A banner shown for one failure; a new object each time, so focus moves to it every time. */
interface Banner {
    readonly attempt: number;
}

/**
 * Name the workspace and create it (TRD R2–R4, R6–R8): one field, prefilled with the
 * suggested name and described by what a workspace is usually named, and "Create workspace".
 * An invalid name is shown on the field, which takes focus, and nothing is sent. While the
 * request is pending the button shows its loading state and ignores presses. After a `201`, or
 * a `409` saying the user already has a workspace, the session is fetched again before
 * handing over. Any other failure shows one banner that takes focus and keeps the name; a
 * `401` is left to the session watcher.
 */
export function CreateWorkspaceForm({
    email,
    name,
    onCreated,
    onFailureChange,
}: CreateWorkspaceFormProps) {
    const { t } = useTranslation(ONBOARDING_NAMESPACE);
    const queryClient = useQueryClient();
    const apiClient = useApiClient();
    const [suggestedName] = useState(() => suggestWorkspaceName({ email, name }, t));
    const form = useCreateWorkspaceForm(suggestedName);
    const create = useCreateWorkspace();
    const [banner, setBanner] = useState<Banner | null>(null);
    const bannerRef = useRef<HTMLDivElement>(null);
    const attempts = useRef(0);
    const { errors } = form.formState;

    useEffect(() => {
        if (banner) bannerRef.current?.focus();
    }, [banner]);

    function showBanner(next: Banner | null): void {
        setBanner(next);
        onFailureChange?.(next !== null);
    }

    function clearBanner(): void {
        if (banner) showBanner(null);
    }

    /** Fetches the session again, so `/` finds the new workspace; a failure there is `/`'s. */
    async function handOver(outcome: CreateWorkspaceOutcome): Promise<void> {
        try {
            await queryClient.fetchQuery({
                ...sessionQueries.currentSession(apiClient),
                staleTime: 0,
            });
        } catch {
            // `/` loads the session itself; the workspace exists either way.
        }
        onCreated(outcome);
    }

    function markName(issues: readonly FieldIssue[]): void {
        const [first] = issues.filter(({ path: [field] }) => isCreateWorkspaceField(field));
        if (first) form.setError('name', { type: first.code }, { shouldFocus: true });
    }

    /** Runs only when the name passes the shared schema; otherwise marks the field. */
    const sendIfValid = form.handleSubmit(async (values) => {
        if (create.isPending) return;
        try {
            await create.mutateAsync(values);
        } catch (error) {
            const failure = createWorkspaceFailure(error);
            if (failure.kind === CreateWorkspaceFailureKind.AlreadyInAWorkspace) {
                await handOver(CreateWorkspaceOutcome.AlreadyInAWorkspace);
            } else if (failure.kind === CreateWorkspaceFailureKind.InvalidName) {
                markName(failure.issues);
            } else if (failure.kind === CreateWorkspaceFailureKind.NotCreated) {
                showBanner({ attempt: (attempts.current += 1) });
            }
            return;
        }
        await handOver(CreateWorkspaceOutcome.Created);
    });

    function submit(event: FormEvent<HTMLFormElement>): void {
        clearBanner();
        void sendIfValid(event);
    }

    const nameCode = errors.name?.type;
    const nameError = nameCode
        ? createWorkspaceIssueMessage({ path: ['name'], code: String(nameCode) })
        : undefined;

    return (
        <form
            noValidate
            onSubmit={submit}
            aria-label={t('createWorkspace.formLabel')}
            className="flex flex-col gap-[1.125rem]"
        >
            {banner && (
                <Alert
                    ref={bannerRef}
                    variant="err"
                    tabIndex={-1}
                    className="border-err-line [&>svg]:size-4"
                >
                    <AlertTitle>{t('createWorkspace.failed.title')}</AlertTitle>
                    <AlertDescription className="text-body text-err-text">
                        {t('createWorkspace.failed.text')}
                    </AlertDescription>
                </Alert>
            )}
            <Field
                label={t('createWorkspace.name')}
                description={t('createWorkspace.hint')}
                error={nameError}
            >
                <NameInput
                    initial={initialOf(form.watch('name'))}
                    type="text"
                    autoComplete="organization"
                    inputSize="lg"
                    {...form.register('name', { onChange: clearBanner })}
                />
            </Field>
            <Button
                type="submit"
                size="lg"
                loading={create.isPending}
                loadingLabel=""
                className="relative overflow-hidden font-medium"
            >
                {create.isPending ? (
                    <>
                        {t('createWorkspace.pending')}
                        <span
                            aria-hidden="true"
                            className="m-indet absolute inset-x-0 bottom-0 h-0.5"
                        />
                    </>
                ) : (
                    <>
                        {t('createWorkspace.submit')}
                        <span aria-hidden="true" className="arr">
                            →
                        </span>
                    </>
                )}
            </Button>
        </form>
    );
}
