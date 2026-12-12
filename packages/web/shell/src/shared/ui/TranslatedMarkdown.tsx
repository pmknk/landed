import {
    Markdown,
    MarkdownEditor,
    type MarkdownEditorProps,
    type MarkdownProps,
} from '@landed/design-system';
import { useTranslation } from 'react-i18next';
import { COMMON_NAMESPACE } from '../i18n/common-messages';
import { useCodeEditorLabels } from './TranslatedCodeEditor';

export interface TranslatedMarkdownEditorProps extends Omit<MarkdownEditorProps, 'labels'> {
    /** The field's name, for the tab row's name ("Instructions: view"). */
    readonly fieldLabel: string;
}

/** The design system's Markdown field, its tabs named in the reader's language. */
export function TranslatedMarkdownEditor({ fieldLabel, ...props }: TranslatedMarkdownEditorProps) {
    const { t } = useTranslation(COMMON_NAMESPACE);
    const codeLabels = useCodeEditorLabels(fieldLabel);
    return (
        <MarkdownEditor
            {...props}
            codeLabels={props.editor === 'code' ? codeLabels : undefined}
            codeTitle={props.codeTitle ?? fieldLabel}
            labels={{
                write: t('markdown.write'),
                preview: t('markdown.preview'),
                split: t('markdown.split'),
                modes: t('markdown.modes', { field: fieldLabel }),
                empty: t('markdown.empty'),
                frontmatter: t('markdown.frontmatter'),
            }}
        />
    );
}

TranslatedMarkdownEditor.placesFieldAction = true;

/** Rendered Markdown, its frontmatter table named in the reader's language. */
export function TranslatedMarkdown(props: Omit<MarkdownProps, 'frontmatterLabel'>) {
    const { t } = useTranslation(COMMON_NAMESPACE);
    return <Markdown {...props} frontmatterLabel={t('markdown.frontmatter')} />;
}
