import {
    MAX_PIPELINE_DESCRIPTION_LENGTH,
    PipelineColor,
    PipelineName,
    type Pipeline,
} from '@landed/contracts';
import {
    Button,
    Dialog,
    DialogBody,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
    Field,
    Input,
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@landed/design-system';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { PIPELINE_COLOR_TONE } from '../../../entities/pipeline';
import { PIPELINE_NAMESPACE } from '../../../shared/i18n/pipeline-messages';

/** "Start from" for a new pipeline: an empty map, or a copy of one of the project's. */
const EMPTY = '__empty';

/** What the dialog hands back. */
export interface PipelineDetailsValue {
    readonly name: string;
    readonly description: string;
    readonly color: PipelineColor;
    /** New pipelines: the pipeline whose map it copies; null for an empty one. */
    readonly copyOf: string | null;
}

export interface PipelineDetailsDialogProps {
    readonly open: boolean;
    readonly onOpenChange: (open: boolean) => void;
    /** `new` asks where it starts from; `rename` edits an existing one's details. */
    readonly mode: 'new' | 'rename';
    readonly initial: PipelineDetailsValue;
    /** The project's pipelines, for "Start from". */
    readonly pipelines: readonly Pipeline[];
    readonly pending: boolean;
    readonly onSubmit: (value: PipelineDetailsValue) => void;
}

/** "New pipeline" / "Rename pipeline": its name, description, colour (and where it starts). */
export function PipelineDetailsDialog(props: PipelineDetailsDialogProps) {
    const { t } = useTranslation(PIPELINE_NAMESPACE);
    return (
        <Dialog open={props.open} onOpenChange={props.onOpenChange}>
            <DialogContent closeLabel={t('pipelines.cancel')} className="max-w-[30rem] gap-0 p-0">
                <DialogHeader className="gap-1.5 px-5 pt-5">
                    <DialogTitle className="text-h2">
                        {t(props.mode === 'new' ? 'pipelines.newTitle' : 'pipelines.renameTitle')}
                    </DialogTitle>
                    <DialogDescription className="text-text-2">
                        {t(props.mode === 'new' ? 'pipelines.newText' : 'pipelines.renameText')}
                    </DialogDescription>
                </DialogHeader>
                {props.open && <DetailsForm {...props} />}
            </DialogContent>
        </Dialog>
    );
}

function DetailsForm({
    mode,
    initial,
    pipelines,
    pending,
    onSubmit,
    onOpenChange,
}: PipelineDetailsDialogProps) {
    const { t } = useTranslation(PIPELINE_NAMESPACE);
    const colorId = useId();
    const startId = useId();
    const [name, setName] = useState(initial.name);
    const [description, setDescription] = useState(initial.description);
    const [color, setColor] = useState<PipelineColor>(initial.color);
    const [copyOf, setCopyOf] = useState<string | null>(initial.copyOf);
    const [touched, setTouched] = useState(false);
    const nameOk = PipelineName.safeParse(name).success;
    return (
        <form
            noValidate
            onSubmit={(event) => {
                event.preventDefault();
                setTouched(true);
                if (!nameOk || pending) return;
                onSubmit({ name: name.trim(), description: description.trim(), color, copyOf });
            }}
        >
            <DialogBody className="flex flex-col gap-4 px-5 py-[1.125rem]">
                <Field
                    label={t('pipelines.name')}
                    error={touched && !nameOk ? t('pipelines.nameInvalid') : undefined}
                >
                    <Input
                        type="text"
                        autoComplete="off"
                        value={name}
                        maxLength={40}
                        placeholder={t('pipelines.namePlaceholder')}
                        onChange={(event) => setName(event.target.value)}
                    />
                </Field>
                <Field
                    label={t('pipelines.description')}
                    description={t('pipelines.descriptionHint')}
                >
                    <Input
                        type="text"
                        autoComplete="off"
                        value={description}
                        maxLength={MAX_PIPELINE_DESCRIPTION_LENGTH}
                        onChange={(event) => setDescription(event.target.value)}
                    />
                </Field>
                <div className="grid gap-4 sm:grid-cols-2">
                    <div className="flex flex-col gap-1.5">
                        <label htmlFor={colorId} className="font-medium">
                            {t('pipelines.color')}
                        </label>
                        <Select
                            value={color}
                            onValueChange={(value) => {
                                const parsed = PipelineColor.safeParse(value);
                                if (parsed.success) setColor(parsed.data);
                            }}
                        >
                            <SelectTrigger id={colorId}>
                                <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                                {PipelineColor.options.map((one) => (
                                    <SelectItem key={one} value={one}>
                                        <span className="inline-flex items-center gap-2">
                                            <span
                                                aria-hidden="true"
                                                className={`size-2.5 rounded-full border ${PIPELINE_COLOR_TONE[one]}`}
                                            />
                                            {t(`pipelines.colors.${one}`)}
                                        </span>
                                    </SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                    </div>
                    {mode === 'new' && (
                        <div className="flex flex-col gap-1.5">
                            <label htmlFor={startId} className="font-medium">
                                {t('pipelines.startFrom')}
                            </label>
                            <Select
                                value={copyOf ?? EMPTY}
                                onValueChange={(value) => setCopyOf(value === EMPTY ? null : value)}
                            >
                                <SelectTrigger id={startId}>
                                    <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value={EMPTY}>
                                        {t('pipelines.startEmpty')}
                                    </SelectItem>
                                    {pipelines.map((pipeline) => (
                                        <SelectItem key={pipeline.id} value={pipeline.id}>
                                            {t('pipelines.startCopy', { name: pipeline.name })}
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        </div>
                    )}
                </div>
            </DialogBody>
            <DialogFooter className="border-t border-line px-5 py-3.5">
                <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>
                    {t('pipelines.cancel')}
                </Button>
                <Button type="submit" loading={pending} loadingLabel="">
                    {t(mode === 'new' ? 'pipelines.create' : 'pipelines.saveDetails')}
                </Button>
            </DialogFooter>
        </form>
    );
}
