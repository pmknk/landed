// @landed/web-shell: what the app and the web features may import from the shell around every
// page — the API client, i18n, the root layout and its views, the brand, the page header and
// footer, the workspace frame (AppLayout) and its empty page, the a11y hooks, and the page
// helpers every domain needs.
export { useAnnounce, type Announce, type AnnounceOptions } from './shared/lib/a11y/useAnnounce';
export { useArrivalAnnouncement } from './shared/lib/a11y/useArrivalAnnouncement';
export { useDocumentTitle } from './shared/lib/a11y/useDocumentTitle';
export { useFocusAfterRender } from './shared/lib/a11y/useFocusAfterRender';
export { useStepwiseCount } from './shared/lib/render/useStepwiseCount';
export {
    AiChangeStatus,
    handAiPipelineChange,
    setAiChangeState,
    useAiChangeState,
    useAiPipelineChange,
    type AiChangeState,
    type AiPipelineChange,
} from './shared/lib/ai-changes/ai-changes';
export {
    requestAskAi,
    takeAskAiRequest,
    useAskAiRequest,
    type AskAiRequest,
} from './shared/lib/ask-ai/ask-ai-request';
export {
    PageContextProvider,
    usePageContext,
    useProvidePageContext,
    type PageContextValue,
} from './shared/lib/page-context/page-context';
export {
    ApiError,
    ApiErrorKind,
    HttpMethod,
    apiUrl,
    createApiClient,
    type ApiClient,
    type ApiClientOptions,
    type ApiErrorInit,
    type FieldIssue,
    type RequestOptions,
} from './shared/api/api-client';
export { createQueryClient } from './shared/api/query-client';
export { useApiClient, type RouterContext } from './shared/api/router-context';
export {
    AppLayout,
    type AppLayoutDock,
    type AppLayoutProps,
    type BreadcrumbLevel,
    type PageBadge,
} from './shared/ui/AppLayout';
export { Brand } from './shared/ui/Brand';
export { FILLS_FRAME, FILLS_FRAME_FROM_LG } from './shared/ui/fills-frame';
export { WORKSPACE_PAGES, WorkspacePath } from './shared/config/workspace-pages';
export { navigationCurrent, type NavigationCurrentOptions } from './shared/ui/navigation-current';
export {
    NAVIGATION_TILE_CLASS,
    NavigationItemStatus,
    NavigationTileTone,
    type NavigationItem,
    type NavigationSection,
    type NavigationSubItem,
} from './shared/ui/navigation-section';
export { EmptyCard } from './shared/ui/EmptyCard';
export { EmptyPage, type EmptyPageProps } from './shared/ui/EmptyPage';
export { LegalLinks, type LegalLinksProps } from './shared/ui/LegalLinks';
export { LoadFailed, type LoadFailedProps } from './shared/ui/LoadFailed';
export { COMMON_NAMESPACE, commonMessages } from './shared/i18n/common-messages';
export { DEFAULT_NAMESPACE, i18n, initI18n } from './shared/i18n/i18n';
export { issueMessage, type SchemaIssue } from './shared/i18n/issue-message';
export { LOCALE_SCRIPT_CSP_HASH, localeScript } from './shared/i18n/locale-script';
export type { MessageBundle } from './shared/i18n/message-bundle';
export {
    DEFAULT_LOCALE,
    LOCALE_STORAGE_KEY,
    Locale,
    SUPPORTED_LOCALES,
    detectLocale,
    resolveLocale,
    type LocaleSources,
} from './shared/i18n/resolve-locale';
export { MainLandmark } from './shared/ui/MainLandmark';
export { PageFooter, type PageFooterProps } from './shared/ui/PageFooter';
export { PageHeader, type PageHeaderProps } from './shared/ui/PageHeader';
export { usePageBreadcrumb } from './shared/ui/page-breadcrumb';
export { TranslatedThemeToggle } from './shared/ui/TranslatedThemeToggle';
export { rootRouteOptions } from './app/layout/root-route-options';
export {
    TranslatedMarkdown,
    TranslatedMarkdownEditor,
    type TranslatedMarkdownEditorProps,
} from './shared/ui/TranslatedMarkdown';
export {
    TranslatedCodeEditor,
    type TranslatedCodeEditorProps,
} from './shared/ui/TranslatedCodeEditor';
export {
    desktopBridge,
    useDesktopBridge,
    useDesktopEvents,
    useDesktopUpdate,
} from './shared/lib/desktop/desktop-bridge';
