import { CodeEditor, type CodeEditorLabels, type CodeEditorProps } from '@landed/design-system';
import { useTranslation } from 'react-i18next';
import { COMMON_NAMESPACE } from '../i18n/common-messages';

export interface TranslatedCodeEditorProps extends Omit<CodeEditorProps, 'labels'> {
    /** The field's name, for the toolbar's and the full-screen button's names. */
    readonly fieldLabel: string;
}

/** The code editor's words in the reader's language, for a field called `fieldLabel`. */
export function useCodeEditorLabels(fieldLabel: string): CodeEditorLabels {
    const { t } = useTranslation(COMMON_NAMESPACE);
    return {
        languages: {
            bash: t('codeEditor.languages.bash'),
            javascript: t('codeEditor.languages.javascript'),
            python: t('codeEditor.languages.python'),
            json: t('codeEditor.languages.json'),
            yaml: t('codeEditor.languages.yaml'),
            markdown: t('codeEditor.languages.markdown'),
            plain: t('codeEditor.languages.plain'),
        },
        format: t('codeEditor.format'),
        wrap: t('codeEditor.wrap'),
        expand: t('codeEditor.expand', { field: fieldLabel }),
        find: t('codeEditor.find'),
        done: t('codeEditor.done'),
        close: t('codeEditor.close'),
        insertValue: t('codeEditor.insertValue'),
        insert: t('codeEditor.insert'),
        inputs: t('codeEditor.inputs'),
        inputsText: t('codeEditor.inputsText'),
        outputs: t('codeEditor.outputs'),
        toolbar: t('codeEditor.toolbar', { field: fieldLabel }),
        lines: (count) => t('codeEditor.lines', { count }),
        problems: (count) => t('codeEditor.problems', { count }),
        problemAt: (line, message) => t('codeEditor.problemAt', { line, message }),
        position: (line, column) => t('codeEditor.position', { line, column }),
        spaces: (count) => t('codeEditor.spaces', { count }),
        hintIndents: t('codeEditor.hintIndents'),
        hintThen: t('codeEditor.hintThen'),
        hintLeaves: t('codeEditor.hintLeaves'),
        hintFind: t('codeEditor.hintFind'),
        hintFormat: t('codeEditor.hintFormat'),
        fullscreenNote: t('codeEditor.fullscreenNote'),
        valid: t('codeEditor.valid'),
    };
}

/** The design system's code editor, its words in the reader's language. */
export function TranslatedCodeEditor({ fieldLabel, ...props }: TranslatedCodeEditorProps) {
    const labels = useCodeEditorLabels(fieldLabel);
    return <CodeEditor {...props} title={props.title ?? fieldLabel} labels={labels} />;
}
