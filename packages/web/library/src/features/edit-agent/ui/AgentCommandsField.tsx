import { CommandPattern, CommandsMode, GUARD_RAIL_COMMANDS } from '@landed/contracts';
import {
    Alert,
    AlertDescription,
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from '@landed/design-system';
import { useId, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { LIBRARY_NAMESPACE } from '../../../shared/i18n/library-messages';
import { fieldMessage } from '../../../shared/lib/issue';
import { ChipListEditor } from '../../../shared/ui/ChipListEditor';
import { Code } from '../../../shared/ui/Code';
import { NATIVE_CHOICE } from '../../../shared/ui/text-styles';

export interface AgentCommandsFieldProps {
    /** The `h3` that names the group, for the radio group's name. */
    readonly labelledBy: string;
    readonly mode: CommandsMode;
    readonly commands: readonly string[];
    readonly onModeChange: (mode: CommandsMode) => void;
    readonly onCommandsChange: (commands: string[]) => void;
    readonly readOnly: boolean;
    readonly error: string | undefined;
    /** Who turned "All commands" on and when, as saved; null when it is not saved on. */
    readonly allowed: { readonly by: string; readonly at: string } | null;
}

/**
 * Access › Commands: "Only these commands" (the list, each one `Bash(<pattern>)`) or "All
 * commands" (plain `Bash`). Choosing "All commands" first asks to confirm, with what it lets
 * the agent do; while it is chosen a warning stays, with who turned it on and when, and the
 * list is kept but unused. The guard rails are named in both modes. Read only for a Member.
 */
export function AgentCommandsField({
    labelledBy,
    mode,
    commands,
    onModeChange,
    onCommandsChange,
    readOnly,
    error,
    allowed,
}: AgentCommandsFieldProps) {
    const { t, i18n } = useTranslation(LIBRARY_NAMESPACE);
    const [confirming, setConfirming] = useState(false);
    const name = useId();
    const all = mode === CommandsMode.enum.all;
    const guardRails = GUARD_RAIL_COMMANDS.join(', ');
    const when = (iso: string) =>
        new Date(iso).toLocaleString(i18n.language, { dateStyle: 'medium', timeStyle: 'short' });

    return (
        <>
            <div role="radiogroup" aria-labelledby={labelledBy} className="flex flex-col gap-1.5">
                <ModeRow
                    name={name}
                    checked={!all}
                    disabled={readOnly}
                    onChoose={() => onModeChange(CommandsMode.enum.listed)}
                    label={t('agent.commandsListed')}
                    hint={t('agent.commandsListedText')}
                />
                <ModeRow
                    name={name}
                    checked={all}
                    disabled={readOnly}
                    onChoose={() => setConfirming(true)}
                    label={t('agent.commandsAll')}
                    hint={t('agent.commandsAllText')}
                />
            </div>
            {all ? (
                <Alert variant="warn">
                    <AlertDescription className="flex flex-col gap-1.5">
                        <span>{t('agent.commandsAllWarning')}</span>
                        <span>{t('agent.commandsGuardRails', { commands: guardRails })}</span>
                        <span>
                            {allowed === null
                                ? t('agent.commandsAllUnsaved')
                                : t('agent.commandsAllowedBy', {
                                      name: allowed.by,
                                      when: when(allowed.at),
                                  })}
                        </span>
                    </AlertDescription>
                </Alert>
            ) : (
                <>
                    <ChipListEditor
                        label={t('agent.commands')}
                        items={commands}
                        onChange={onCommandsChange}
                        schema={CommandPattern}
                        addLabel={t('agent.addCommand')}
                        newLabel={t('agent.newCommand')}
                        cancelLabel={t('cancel')}
                        removeLabel={(command) => t('remove', { name: command })}
                        issueMessage={(code) => fieldMessage('commands', code)}
                        emptyText={t('agent.noCommands')}
                        placeholder="git diff *"
                        readOnly={readOnly}
                        error={error}
                    />
                    <p className="text-small text-muted-foreground">
                        <Trans t={t} i18nKey="agent.commandsNote" components={{ code: <Code /> }} />{' '}
                        {t('agent.commandsGuardRails', { commands: guardRails })}
                    </p>
                </>
            )}
            {all && commands.length > 0 && (
                <p className="text-small text-muted-foreground">
                    {t('agent.commandsKept', { count: commands.length })}
                </p>
            )}
            <AlertDialog open={confirming} onOpenChange={setConfirming}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>{t('agent.commandsAllConfirmTitle')}</AlertDialogTitle>
                        <AlertDialogDescription>
                            {t('agent.commandsAllWarning')}
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <ul className="flex list-disc flex-col gap-1 ps-5 text-small text-text-2">
                        <li>{t('agent.commandsAllRiskDelete')}</li>
                        <li>{t('agent.commandsAllRiskRead')}</li>
                        <li>{t('agent.commandsAllRiskLogins')}</li>
                        <li>{t('agent.commandsAllRiskNetwork')}</li>
                        <li>{t('agent.commandsAllStill', { commands: guardRails })}</li>
                    </ul>
                    <AlertDialogFooter>
                        <AlertDialogCancel>{t('cancel')}</AlertDialogCancel>
                        <AlertDialogAction
                            variant="destructive"
                            onClick={() => {
                                onModeChange(CommandsMode.enum.all);
                                setConfirming(false);
                            }}
                        >
                            {t('agent.commandsAllConfirm')}
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </>
    );
}

/** A native radio with its label and hint; choosing it does not check it by itself. */
function ModeRow({
    name,
    checked,
    disabled,
    onChoose,
    label,
    hint,
}: {
    readonly name: string;
    readonly checked: boolean;
    readonly disabled: boolean;
    readonly onChoose: () => void;
    readonly label: string;
    readonly hint: string;
}) {
    return (
        <label className="flex cursor-pointer items-start gap-2.5 has-disabled:cursor-default">
            <input
                type="radio"
                name={name}
                checked={checked}
                disabled={disabled && !checked}
                onChange={onChoose}
                className={NATIVE_CHOICE}
            />
            <span className="flex flex-col">
                <span>{label}</span>
                <span className="text-small text-muted-foreground">{hint}</span>
            </span>
        </label>
    );
}
