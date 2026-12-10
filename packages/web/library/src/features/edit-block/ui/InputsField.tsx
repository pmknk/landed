import { scriptInputVariable, type BlockInput, type BlockKind } from '@landed/contracts';
import { Checkbox, Input } from '@landed/design-system';
import { CircleAlert } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { LIBRARY_NAMESPACE } from '../../../shared/i18n/library-messages';
import { Code } from '../../../shared/ui/Code';
import type { BlockErrors } from '../model/block-draft';
import { AddButton } from './AddButton';
import { RemoveButton } from './RemoveButton';

export interface InputsFieldProps {
    readonly kind: BlockKind;
    readonly inputs: readonly BlockInput[];
    readonly onChange: (inputs: BlockInput[]) => void;
    readonly readOnly: boolean;
    readonly errors: BlockErrors;
}

/**
 * A block's inputs: one row each — its name (mono), what the caller should pass, whether it must
 * be passed, and remove — then "+ Add input". A script block's row shows the environment
 * variable the script reads it from.
 */
export function InputsField({ kind, inputs, onChange, readOnly, errors }: InputsFieldProps) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);

    function change(index: number, input: BlockInput): void {
        onChange(inputs.map((one, at) => (at === index ? input : one)));
    }

    function add(): void {
        const taken = new Set(inputs.map(({ name }) => name));
        let name = 'input';
        for (let count = 2; taken.has(name); count += 1) name = `input_${count}`;
        onChange([...inputs, { name, description: '', required: true }]);
    }

    return (
        <div className="flex flex-col gap-2">
            {inputs.length > 0 ? (
                <div className="overflow-hidden rounded-box border border-line">
                    <div
                        aria-hidden="true"
                        className="hidden grid-cols-[11rem_minmax(0,1fr)_6.5rem_2rem] gap-3 border-b border-line bg-surface px-3.5 py-2 text-small text-muted-foreground sm:grid"
                    >
                        <span>{t('block.inputName')}</span>
                        <span>{t('block.inputDescription')}</span>
                    </div>
                    <ul aria-label={t('block.inputs')}>
                        {inputs.map((input, index) => {
                            const nameError = errors[`inputs.${index}.name`];
                            const descriptionError = errors[`inputs.${index}.description`];
                            return (
                                <li
                                    key={index}
                                    className="grid items-start gap-x-3 gap-y-1.5 border-t border-line px-3.5 py-2.5 first:border-t-0 sm:grid-cols-[11rem_minmax(0,1fr)_6.5rem_2rem]"
                                >
                                    <div className="flex min-w-0 flex-col gap-1">
                                        <Input
                                            aria-label={t('block.inputNameOf', {
                                                index: index + 1,
                                            })}
                                            aria-invalid={nameError ? true : undefined}
                                            value={input.name}
                                            readOnly={readOnly}
                                            autoComplete="off"
                                            spellCheck={false}
                                            className="font-mono"
                                            onChange={(event) =>
                                                change(index, {
                                                    ...input,
                                                    name: event.target.value,
                                                })
                                            }
                                        />
                                        {kind === 'script' && input.name !== '' && (
                                            <span className="text-caption text-muted-foreground">
                                                <Code>${scriptInputVariable(input.name)}</Code>
                                            </span>
                                        )}
                                    </div>
                                    <Input
                                        aria-label={t('block.inputDescriptionOf', {
                                            name: input.name,
                                        })}
                                        aria-invalid={descriptionError ? true : undefined}
                                        value={input.description}
                                        readOnly={readOnly}
                                        placeholder={t('block.inputDescriptionPlaceholder')}
                                        autoComplete="off"
                                        onChange={(event) =>
                                            change(index, {
                                                ...input,
                                                description: event.target.value,
                                            })
                                        }
                                    />
                                    <div className="flex min-h-8 items-center">
                                        <Checkbox
                                            checked={input.required}
                                            disabled={readOnly}
                                            label={t('block.inputRequired')}
                                            aria-label={t('block.inputRequiredOf', {
                                                name: input.name,
                                            })}
                                            onChange={(event) =>
                                                change(index, {
                                                    ...input,
                                                    required: event.target.checked,
                                                })
                                            }
                                        />
                                    </div>
                                    {!readOnly && (
                                        <RemoveButton
                                            label={t('remove', { name: input.name })}
                                            onClick={() =>
                                                onChange(inputs.filter((_, at) => at !== index))
                                            }
                                        />
                                    )}
                                    {(nameError ?? descriptionError) && (
                                        <p
                                            role="alert"
                                            className="flex items-start gap-1.5 text-small text-err-text sm:col-span-4"
                                        >
                                            <CircleAlert
                                                aria-hidden="true"
                                                className="mt-0.5 size-3.5 shrink-0"
                                            />
                                            {nameError ?? descriptionError}
                                        </p>
                                    )}
                                </li>
                            );
                        })}
                    </ul>
                </div>
            ) : (
                <p className="text-small text-muted-foreground">{t('block.noInputs')}</p>
            )}
            {!readOnly && <AddButton label={t('block.addInput')} onClick={add} />}
        </div>
    );
}
